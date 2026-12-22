import { type INestApplicationContext, Logger } from "@nestjs/common";
import { evaluateSchema, oneLineError } from "./schema-check.js";
import { MIGRATIONS_FOLDER, SchemaVersionService } from "./schema-version.service.js";

/**
 * Run by the API and the worker before they do any work: stops the process when the
 * database schema is behind the code. Never shows the database URL or password.
 */
export async function checkSchemaOrExit(app: INestApplicationContext): Promise<void> {
  const logger = new Logger("Database");
  let result;
  try {
    const status = await app.get(SchemaVersionService).status();
    result = evaluateSchema(status, app.get<string>(MIGRATIONS_FOLDER));
  } catch (error) {
    result = {
      ok: false,
      lines: [`Cannot read the database schema version: ${oneLineError((error as Error).message)}`],
    };
  }

  if (result.ok) {
    const [first, ...rest] = result.lines;
    logger.log(first);
    if (rest.length > 0) logger.warn(rest.join("\n"));
    return;
  }
  console.error(result.lines.join("\n"));
  await app.close();
  process.exit(1);
}
