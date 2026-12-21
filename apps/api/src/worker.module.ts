import { Module } from "@nestjs/common";
import { KeepAliveService } from "./keep-alive.service.js";

/** Everything the job worker loads. */
@Module({
  providers: [KeepAliveService],
})
export class WorkerModule {}
