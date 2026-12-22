import { type MiddlewareConsumer, Module, type NestModule, RequestMethod } from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";
import { AuditModule } from "../core/audit/audit.module.js";
import { InternalAudit } from "./internal-audit.js";
import { InternalErrorFilter } from "./internal-error.filter.js";
import { InternalController } from "./internal.controller.js";
import { InternalRepository } from "./internal.repository.js";
import { InternalService } from "./internal.service.js";
import { ServiceKeyMiddleware } from "./service-key.middleware.js";

/**
 * The /internal/v1 endpoints the platform calls. Every path under /internal, known or not,
 * goes through the service-key middleware first.
 */
@Module({
  imports: [AuditModule],
  controllers: [InternalController],
  providers: [
    InternalAudit,
    InternalService,
    InternalRepository,
    { provide: APP_FILTER, useClass: InternalErrorFilter },
  ],
  exports: [InternalAudit],
})
export class InternalModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(ServiceKeyMiddleware)
      .forRoutes({ path: "internal{/*path}", method: RequestMethod.ALL });
  }
}
