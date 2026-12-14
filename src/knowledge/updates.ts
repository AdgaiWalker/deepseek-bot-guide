import type {Watch} from '../domain/profile';
import {versionParts} from '../domain/version.ts';
import type {PublicKnowledge} from './public';

// The server publishes one verified change; the browser never sends local state.
export function noticeSources(data: PublicKnowledge) {
  const {notice, evidence} = data;
  const links = data.entries.recipe.links;
  const byId = <T extends {id: string}>(list: readonly T[], id: string) => list.find(i => i.id === id)!;
  return {
    release: byId(evidence, notice.releaseId),
    observations: notice.readbackIds.map(id => byId(evidence, id)),
    action: byId(links, notice.actionId),
    scope: byId(links, notice.scopeId),
    update: byId(links, data.entries.log.objectId),
  };
}

export function publicUpdate(data: PublicKnowledge) {
  const {release, observations, action, scope} = noticeSources(data);
  return {
    topic: data.entries.recipe.objectId, version: data.version,
    source: release.href, evidence: observations.map(s => s.href),
    scope: scope.href, action: action.href,
  };
}

export type Change = ReturnType<typeof publicUpdate>;

export function compareUpdate(found: unknown, expected: Change, watch: Watch) {
  if (!found || typeof found !== 'object') return 'unknown';
  const entry = found as Change;
  if (['topic', 'version', 'source', 'scope', 'action'].some(k => !entry[k as keyof Change] || entry[k as keyof Change] !== expected[k as keyof Change])
    || !Array.isArray(entry.evidence) || entry.evidence.length !== 2
    || expected.evidence.length !== 2 || new Set(expected.evidence).size !== 2
    || !expected.evidence.every(href => href && entry.evidence.includes(href))) return 'unknown';
  const current = versionParts(entry.version), previous = versionParts(watch.baseline);
  if (!current || !previous) return 'unknown';
  const diff = current.findIndex((n, i) => n !== previous[i]);
  return diff < 0 ? 'same' : current[diff] > previous[diff] ? 'changed' : 'unknown';
}
