import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';

const upstreamCommit = '75ad7f7bd45573c1ed2c9b58dcd41f790c9eb104';
const testName = 'new Bots start on the preset the user set for new Bots';
const marker = 'DIYBOT_PRESET_READBACK ';
const checkout = process.argv[2];
assert.ok(checkout, '用法：node capture-readback.mts <DS-Bot v0.4.7 本地检出目录>');
const root = resolve(checkout);
const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], {encoding: 'utf8'}).trim();
assert.equal(git('rev-parse', 'HEAD'), upstreamCommit, '请使用 v0.4.7 的固定提交');
assert.equal(git('status', '--porcelain', '--untracked-files=no'), '', '请使用干净的上游检出');

const plugin = join(root, 'ds-bot');
const original = readFileSync(join(plugin, 'test', 'bot-agent-preset.test.js'), 'utf8');
const start = original.indexOf(`test('${testName}'`);
assert.ok(start >= 0);
const end = original.indexOf('\ntest(', start + 1);
assert.ok(end > start);
const section = original.slice(start, end);
const before = "  const saved = await host.call('set-prefs', { defaultBotPreset: 'research' })";
const after = '  assert.equal(bots.chief.agentPreset, undefined)';
assert.ok(section.includes(before) && section.includes(after), '上游对照测试结构发生变化');

const instrumented = section
  .replace(before, `  const existingBefore = await host.rt.botPresetOf(host.rt.botOf(before.id))\n${before}`)
  .replace(after, `${after}
  console.log(${JSON.stringify(marker)} + JSON.stringify({
    teamDefault: host.state().prefs.defaultBotPreset,
    existing: {
      before: existingBefore,
      after: await host.rt.botPresetOf(host.rt.botOf(before.id)),
    },
    newInherits: { saved: host.state().bots[writer.id].agentPreset, session: host.headers.get(writer.id) },
    newExplicitNamed: { saved: host.state().bots[explicit.id].agentPreset, session: host.headers.get(explicit.id) },
    newExplicitBuiltin: {
      saved: host.state().bots[onDefault.id].agentPreset ?? null,
      session: host.headers.get(onDefault.id),
    },
  }))`);

const filename = join(plugin, 'test', `diybot-readback-${randomUUID()}.test.js`);
writeFileSync(filename, original.slice(0, start) + instrumented + original.slice(end), {flag: 'wx'});
try {
  const stdout = execFileSync(process.execPath, [
    '--import', './test/harness-resolve.mjs', '--test', '--test-reporter=tap',
    '--test-timeout=120000', `--test-name-pattern=^${testName}$`, filename,
  ], {cwd: plugin, encoding: 'utf8'});
  const lines = stdout.split('\n').filter(line => line.startsWith(`# ${marker}`));
  assert.equal(lines.length, 1, '上游测试应输出一条读回记录');
  const observations: unknown = JSON.parse(lines[0].slice(marker.length + 2));
  console.log(JSON.stringify({version: 'v0.4.7', upstreamCommit, testName, environment: 'upstream_harness', observations}, null, 2));
} finally {
  rmSync(filename);
}
