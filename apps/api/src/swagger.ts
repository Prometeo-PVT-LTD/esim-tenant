import type { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { appVersion } from "./internal/app-version.js";
import { SERVICE_KEY_SECURITY } from "./internal/internal-openapi.js";

/**
 * API documentation: the page is at /docs and the OpenAPI file at /docs-json.
 * Off unless SWAGGER_ENABLED=true, so a live server does not expose it by accident.
 */
export function setupSwagger(app: INestApplication): void {
  if (process.env.SWAGGER_ENABLED !== "true") return;

  const config = new DocumentBuilder()
    .setTitle("eSIM tenant API")
    .setDescription("Used by the tenant web app and, under /internal, by the platform.")
    .setVersion(appVersion())
    // Swagger UI sends this header as typed, so the value is "ServiceKey <key>".
    .addSecurity(SERVICE_KEY_SECURITY, {
      type: "apiKey",
      in: "header",
      name: "Authorization",
      description: 'For /internal: enter "ServiceKey " followed by the key.',
    })
    .build();

  SwaggerModule.setup("docs", app, () => SwaggerModule.createDocument(app, config));
}
