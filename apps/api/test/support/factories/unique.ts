import { randomBytes } from "node:crypto";

let counter = 0;

/** A short value never repeated in this test run, e.g. "7-3fa1". */
export function unique(): string {
  counter += 1;
  return `${counter}-${randomBytes(2).toString("hex")}`;
}

/** A string of `length` random digits (leading zeros allowed). */
export function digits(length: number): string {
  let out = "";
  while (out.length < length) out += randomBytes(4).readUInt32BE().toString().padStart(9, "0");
  return out.slice(0, length);
}
