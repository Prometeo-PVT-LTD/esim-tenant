import type { PipeTransform } from "@nestjs/common";
import type { z } from "zod";
import { InternalApiException } from "./internal-errors.js";

/**
 * Checks a body or path parameters against a contract schema and returns the parsed value
 * (unknown fields removed). On failure: 422 with each wrong field's path and zod's message,
 * which describes the problem without repeating the value.
 */
export class ZodBodyPipe<T extends z.ZodType> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.infer<T> {
    const result = this.schema.safeParse(value ?? {});
    if (result.success) return result.data;
    throw InternalApiException.invalidInput(
      result.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        message: issue.message,
      })),
    );
  }
}
