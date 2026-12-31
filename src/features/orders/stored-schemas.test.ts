import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { accountsFileSchema } from '@/features/accounts/schema';
import { counterFileSchema } from '@/features/counter/schema';
import { storedOrderSchema } from './schema';
import { orderingFileSchema } from './settings';

/** Everything we save again has to keep what a newer version put in it (ADR-017), so every object in it, however deep, has to be a loose one. */

const isSchema = (value: unknown): value is z.core.$ZodType => typeof value === 'object' && value !== null && '_zod' in value;

/** Where a schema would drop a field it doesn't know. It follows whatever holds another schema, so a new kind of wrapper is looked into as well. */
function dropsFieldsAt(value: unknown, path = ''): readonly string[] {
  if (isSchema(value)) {
    const { def } = value._zod;
    const isStrict = def.type === 'object' && !(def as z.core.$ZodObjectDef).catchall;
    return [...(isStrict ? [path || 'the whole'] : []), ...Object.entries(def).flatMap(([key, held]) => dropsFieldsAt(held, key === 'shape' ? path : `${path}${key === 'element' ? '[]' : ''}`))];
  }
  if (Array.isArray(value)) return value.flatMap((held) => dropsFieldsAt(held, path));
  if (typeof value !== 'object' || value === null || Object.getPrototypeOf(value) !== Object.prototype) return [];
  return Object.entries(value).flatMap(([key, held]) => dropsFieldsAt(held, `${path}.${key}`));
}

describe('what we save again', () => {
  it.each([
    ['Orders setup', orderingFileSchema],
    ['the accounts file', accountsFileSchema],
    ['an order', storedOrderSchema],
    ['PINs and who is in at the counter', counterFileSchema],
  ])('%s keeps fields it doesn’t know at every level', (_, schema) => {
    expect(dropsFieldsAt(schema)).toEqual([]);
  });

  it('is told where a field would be dropped', () => {
    const inner = z.object({ id: z.string() });
    const stored = z.looseObject({
      one: inner.nullable().default(null),
      list: z.array(inner.loose().extend({ deep: inner.optional() })),
      byId: z.record(z.string(), inner),
      either: z.union([z.string(), inner]),
    });
    expect(dropsFieldsAt(stored)).toEqual(['.one', '.list[].deep', '.byId', '.either']);
    expect(dropsFieldsAt(inner)).toEqual(['the whole']);
  });
});
