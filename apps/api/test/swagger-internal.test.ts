import {
  INTERNAL_API_PREFIX,
  INTERNAL_API_ROUTES,
  INTERNAL_API_SCHEMAS,
  type InternalApiRouteName,
  internalApiErrorSchema,
} from "@esim-tenant/contracts";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ApiModule } from "../src/api.module.js";
import { openApiSchema } from "../src/internal/internal-openapi.js";
import { setupSwagger } from "../src/swagger.js";
import { loadTestSettings, TempSecretFolder } from "./test-settings.js";

interface Operation {
  security?: Record<string, unknown[]>[];
  parameters?: { name: string; in: string; required?: boolean; schema?: unknown }[];
  requestBody?: { required?: boolean; content: { "application/json": { schema: unknown } } };
  responses: Record<string, { content?: { "application/json": { schema: unknown } } }>;
}

interface OpenApiDocument {
  info: { version: string };
  paths: Record<string, Record<string, Operation>>;
  components: { securitySchemes?: Record<string, unknown> };
}

let app: INestApplication | undefined;
let folder: TempSecretFolder | undefined;
let spec: OpenApiDocument;

beforeAll(async () => {
  vi.stubEnv("SWAGGER_ENABLED", "true");
  vi.stubEnv("APP_VERSION", "test-version-1");
  folder = new TempSecretFolder();
  const module = await Test.createTestingModule({
    imports: [ApiModule.forRoot(loadTestSettings(folder))],
  }).compile();
  app = module.createNestApplication({ logger: false });
  setupSwagger(app);
  await app.listen(0, "127.0.0.1");
  spec = (await (await fetch(`${await app.getUrl()}/docs-json`)).json()) as OpenApiDocument;
});

afterAll(async () => {
  await app?.close();
  folder?.remove();
  vi.unstubAllEnvs();
});

function operation(name: InternalApiRouteName): Operation {
  const route = INTERNAL_API_ROUTES[name];
  const found = spec.paths[`${INTERNAL_API_PREFIX}${route.path}`]?.[route.method.toLowerCase()];
  if (!found) throw new Error(`${route.method} ${route.path} is not in the document`);
  return found;
}

const jsonSchemaOf = (part?: { content?: { "application/json": { schema: unknown } } }) =>
  part?.content?.["application/json"].schema;

const ROUTE_NAMES = Object.keys(INTERNAL_API_ROUTES) as InternalApiRouteName[];

describe("Swagger: the /internal/v1 routes", () => {
  it("documents the service key as a header holding 'ServiceKey <key>'", () => {
    expect(spec.components.securitySchemes?.ServiceKey).toMatchObject({
      type: "apiKey",
      in: "header",
      name: "Authorization",
    });
  });

  it("shows the running version", () => {
    expect(spec.info.version).toBe("test-version-1");
  });

  it("lists exactly the contract's internal routes", () => {
    const documented = Object.entries(spec.paths)
      .filter(([path]) => path.startsWith(`${INTERNAL_API_PREFIX}/`))
      .flatMap(([path, ops]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${path}`));
    const expected = Object.values(INTERNAL_API_ROUTES).map(
      (route) => `${route.method} ${INTERNAL_API_PREFIX}${route.path}`,
    );
    expect(documented.sort()).toEqual(expected.sort());
  });

  it("keeps the service key off the other routes", () => {
    expect(spec.paths["/health"]?.get?.security).toBeUndefined();
  });

  describe.each(ROUTE_NAMES)("%s", (name) => {
    const contract = INTERNAL_API_SCHEMAS[name];

    it("needs the service key and takes an optional X-Request-Id", () => {
      const op = operation(name);
      expect(op.security).toEqual([{ ServiceKey: [] }]);
      expect(op.parameters).toContainEqual(
        expect.objectContaining({ name: "X-Request-Id", in: "header", required: false }),
      );
    });

    it("shows the contract's success status and response shape", () => {
      const op = operation(name);
      expect(jsonSchemaOf(op.responses[String(contract.successStatus)])).toEqual(
        openApiSchema(contract.response, "output"),
      );
    });

    it("shows the contract's body and path parameters", () => {
      const op = operation(name);
      expect(op.requestBody?.content["application/json"].schema).toEqual(
        contract.request ? openApiSchema(contract.request, "input") : undefined,
      );
      const pathParams = (op.parameters ?? []).filter((p) => p.in === "path");
      const contractParams = contract.params ? openApiSchema(contract.params, "input") : null;
      expect(pathParams.map((p) => [p.name, p.required, p.schema])).toEqual(
        Object.entries(contractParams?.properties ?? {}).map(([key, schema]) => [
          key,
          true,
          schema,
        ]),
      );
    });

    it("shows the standard error body for 401, 422 when there is input, and 500", () => {
      const op = operation(name);
      const errorSchema = openApiSchema(internalApiErrorSchema, "output");
      expect(jsonSchemaOf(op.responses["401"])).toEqual(errorSchema);
      if (contract.request || contract.params) {
        expect(jsonSchemaOf(op.responses["422"])).toEqual(errorSchema);
      } else {
        expect(op.responses["422"]).toBeUndefined();
      }
      expect(jsonSchemaOf(op.responses["500"])).toMatchObject({
        properties: { error: { properties: { code: { enum: ["internal_error"] } } } },
      });
    });
  });

  it("marks the body optional only where it is an empty object", () => {
    expect(operation("initialSync").requestBody?.required).toBe(false);
    expect(operation("goLive").requestBody?.required).toBe(false);
    expect(operation("bootstrap").requestBody?.required).toBe(true);
    expect(operation("limits").requestBody?.required).toBe(true);
    expect(operation("supportSessionEnd").requestBody?.required).toBe(true);
  });

  it("shows 409 on the routes that can refuse, and not on the others", () => {
    const with409 = ROUTE_NAMES.filter((name) => operation(name).responses["409"]);
    expect(with409.sort()).toEqual(["bootstrap", "goLive", "initialSync", "limits"]);
  });
});
