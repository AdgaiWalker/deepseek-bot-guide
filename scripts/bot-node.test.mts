import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import fc from 'fast-check';

function canonicalizeMarkdown(bytes: Uint8Array): string {
  let text = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
  if (text.startsWith('\uFEFF')) text = text.slice(1);
  return `${text.replace(/\r\n?/g, '\n').normalize('NFC').replace(/\n+$/, '')}\n`;
}

function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('RFC 8785 forbids non-finite numbers');
    return JSON.stringify(Object.is(value, -0) ? 0 : value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(item => (item === undefined ? 'null' : canonicalizeJson(item))).join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter(key => record[key] !== undefined)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${keys.map(key => `${JSON.stringify(key)}:${canonicalizeJson(record[key])}`).join(',')}}`;
  }
  throw new TypeError(`Unsupported JSON value type: ${typeof value}`);
}

test('bot-node.json 开放协议清单、工作流规范化哈希与 Ed25519 签名一致', async () => {
  const manifest = JSON.parse(
    readFileSync(new URL('../static/.well-known/bot-node.json', import.meta.url), 'utf8'),
  ) as {
    specVersion: string;
    origin: string;
    identity: {keyId: string; algorithm: string; publicKey: string};
    workflows: Array<{id: string; pageUrl: string; rawUrl: string; canonicalSha256: string}>;
    signature: {keyId: string; algorithm: string; canonicalization: string; value: string};
  };

  assert.equal(manifest.specVersion, '0.1');
  assert.equal(manifest.origin, 'https://goodloop.si');
  assert.equal(manifest.identity.algorithm, 'Ed25519');
  assert.equal(manifest.signature.keyId, manifest.identity.keyId);
  assert.equal(manifest.signature.canonicalization, 'rfc8785');
  assert.ok(manifest.workflows.length >= 1);

  for (const workflow of manifest.workflows) {
    assert.equal(new URL(workflow.pageUrl).origin, manifest.origin);
    assert.equal(new URL(workflow.rawUrl).origin, manifest.origin);
    const relativePath = new URL(workflow.rawUrl).pathname.replace(/^\//, '');
    const rawBytes = readFileSync(new URL(`../static/${relativePath}`, import.meta.url));
    const canonical = canonicalizeMarkdown(rawBytes);
    assert.equal(rawBytes.toString('utf8'), canonical, `${relativePath} 应保持规范化 LF/NFC 格式`);
    const digest = Buffer.from(
      await crypto.subtle.digest('SHA-256', Buffer.from(canonical, 'utf8')),
    ).toString('hex');
    assert.equal(`sha256:${digest}`, workflow.canonicalSha256);
  }

  const {signature, ...unsigned} = manifest;
  const jcs = canonicalizeJson(unsigned);
  const pubKey = await crypto.subtle.importKey(
    'raw',
    Buffer.from(manifest.identity.publicKey, 'base64url'),
    {name: 'Ed25519'},
    false,
    ['verify'],
  );
  const verified = await crypto.subtle.verify(
    'Ed25519',
    pubKey,
    Buffer.from(signature.value, 'base64url'),
    Buffer.from(jcs, 'utf8'),
  );
  assert.equal(verified, true, 'bot-node.json Ed25519 签名验证失败');
});

test('static/_headers 与 vercel.json 为 bot-node.json 与 workflows 配置 UTF-8 响应头', () => {
  const headers = readFileSync(new URL('../static/_headers', import.meta.url), 'utf8');
  assert.match(headers, /\/\.well-known\/bot-node\.json\s*\n\s*Content-Type:\s*application\/json;\s*charset=utf-8/);
  assert.match(headers, /\/workflows\/\*\.md\s*\n\s*Content-Type:\s*text\/markdown;\s*charset=utf-8/);

  const vercel = JSON.parse(
    readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'),
  ) as {headers: Array<{source: string; headers: Array<{key: string; value: string}>}>};
  const headerOf = (source: string, key: string) =>
    vercel.headers
      .find(rule => rule.source === source)
      ?.headers.find(entry => entry.key.toLowerCase() === key.toLowerCase())?.value;

  assert.equal(headerOf('/.well-known/bot-node.json', 'Content-Type'), 'application/json; charset=utf-8');
  assert.equal(headerOf('/workflows/:name.md', 'Content-Type'), 'text/markdown; charset=utf-8');
});

test('55cf44c · 工作流换行、BOM 和 Unicode 等价写法不改变规范文本，JSON 对象键顺序无关', () => {
  fc.assert(fc.property(fc.array(fc.stringMatching(/^[a-z0-9]{1,18}$/), {minLength: 1}),
    fc.integer({min: 0, max: 12}), fc.dictionary(fc.string(), fc.jsonValue()), (lines, padding, obj) => {
      const body = lines.map(line => 'café ' + line).join('\n');
      const normalized = (text: string) => canonicalizeMarkdown(Buffer.from(text));
      for (const sep of ['\r', '\r\n', '\n']) {
        const variant = '\uFEFF' + body.normalize('NFD').replaceAll('\n', sep) + sep.repeat(padding);
        assert.equal(normalized(variant), body + '\n');
        assert.equal(normalized(normalized(variant)), normalized(variant));
      }
      assert.equal(canonicalizeJson(obj), canonicalizeJson(Object.fromEntries(Object.entries(obj).reverse())));
    }), {seed: 552021, numRuns: 75});
});
