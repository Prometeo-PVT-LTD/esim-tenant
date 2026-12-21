import { type DynamicModule, Module } from "@nestjs/common";
import { SECRET_STORE, type SecretStore } from "./secret-store.js";

/**
 * Provides the SecretStore under the SECRET_STORE token. Global, so any module can
 * inject it. The store is loaded once at startup and passed in here, which also lets
 * a different store replace the file-based one later.
 */
@Module({})
export class SecretsModule {
  static forRoot(store: SecretStore): DynamicModule {
    return {
      module: SecretsModule,
      global: true,
      providers: [{ provide: SECRET_STORE, useValue: store }],
      exports: [SECRET_STORE],
    };
  }
}
