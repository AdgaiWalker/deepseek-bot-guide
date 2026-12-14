import * as v from 'valibot';
import {maxBlooms} from './landscape.ts';
import {languages} from './languages.ts';
import {versionParts} from './version.ts';

export const maxBackupBytes = 64_000;
const integer = (max: number) => v.pipe(v.number(), v.safeInteger(), v.minValue(0), v.maxValue(max));
const fraction = (min = 0) => v.pipe(v.number(), v.minValue(min), v.maxValue(1));
const version = v.pipe(v.string(), v.check(s => !!versionParts(s)));
const day = integer(1_000_000);
const sky = integer(4);

// Guard Valibot's strictObject against non-plain objects and prototype keys (__proto__, constructor, ...).
function strict<T extends v.ObjectEntries>(entries: T) {
  return v.pipe(
    v.unknown(),
    v.check(x => {
      if (!x || typeof x !== 'object') return false;
      const proto = Object.getPrototypeOf(x);
      return (proto === Object.prototype || proto === null)
        && Object.getOwnPropertyNames(x).every(k => Object.hasOwn(entries, k));
    }),
    v.strictObject(entries),
  );
}

// Shared allowlist for import, export and reads. Restore docs against the live tree.
const portable = {
  reading: strict({
    doc: v.pipe(v.string(), v.regex(/^[\w/-]{1,100}$/)),
    anchor: v.pipe(v.string(), v.regex(/^[\p{L}\p{M}\p{N}_-]{0,128}$/u)),
    fraction: fraction(),
  }),
  checks: strict({
    version: v.pipe(v.string(), v.regex(/^[a-f0-9]{16}$/)),
    selected: v.pipe(v.array(integer(99)), v.maxLength(100), v.transform(a => Array.from(new Set(a)))),
  }),
  garden: v.pipe(v.array(strict({
    u: fraction(), v: fraction(0.5), sky, planted: day, stage: integer(2),
  })), v.maxLength(maxBlooms)),
  visit: day,
  quiet: v.boolean(),
  ambience: v.boolean(),
  locale: v.picklist(languages),
  watch: strict({
    baseline: version,
    checked: v.optional(integer(8.64e15 - 1)),
    read: v.optional(version),
    ignored: v.optional(version),
    status: v.optional(v.picklist(['same', 'changed', 'unknown', 'failed'])),
  }),
};

const schema = {...portable, remember: v.boolean(), noSearch: v.boolean(), sky};
export type RecordKey = keyof typeof schema;
export type Records = {[K in RecordKey]: v.InferOutput<typeof schema[K]>};
export type Watch = Records['watch'];
export type Bookmark = Records['reading'];
export const exportKeys = Object.keys(portable) as (keyof typeof portable)[];
const backup = strict({
  version: v.literal(1),
  records: strict(Object.fromEntries(exportKeys.map(k => [k, v.optional(portable[k])])) as {
    [K in keyof typeof portable]: v.OptionalSchema<(typeof portable)[K], undefined>;
  }),
  theme: v.nullable(v.picklist(['light', 'dark'])),
});
export type Backup = v.InferOutput<typeof backup>;

export function decodeRecord<K extends RecordKey>(key: K, value: unknown): Records[K] | undefined {
  if (!Object.hasOwn(schema, key)) return;
  const result = v.safeParse(schema[key], value);
  if (result.success) return result.output as Records[K];
}

export function decodeBackup(value: unknown) {
  const result = v.safeParse(backup, value);
  return result.success ? result.output : undefined;
}

export function fitsHandbook({records}: Backup, handbook: {
  outline: Record<string, unknown>; checklistVersion: string; checklistCount: number;
}) {
  const {reading, checks} = records;
  if (reading) {
    if (!Object.hasOwn(handbook.outline, reading.doc)) return false;
    const doc = handbook.outline[reading.doc];
    if (reading.anchor && doc && typeof doc === 'object' && !Object.hasOwn(doc, reading.anchor)) return false;
  }
  return !checks || (handbook.checklistCount > 0 && checks.version === handbook.checklistVersion
    && checks.selected.every(n => n < handbook.checklistCount));
}
