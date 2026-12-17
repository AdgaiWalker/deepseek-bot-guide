import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {
  analyzeStreamDrift,
  extractTreePageSlots,
  safeFetchText,
  type StreamManifest,
  type StreamDriftReport,
  type StreamsRegistry,
} from '../packages/stream-river-core/src/index.ts';

const wikiRoot = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const jsonMode = args.includes('--json');
const explicitUrl = args.find(a => !a.startsWith('-'));

const [treeRaw, streamsRaw] = await Promise.all([
  readFile(resolve(wikiRoot, 'content/goodloop-tree.json'), 'utf8').then(JSON.parse),
  readFile(resolve(wikiRoot, 'content/streams.json'), 'utf8').then(JSON.parse) as Promise<StreamsRegistry>,
]);

const slots = extractTreePageSlots(treeRaw);
const targets = explicitUrl
  ? [{id: 'custom', name: explicitUrl, manifestUrl: explicitUrl.endsWith('.json') ? explicitUrl : `${explicitUrl.replace(/\/+$/, '')}/.well-known/river.json`}]
  : streamsRaw.streams;

type RiverCheckReport =
  | {ok: true; manifestUrl: string; report: StreamDriftReport}
  | {ok: false; manifestUrl: string; error: string};
const reports: RiverCheckReport[] = [];
for (const stream of targets) {
  try {
    const res = await safeFetchText(stream.manifestUrl, {timeoutMs: 8_000});
    if (res.status !== 200) {
      throw new Error(`HTTP ${res.status}`);
    }
    const manifest = JSON.parse(res.text) as StreamManifest;
    const report = analyzeStreamDrift({
      stream: {id: manifest.stream?.id || stream.id, name: manifest.stream?.name || stream.name},
      manifest,
      slots,
    });
    reports.push({ok: true, manifestUrl: stream.manifestUrl, report});
  } catch (err) {
    reports.push({
      ok: false,
      manifestUrl: stream.manifestUrl,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

if (jsonMode) {
  console.log(JSON.stringify({checkedAt: new Date().toISOString(), reports}, null, 2));
} else {
  for (const entry of reports) {
    if (!entry.ok) {
      console.error(`✗ ${entry.manifestUrl}: ${entry.error}`);
      continue;
    }
    const r = entry.report!;
    console.log(
      `✓ ${r.streamName} (${r.streamId}) · 远端 ${r.totalRemoteItems} 篇 | 新增 ${r.newItems.length} · 变更 ${r.updatedItems.length} · 撤回 ${r.withdrawnItems.length}`,
    );
  }
}
