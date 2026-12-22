import { Global, Module } from "@nestjs/common";
import { PrismaService } from "./prisma.service.js";
import {
  MIGRATIONS_DIR,
  MIGRATIONS_FOLDER,
  SchemaVersionService,
} from "./schema-version.service.js";

/** Provides PrismaService and SchemaVersionService to every module. Imported by both the API and the worker. */
@Global()
@Module({
  providers: [
    PrismaService,
    SchemaVersionService,
    { provide: MIGRATIONS_FOLDER, useValue: MIGRATIONS_DIR },
  ],
  exports: [PrismaService, SchemaVersionService, MIGRATIONS_FOLDER],
})
export class DatabaseModule {}
