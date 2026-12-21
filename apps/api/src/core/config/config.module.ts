import { type DynamicModule, Module } from "@nestjs/common";
import { TENANT_CONFIG, type TenantConfig } from "./config.js";

/**
 * Provides the checked, read-only TenantConfig under the TENANT_CONFIG token.
 * Global, so any module can inject it. Imported by both the API and the worker.
 * The config is loaded once at startup and passed in here.
 */
@Module({})
export class ConfigModule {
  static forRoot(config: TenantConfig): DynamicModule {
    return {
      module: ConfigModule,
      global: true,
      providers: [{ provide: TENANT_CONFIG, useValue: config }],
      exports: [TENANT_CONFIG],
    };
  }
}
