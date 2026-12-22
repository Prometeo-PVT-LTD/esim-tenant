import {
  INTERNAL_API_SCHEMAS,
  type InternalApiRouteName,
  internalApiErrorSchema,
  REQUEST_ID_HEADER,
} from "@esim-tenant/contracts";
import { applyDecorators } from "@nestjs/common";
import {
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  type HeadersObject,
  type SchemaObject,
} from "@nestjs/swagger";
import { z } from "zod";

/** Name of the security scheme in the Swagger document. */
export const SERVICE_KEY_SECURITY = "ServiceKey";

/**
 * The OpenAPI 3.0 form of a contract schema. "input" for what the platform sends,
 * "output" for what this app answers.
 */
export function openApiSchema(schema: z.ZodType, io: "input" | "output"): SchemaObject {
  return z.toJSONSchema(schema, { target: "openapi-3.0", io }) as SchemaObject;
}

const REQUEST_ID_RESPONSE_HEADER: HeadersObject = {
  [REQUEST_ID_HEADER]: {
    description: "The request id that was sent, or a new one if none or an invalid one was sent.",
    schema: { type: "string" },
  },
};

const ERROR_SCHEMA = openApiSchema(internalApiErrorSchema, "output");

/**
 * The 500 body is not in the contract's error codes yet (a contract change will add
 * internal_error), so it is described here.
 */
const INTERNAL_ERROR_SCHEMA: SchemaObject = {
  type: "object",
  required: ["error"],
  properties: {
    error: {
      type: "object",
      required: ["code", "message"],
      properties: {
        code: { type: "string", enum: ["internal_error"] },
        message: { type: "string", enum: ["Internal error"] },
      },
    },
  },
};

type ErrorStatus = 401 | 409 | 422 | 500;

const ERROR_DESCRIPTIONS: Record<ErrorStatus, string> = {
  401: "unauthorized: no service key, or a wrong one.",
  409: "conflict: the call does not fit the tenant's current state.",
  422: "invalid_input: the body or path is not valid; details.issues lists the fields.",
  500: "internal_error: something failed on the tenant's side; the details are only in its log.",
};

export interface InternalRouteDocs {
  readonly summary: string;
  readonly description: string;
  /** What a 409 means on this route; leave out if the route never answers 409. */
  readonly conflict?: string;
  /** True when the body is an empty object that may also be left out. */
  readonly bodyOptional?: boolean;
}

/**
 * Swagger documentation for one /internal/v1 route, taken from the contract's schemas so
 * the page always shows the shapes the code checks.
 */
export function InternalRoute(name: InternalApiRouteName, docs: InternalRouteDocs) {
  const route = INTERNAL_API_SCHEMAS[name];
  const decorators = [
    ApiOperation({ summary: docs.summary, description: docs.description }),
    ApiResponse({
      status: route.successStatus,
      description: "Success.",
      schema: openApiSchema(route.response, "output"),
      headers: REQUEST_ID_RESPONSE_HEADER,
    }),
  ];
  if (route.params) {
    const params = openApiSchema(route.params, "input");
    for (const [paramName, schema] of Object.entries(params.properties ?? {})) {
      decorators.push(ApiParam({ name: paramName, schema: schema as SchemaObject }));
    }
  }
  if (route.request) {
    decorators.push(
      ApiBody({ required: !docs.bodyOptional, schema: openApiSchema(route.request, "input") }),
    );
  }

  const errors: ErrorStatus[] = [401];
  if (docs.conflict) errors.push(409);
  if (route.params || route.request) errors.push(422);
  errors.push(500);
  for (const status of errors) {
    const description =
      status === 409 ? `${ERROR_DESCRIPTIONS[409]} ${docs.conflict}` : ERROR_DESCRIPTIONS[status];
    decorators.push(
      ApiResponse({
        status,
        description,
        schema: status === 500 ? INTERNAL_ERROR_SCHEMA : ERROR_SCHEMA,
        headers: REQUEST_ID_RESPONSE_HEADER,
      }),
    );
  }
  return applyDecorators(...decorators);
}
