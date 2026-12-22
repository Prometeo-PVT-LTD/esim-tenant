import {
  INTERNAL_API_PREFIX,
  INTERNAL_API_ROUTES,
  type InternalApiRouteName,
} from "@esim-tenant/contracts";

/** A call matched to one of the agreed /internal/v1 routes. */
export interface MatchedRoute {
  readonly name: InternalApiRouteName;
  /** Path parameters, e.g. { id } for support-sessions/{id}/end. Raw: not checked yet. */
  readonly params: Readonly<Record<string, string>>;
}

const MATCHERS = (Object.keys(INTERNAL_API_ROUTES) as InternalApiRouteName[]).map((name) => {
  const { method, path } = INTERNAL_API_ROUTES[name];
  const names: string[] = [];
  const pattern = `${INTERNAL_API_PREFIX}${path}`
    .split("/")
    .map((part) => {
      const param = /^\{(\w+)\}$/.exec(part);
      if (!param?.[1]) return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      names.push(param[1]);
      return "([^/]+)";
    })
    .join("/");
  return { name, method, regex: new RegExp(`^${pattern}/?$`), names };
});

/** Which agreed route a call is for, or null for any other method or path. */
export function matchInternalRoute(method: string, path: string): MatchedRoute | null {
  for (const matcher of MATCHERS) {
    if (matcher.method !== method.toUpperCase()) continue;
    const found = matcher.regex.exec(path);
    if (!found) continue;
    const params: Record<string, string> = {};
    matcher.names.forEach((param, index) => {
      const raw = found[index + 1] ?? "";
      try {
        params[param] = decodeURIComponent(raw);
      } catch {
        params[param] = raw; // a broken %-escape: kept as is, and refused later as invalid
      }
    });
    return { name: matcher.name, params };
  }
  return null;
}
