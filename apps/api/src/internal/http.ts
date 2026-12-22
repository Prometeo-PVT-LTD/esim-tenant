import type { IncomingHttpHeaders } from "node:http";

/** The parts of an Express request the internal API uses. */
export interface HttpRequest {
  readonly method: string;
  /** The path without the query string. */
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
}

/** The parts of an Express response the internal API uses. */
export interface HttpResponse {
  readonly headersSent: boolean;
  status(code: number): HttpResponse;
  json(body: unknown): unknown;
  setHeader(name: string, value: string): unknown;
}

/** True for /internal and every path under it. */
export function isInternalPath(path: string): boolean {
  return path === "/internal" || path.startsWith("/internal/");
}
