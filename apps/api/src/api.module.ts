import { Module } from "@nestjs/common";
import { HealthModule } from "./health/health.module.js";

/** Everything the HTTP API loads. */
@Module({
  imports: [HealthModule],
})
export class ApiModule {}
