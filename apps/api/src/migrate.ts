/**
 * The migrate command: node dist/migrate.js
 *
 * Applies the pending database migrations, then prints the schema version as its last
 * line ("Schema version: <name>"). Exits with 0 on success and 1 on failure.
 *
 * Needs only DATABASE_URL_FILE (the path of the file holding the database URL). The URL
 * itself is never put in an environment variable, and it is removed, with its password,
 * from every line of output.
 */
import { loadLocalEnvFile } from "./core/config/local-env.js";
import { migrateFromUrlFile } from "./core/database/migrate-command.js";

loadLocalEnvFile();
process.exit(await migrateFromUrlFile(process.env.DATABASE_URL_FILE));
