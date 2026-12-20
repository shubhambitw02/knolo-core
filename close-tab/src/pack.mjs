import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { root, json, sha } from './local.mjs';

export const queries = {
  S1: 'overlap replacements', S2: 'outstanding acknowledgement', S3: 'unsent generation',
  S4: 'boundary scope', S5: 'compare equality', S6: 'repair permission'
};
export const ids = Object.keys(queries);
export const source = id => readFileSync(join(root, 'corpus', id, 'SKILL.md'), 'utf8').trim();

export function build({ dir, run }, variant = false) {
  const skills = join(dir, 'skills');
  const managed = join(dir, 'managed');
  const config = join(dir, 'box.json');
  const out = join(dir, 'export');
  for (const folder of [managed, out, join(dir, 'grok')]) mkdirSync(folder);
  for (const id of ids) {
    mkdirSync(join(skills, id), { recursive: true });
    writeFileSync(join(skills, id, 'SKILL.md'), source(id) + (variant && id === 'S1' ? ' Variant.' : '') + '\n');
  }
  run('box', 'init', '--skills', skills, '--managed-skills', managed, '--config', config, '--agent', 'editor');
  run('box', 'build', '--config', config);
  const box = join(dir, '.knolo', 'box');
  const pins = json(join(box, 'pins.json'));
  assert.deepEqual(Object.keys(pins.scopes), ['skills']);
  assert.deepEqual(pins.skipped, []);
  const { sha256, stateRoot } = pins.scopes.skills;
  const report = JSON.parse(run('box', 'export', '--config', config, '--out', out, '--license', 'Apache-2.0'));
  const image = join(out, 'skills.v5');
  const bytes = readFileSync(image);
  assert.equal(sha(bytes), sha256);
  assert.deepEqual(bytes, readFileSync(join(box, 'skills.v5')));
  const verify = run('cli', 'verify', image);
  assert.equal(report.ok, true);
  assert.equal(report.license, 'Apache-2.0');
  assert.deepEqual(report.findings, []);
  assert.deepEqual(report.overrides, []);
  assert.equal(report.images.length, 1);
  assert.equal(report.images[0].chunks, ids.length);
  assert.equal(report.images[0].sha256, sha256);
  assert.equal(report.images[0].stateRoot, stateRoot);
  assert.equal(JSON.parse(verify).verified, true);
  assert.equal(JSON.parse(verify).stateRoot, stateRoot);
  const policy = join(box, 'policy.json');
  return { image, bytes, policy, pin: { sha256, stateRoot }, report, verify };
}

export async function search(w, pack) {
  const config = join(w.dir, 'mcp.json');
  const audit = join(w.dir, 'audit');
  mkdirSync(audit);
  w.run('cli', 'mount', 'add', 'sha256:' + pack.pin.sha256, '--path', pack.image,
    '--policy', pack.policy, '--config', config, '--id', 'skills', '--agent', 'reader', '--audit-dir', audit);
  assert.equal(json(config).mounts[0].principal, 'box:reader');
  const child = w.mcp(config);
  let stderr = '';
  child.stderr.on('data', b => { stderr += b; });
  const closed = once(child, 'close');
  const timer = setTimeout(() => child.kill(), 60000);
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let seq = 0;
  function send(msg) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
  }
  async function rpc(method, params) {
    const id = ++seq;
    send({ method, params, id });
    for (;;) {
      const { value, done } = await lines.next();
      if (done) throw Error('MCP stopped. ' + stderr);
      const response = JSON.parse(value);
      if (response.id !== id) continue;
      if (response.error || response.result.isError) throw Error(value);
      return response.result;
    }
  }
  const hits = {};
  try {
    const init = await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {},
      clientInfo: { name: 'tab-replay', version: '1.0' } });
    assert.equal(init.protocolVersion, '2025-11-25');
    send({ method: 'notifications/initialized' });
    const tool = async (name, args) => (await rpc('tools/call', { name, arguments: args })).structuredContent;
    const verified = (await tool('knolo_verify', { imageId: 'skills' })).results[0];
    assert.equal(verified.valid, true);
    assert.equal(verified.stateRoot, pack.pin.stateRoot);
    for (const [id, query] of Object.entries(queries)) {
      const result = await tool('knolo_search', { query, imageIds: ['skills'] });
      assert.equal(result.hits.length, 1, query);
      assert.equal(result.receipts.length, 1);
      const [hit] = result.hits;
      const { receiptId } = result.receipts[0];
      assert.match(receiptId, /^qr_[a-f0-9]+$/);
      const full = await tool('knolo_get', { imageId: 'skills', objectId: hit.objectId, stateRoot: hit.stateRoot });
      assert.equal(full.content, hit.excerpt);
      hits[id] = { hit, receiptId };
    }
  } finally {
    child.stdin.end();
    await closed;
    clearTimeout(timer);
  }
  return { hits, config };
}
