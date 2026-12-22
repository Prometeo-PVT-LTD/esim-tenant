import { fileURLToPath } from "node:url";
import { Inject, Injectable } from "@nestjs/common";
import { SECRET_STORE, type SecretStore } from "../secrets/secret-store.js";
import { PrismaService } from "./prisma.service.js";
import { redactError } from "./redact.js";
import {
  compareMigrations,
  readAppliedMigrations,
  readCodeMigrations,
  type SchemaComparison,
  schemaVersion,
} from "./schema-version.js";

/** prisma/migrations, seen from src/core/database or dist/core/database. */
export const MIGRATIONS_DIR = fileURLToPath(new URL("../../../prisma/migrations", import.meta.url));

/** Nest injection token for the migrations folder (replaced in tests). */
export const MIGRATIONS_FOLDER = Symbol("MIGRATIONS_FOLDER");

export interface SchemaStatus extends SchemaComparison {
  /** The newest migration applied to the database, or null. */
  readonly version: string | null;
  /** The migrations shipped with this version of the code. */
  readonly code: string[];
}

/** Reads the database's schema version and compares it with the code's migrations. */
@Injectable()
export class SchemaVersionService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(SECRET_STORE) private readonly secrets: SecretStore,
    @Inject(MIGRATIONS_FOLDER) private readonly migrationsDir: string,
  ) {}

  /** Errors are returned with the database URL and password removed. */
  async status(): Promise<SchemaStatus> {
    let applied: string[];
    try {
      applied = await readAppliedMigrations(async (sql) => ({
        rows: await this.prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql),
      }));
    } catch (error) {
      throw redactError(error, this.secrets.get("DATABASE_URL"));
    }
    const code = readCodeMigrations(this.migrationsDir);
    return { version: schemaVersion(applied), code, ...compareMigrations(code, applied) };
  }
}
