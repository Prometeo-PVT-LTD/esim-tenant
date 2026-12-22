import { Inject, Injectable, Logger, type NestMiddleware } from "@nestjs/common";
import { SECRET_STORE, type SecretStore } from "../core/secrets/secret-store.js";
import type { HttpRequest, HttpResponse } from "./http.js";
import { InternalAudit } from "./internal-audit.js";
import { internalRequestState } from "./request-state.js";
import { checkServiceKey } from "./service-key.js";

/** The body of every 401. The same for every reason, so a caller learns nothing more. */
export const UNAUTHORIZED_BODY = {
  error: { code: "unauthorized", message: "Missing or invalid service key" },
} as const;

/**
 * Runs for every path under /internal, known or not, before routing. A call without a
 * valid service key gets 401 and a deny audit row, so a caller without the key cannot
 * tell which paths exist.
 */
@Injectable()
export class ServiceKeyMiddleware implements NestMiddleware<HttpRequest, HttpResponse> {
  private readonly logger = new Logger("InternalApi");

  constructor(
    @Inject(SECRET_STORE) private readonly secrets: SecretStore,
    private readonly audit: InternalAudit,
  ) {}

  async use(req: HttpRequest, res: HttpResponse, next: (error?: unknown) => void): Promise<void> {
    const state = internalRequestState(req, res);
    const result = checkServiceKey(req.headers.authorization, this.secrets.get("SERVICE_KEY_HASH"));
    if (result.ok) {
      state.authenticated = true;
      next();
      return;
    }
    await rejectUnauthorized(this.audit, this.logger, state, result.problem, res);
  }
}

/** Writes the deny audit row (if possible), logs one line and sends the 401. */
export async function rejectUnauthorized(
  audit: InternalAudit,
  logger: Logger,
  state: Parameters<InternalAudit["denied"]>[0],
  problem: string,
  res: HttpResponse,
): Promise<void> {
  try {
    await audit.denied(state, problem);
  } catch {
    logger.error(`audit row could not be written (request ${state.requestId})`);
  }
  logger.warn(
    `${state.route?.name ?? "unknown route"}: 401 ${problem} (request ${state.requestId})`,
  );
  res.status(401).json(UNAUTHORIZED_BODY);
}
