import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { loadLocalEnvFile } from "./core/config/local-env.js";
import { checkSchemaOrExit } from "./core/database/check-schema-on-start.js";
import { loadSettingsOrExit } from "./core/startup.js";
import { WorkerModule } from "./worker.module.js";

loadLocalEnvFile();
const settings = loadSettingsOrExit();

const app = await NestFactory.createApplicationContext(WorkerModule.forRoot(settings));
app.enableShutdownHooks();
// stops here, before any job starts, if the database schema is behind the code
await checkSchemaOrExit(app);
new Logger("Worker").log("Worker started. No jobs are registered yet.");
