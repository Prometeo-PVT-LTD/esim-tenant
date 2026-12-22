import { Module } from "@nestjs/common";
import { AuditWriter } from "./audit-writer.js";

/** Provides the AuditWriter. Needs PrismaService (DatabaseModule, global). */
@Module({
  providers: [AuditWriter],
  exports: [AuditWriter],
})
export class AuditModule {}
