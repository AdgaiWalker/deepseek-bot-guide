import * as v from 'valibot';

export const docBase = 'start';
export const streamSourcePattern = /^[a-z][a-z0-9-]{1,31}:[A-Za-z0-9][\w-]*(?:\/[\w-]+)*$/;
const isoDatePattern = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/;

export function isValidIsoDate(value: string): boolean {
  const match = isoDatePattern.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return false;
  }
  if (match[4] !== undefined) {
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = Number(match[6]);
    if (hour > 23 || minute > 59 || second > 59) return false;
    if (Number.isNaN(Date.parse(value))) return false;
  }
  return true;
}

// Construct the schema only during validation. The browser only needs docBase.
function navigationSchema() {
  const name = v.pipe(v.string(), v.nonEmpty(), v.check(text => text.trim() === text));
  const common = {id: name, title: name};
  const route = v.pipe(name, v.regex(/^\/[\w-]+(?:\/[\w-]+)*$/));
  const source = v.pipe(name, v.regex(streamSourcePattern, 'source 必须是 <streamId>:<slug> 坐标'));
  const addedAt = v.pipe(name, v.check(isValidIsoDate, 'addedAt 必须是合法的 YYYY-MM-DD 或 ISO-8601 时间'));
  const page = v.object({
    doc: v.pipe(name, v.regex(/^[a-z0-9][\w-]*(?:\/[\w-]+)*$/i)),
    source: v.optional(source),
    sourcePublic: v.optional(v.boolean()),
    sourceSha256: v.optional(v.pipe(v.string(), v.nonEmpty())),
    addedAt: v.optional(addedAt),
  });
  const pages = v.pipe(v.array(page), v.nonEmpty());
  const groupPages = v.array(page);
  const group = v.object({...common, kind: v.literal('group'), pages: groupPages});
  const section = v.pipe(v.object({
    ...common, kind: v.literal('section'),
    children: v.optional(v.pipe(v.array(group), v.nonEmpty())), pages: v.optional(pages),
  }), v.check(n => Boolean(n.children) !== Boolean(n.pages), 'section 必须且只能包含 children 或 pages 之一'));
  return v.object({
    id: name, parentId: v.null(),
    children: v.pipe(v.array(v.variant('kind', [
      v.object({...common, kind: v.literal('home'), route: v.literal('/')}),
      v.object({...common, kind: v.literal('page'), route}),
      v.object({...common, kind: v.literal('external'), href: v.pipe(name, v.url(), v.regex(/^https?:\/\//))}),
      section,
    ], 'kind 非法')), v.nonEmpty()),
  });
}

export type GoodloopTree = v.InferOutput<ReturnType<typeof navigationSchema>>;

export function validateGoodloopTree(input: unknown) {
  const result = v.safeParse(navigationSchema(), input);
  if (!result.success)
    return {ok: false, docs: [], errors: result.issues.map(i => `${v.getDotPath(i)}: ${i.message}`)};
  const {id, children} = result.output;
  const errors: string[] = [];
  const docs = new Set<string>(), ids = new Set([id]), routes = new Set<string>();
  const include = (set: Set<string>, value: string, label: string) => {
    if (set.has(value)) errors.push(`存在重复 ${label}：${value}`);
    set.add(value);
  };
  for (const node of children) {
    include(ids, node.id, '节点 id');
    if ('route' in node) include(routes, node.route, 'route');
    if (node.kind !== 'section') continue;
    for (const item of node.children ?? []) include(ids, item.id, '节点 id');
    for (const ref of node.pages ?? node.children!.flatMap(g => g.pages)) {
      include(docs, ref.doc, 'doc');
      include(routes, `/${docBase}/${ref.doc}`, 'route');
    }
    if (node.pages && (node.id === 'guide' || node.id === 'prototype' || node.id in Object.prototype))
      errors.push('侧栏 ID 保留');
  }
  if (children.filter(n => n.kind === 'section' && n.children).length > 1) errors.push('存在多个主手册');
  return {ok: !errors.length, docs: Array.from(docs), errors};
}
