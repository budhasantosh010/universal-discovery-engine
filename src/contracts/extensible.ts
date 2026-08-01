import { z } from "zod";

export function extensibleStringSchema<const T extends readonly [string, ...string[]]>(known: T) {
  const knownSchema = z.enum(known);
  const customSchema = z
    .string()
    .regex(/^custom:[a-z0-9]+(?:_[a-z0-9]+)*$/, "custom values must be normalized custom:<name>");
  return z.union([knownSchema, customSchema]);
}
