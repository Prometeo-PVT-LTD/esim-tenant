import { type DynamicModule, Module } from "@nestjs/common";
import { ConfigModule } from "./core/config/config.module.js";
import { DatabaseModule } from "./core/database/database.module.js";
import { SecretsModule } from "./core/secrets/secrets.module.js";
import type { Settings } from "./core/startup.js";
import { KeepAliveService } from "./keep-alive.service.js";

/** Everything the job worker loads. */
@Module({})
export class WorkerModule {
  static forRoot(settings: Settings): DynamicModule {
    return {
      module: WorkerModule,
      imports: [
        ConfigModule.forRoot(settings.config),
        SecretsModule.forRoot(settings.secrets),
        DatabaseModule,
      ],
      providers: [KeepAliveService],
    };
  }
}
