import {teamPreset} from '../../content/knowledge/team-preset.ts';

const nonEmpty = (...values: unknown[]) => values.every(v => typeof v === 'string' && v.trim().length > 0);
const matches = (obj: Record<string, unknown>, expected: Record<string, unknown>) =>
  Object.entries(expected).every(([k, v]) => obj[k] === v);
const format = (data: unknown) => JSON.stringify(data, null, 2) + '\n';

export function projectReadbacks(harnessText: string, desktopText: string, relationId: string) {
  const src = JSON.parse(harnessText);
  const harnessHead = {
    version: teamPreset.version, upstreamCommit: teamPreset.commit, environment: 'upstream_harness',
  };
  if (!matches(src, harnessHead)) throw new Error('配置读回范围与知识案例不匹配');
  const obs = src.observations;
  const before = obs?.existing?.before?.id, after = obs?.existing?.after?.id;
  const inherited = obs?.newInherits?.session, named = obs?.newExplicitNamed?.session;
  const builtin = obs?.newExplicitBuiltin?.session, teamDefault = obs?.teamDefault;
  if (!nonEmpty(before, inherited, named, builtin, teamDefault)
    || after !== before || obs.newExplicitBuiltin.saved !== null
    || inherited !== teamDefault || obs.newInherits.saved !== inherited
    || obs.newExplicitNamed.saved !== named) {
    throw new Error('配置读回缺少已标注的四种场景');
  }

  const d = JSON.parse(desktopText);
  const desktopHead = {
    product: teamPreset.product, version: teamPreset.version, engine: teamPreset.engine,
    environment: 'isolated_macos_desktop', sourceCommit: teamPreset.commit,
    relationId, configuredModel: false, teamDefaultBefore: null,
  };
  const ex = d.cases?.existing, inh = d.cases?.['new-inherits'];
  const exp = d.cases?.['new-explicit-name'], def = d.cases?.['new-explicit-null'];
  if (!matches(d, desktopHead) || !nonEmpty(d.teamDefaultAfter, ex?.before)
    || ex.after !== ex.before || inh?.selection !== 'omitted' || inh.savedPreset !== d.teamDefaultAfter
    || exp?.selection !== ex.before || exp.savedPreset !== ex.before
    || def?.selection !== 'ds-bot-default' || def.savedPreset !== null
    || def.desktopLabel !== 'DS Bot 默认（标准）') {
    throw new Error('桌面配置读回与 v0.4.7 的四个核对场景不匹配');
  }

  return [
    format({...harnessHead, observations: {teamDefault, existing: {before, after}, inherited, named, builtin}}),
    format({
      ...desktopHead, teamDefaultAfter: d.teamDefaultAfter,
      cases: {
        existing: {before: ex.before, after: ex.after},
        'new-inherits': {selection: 'omitted', savedPreset: inh.savedPreset},
        'new-explicit-name': {selection: exp.selection, savedPreset: exp.savedPreset},
        'new-explicit-null': {selection: 'ds-bot-default', savedPreset: null, desktopLabel: def.desktopLabel},
      },
    }),
  ] as const;
}
