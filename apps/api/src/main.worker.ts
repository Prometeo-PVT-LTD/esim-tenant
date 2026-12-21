import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { loadLocalEnvFile } from "./core/config/local-env.js";
import { loadSettingsOrExit } from "./core/startup.js";
import { WorkerModule } from "./worker.module.js";

loadLocalEnvFile();
const settings = loadSettingsOrExit();

const app = await NestFactory.createApplicationContext(WorkerModule.forRoot(settings));
app.enableShutdownHooks();
new Logger("Worker").log("Worker started. No jobs are registered yet.");
