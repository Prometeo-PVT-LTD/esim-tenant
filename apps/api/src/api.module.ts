import { type DynamicModule, Module } from "@nestjs/common";
import { ConfigModule } from "./core/config/config.module.js";
import { DatabaseModule } from "./core/database/database.module.js";
import { SecretsModule } from "./core/secrets/secrets.module.js";
import type { Settings } from "./core/startup.js";
import { HealthModule } from "./health/health.module.js";
import { InternalModule } from "./internal/internal.module.js";

/** Everything the HTTP API loads. */
@Module({})
export class ApiModule {
  static forRoot(settings: Settings): DynamicModule {
    return {
      module: ApiModule,
      imports: [
        ConfigModule.forRoot(settings.config),
        SecretsModule.forRoot(settings.secrets),
        DatabaseModule,
        HealthModule,
        InternalModule,
      ],
    };
  }
}
