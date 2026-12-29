import { z } from 'zod';

type JsonSchemaDocument = {
  $defs: Record<string, unknown>;
};

export function contractValidator<T, S extends JsonSchemaDocument>(
  schema: S,
  key: keyof S['$defs'] & string,
): z.ZodType<T> {
  const input = { ...schema, $ref: `#/$defs/${key}` };
  return z.fromJSONSchema(
    input as unknown as Parameters<typeof z.fromJSONSchema>[0],
  ) as z.ZodType<T>;
}
