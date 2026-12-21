import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { ApiModule } from "./api.module.js";
import { loadLocalEnvFile } from "./core/config/local-env.js";
import { loadSettingsOrExit } from "./core/startup.js";
import { setupSwagger } from "./swagger.js";

loadLocalEnvFile();
const settings = loadSettingsOrExit();

const app = await NestFactory.create(ApiModule.forRoot(settings));
app.enableShutdownHooks();
setupSwagger(app);
await app.listen(process.env.PORT ?? 5100);
