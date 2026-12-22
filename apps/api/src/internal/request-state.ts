import { randomUUID } from "node:crypto";
import { REQUEST_ID_HEADER } from "@esim-tenant/contracts";
import type { HttpRequest, HttpResponse } from "./http.js";
import { type MatchedRoute, matchInternalRoute } from "./internal-routes.js";

/** What the internal API knows about one call. */
export interface InternalRequestState {
  readonly requestId: string;
  readonly route: MatchedRoute | null;
  /** True once the service key has been checked and accepted. */
  authenticated: boolean;
}

const states = new WeakMap<object, InternalRequestState>();

/** 1 to 200 visible ASCII characters (no spaces). */
const VALID_REQUEST_ID = /^[\x21-\x7e]{1,200}$/;

/** The caller's X-Request-Id if it is valid, otherwise a new UUID. */
export function normalizeRequestId(value: string | string[] | undefined): string {
  return typeof value === "string" && VALID_REQUEST_ID.test(value) ? value : randomUUID();
}

/**
 * The call's state, created on first use: the request id (also set on the response) and
 * the matched route. Safe to call more than once for the same request.
 */
export function internalRequestState(req: HttpRequest, res: HttpResponse): InternalRequestState {
  let state = states.get(req);
  if (!state) {
    state = {
      requestId: normalizeRequestId(req.headers[REQUEST_ID_HEADER.toLowerCase()]),
      route: matchInternalRoute(req.method, req.path),
      authenticated: false,
    };
    states.set(req, state);
  }
  if (!res.headersSent) res.setHeader(REQUEST_ID_HEADER, state.requestId);
  return state;
}

/** The state of a call that has passed the middleware. */
export function existingRequestState(req: object): InternalRequestState | undefined {
  return states.get(req);
}
