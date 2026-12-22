import { INTERNAL_API_ERROR_HTTP_STATUS, type InternalApiError } from "@esim-tenant/contracts";
import {
  type ArgumentsHost,
  Catch,
  HttpException,
  Inject,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { BaseExceptionFilter } from "@nestjs/core";
import { redactDatabaseUrl } from "../core/database/redact.js";
import { SECRET_STORE, type SecretStore } from "../core/secrets/secret-store.js";
import { type HttpRequest, type HttpResponse, isInternalPath } from "./http.js";
import { InternalAudit } from "./internal-audit.js";
import { InternalApiException } from "./internal-errors.js";
import { internalRequestState } from "./request-state.js";
import { checkServiceKey } from "./service-key.js";
import { rejectUnauthorized } from "./service-key.middleware.js";

/** The body of every 500 (the contract's internal_error). Never the error's text, stack or SQL. */
export const INTERNAL_ERROR_BODY: InternalApiError = {
  error: { code: "internal_error", message: "Internal error" },
};

interface Outcome {
  readonly status: number;
  readonly body: unknown;
  /** The audit reason, or null when no audit row is written (unknown path). */
  readonly auditReason: string | null;
}

/**
 * Nest turns the body parser's errors into these: 400 unreadable JSON, 413 too large,
 * 415 unsupported type. Our own handlers never throw them.
 */
const BODY_ERROR_STATUSES = new Set([400, 413, 415]);

function isBodyError(error: unknown): boolean {
  return error instanceof HttpException && BODY_ERROR_STATUSES.has(error.getStatus());
}

function outcomeOf(error: unknown): Outcome {
  if (error instanceof InternalApiException) {
    const status = INTERNAL_API_ERROR_HTTP_STATUS[error.code];
    const body = {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    };
    return { status, body, auditReason: error.code };
  }
  if (isBodyError(error)) {
    const invalid = InternalApiException.invalidInput([
      { path: "", message: "The body is not valid JSON, is too large or has an unsupported type" },
    ]);
    return outcomeOf(invalid);
  }
  if (error instanceof NotFoundException) {
    return {
      status: 404,
      body: { error: { code: "not_found", message: "Not found" } },
      auditReason: null,
    };
  }
  return {
    status: INTERNAL_API_ERROR_HTTP_STATUS.internal_error,
    body: INTERNAL_ERROR_BODY,
    auditReason: INTERNAL_ERROR_BODY.error.code,
  };
}

/**
 * Turns every error on an /internal path into the standard error body, writes the audit
 * row of a refused or failed call, and logs one line with the request id. Errors on any
 * other path are left to Nest's default handling.
 */
@Catch()
export class InternalErrorFilter extends BaseExceptionFilter {
  private readonly logger = new Logger("InternalApi");

  constructor(
    @Inject(SECRET_STORE) private readonly secrets: SecretStore,
    private readonly audit: InternalAudit,
  ) {
    super();
  }

  override async catch(error: unknown, host: ArgumentsHost): Promise<void> {
    if (host.getType() !== "http") return super.catch(error, host);
    const http = host.switchToHttp();
    const req = http.getRequest<HttpRequest>();
    const res = http.getResponse<HttpResponse>();
    if (!isInternalPath(req.path)) return super.catch(error, host);

    const state = internalRequestState(req, res);

    // The body is read before the key check runs. Check the key now, so a caller without
    // it gets 401 and learns nothing about the body or the path.
    if (!state.authenticated) {
      const result = checkServiceKey(
        req.headers.authorization,
        this.secrets.get("SERVICE_KEY_HASH"),
      );
      if (!result.ok) {
        await rejectUnauthorized(this.audit, this.logger, state, result.problem, res);
        return;
      }
      state.authenticated = true;
    }

    // A path that is not one of the routes: 404, whatever went wrong.
    const outcome = state.route ? outcomeOf(error) : outcomeOf(new NotFoundException());

    if (outcome.auditReason !== null) {
      try {
        await this.audit.refused(state, outcome.auditReason);
      } catch {
        this.logger.error(`audit row could not be written (request ${state.requestId})`);
      }
    }

    const where = `${state.route?.name ?? "unknown route"}: ${outcome.status}`;
    if (outcome.status === 500) {
      this.logger.error(`${where} (request ${state.requestId}) ${this.describe(error)}`);
    } else {
      this.logger.warn(`${where} (request ${state.requestId})`);
    }

    if (!res.headersSent) res.status(outcome.status).json(outcome.body);
  }

  /** The error for the app log, with the database URL and password removed. */
  private describe(error: unknown): string {
    const text =
      error instanceof Error ? (error.stack ?? `${error.name}: ${error.message}`) : String(error);
    return redactDatabaseUrl(text, this.secrets.get("DATABASE_URL"));
  }
}
