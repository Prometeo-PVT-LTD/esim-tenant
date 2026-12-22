import type { InternalApiErrorCode } from "@esim-tenant/contracts";

/** One wrong field: where it is and what is wrong. Never the value that was sent. */
export interface InvalidInputIssue {
  readonly path: string;
  readonly message: string;
}

/**
 * An error the internal API turns into the standard error body. Not for 401 (the key
 * middleware sends it) or 500 (the error filter sends the fixed body for any other error).
 */
export class InternalApiException extends Error {
  override readonly name = "InternalApiException";

  constructor(
    readonly code: Exclude<InternalApiErrorCode, "unauthorized" | "internal_error">,
    message: string,
    readonly details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
  }

  static conflict(message: string): InternalApiException {
    return new InternalApiException("conflict", message);
  }

  static invalidInput(issues: readonly InvalidInputIssue[]): InternalApiException {
    return new InternalApiException("invalid_input", "Invalid input", { issues });
  }
}
