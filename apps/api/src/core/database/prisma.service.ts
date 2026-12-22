import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";
import { SECRET_STORE, type SecretStore } from "../secrets/secret-store.js";

/**
 * The app's database client. The connection string comes from the SecretStore
 * (DATABASE_URL_FILE), never from a plain environment variable. Prisma connects on
 * the first query.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(SECRET_STORE) secrets: SecretStore) {
    super({ adapter: new PrismaPg({ connectionString: secrets.get("DATABASE_URL") }) });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
