import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mountKnowledgeImageV5, verifyKnoloReceiptBundleV1 } from '@knolo/core';
import { root, json, sha } from './local.mjs';
import { bind } from './evidence.mjs';
import { ids } from './pack.mjs';
import policy from './policy.js';

// Trust anchor = reviewed checkout including pin.json, corpus and outputs.json.
// No trace contents enter a query. Verify just the rule needed by this view.
export function checkedCard(id, folder = join(root, 'proof')) {
  if (!ids.includes(id)) return null;
  try {
    const pin = json(join(folder, 'pin.json'));
    const image = readFileSync(join(folder, 'skills.v5'));
    const bytes = readFileSync(join(folder, id + '.json'));
    const bundle = JSON.parse(bytes);
    const { verify, cite } = json(join(folder, 'outputs.json'))[id];
    assert.equal(sha(image), pin.sha256);
    assert.equal(cite.bundleSha256, 'sha256-' + sha(bytes));
    assert.deepEqual(cite.pack, { byteSha256: pin.sha256, stateRoot: pin.stateRoot });
    const checked = verifyKnoloReceiptBundleV1(bundle, image);
    assert.deepEqual(checked, verify);
    assert.equal(checked.decision, 'allow');
    assert.equal(checked.redactedCaller, true);
    assert.equal(checked.principal, 'box:reader');
    const r = bundle.receipt;
    const [span] = r.returned;
    const obj = mountKnowledgeImageV5(image).objects.find(o => o.id === span.objectId);
    const hit = { ...span, imageId: r.imageId, stateRoot: checked.stateRoot,
      planRoot: r.queryResult.planRoot, resultRoot: r.queryResult.resultRoot,
      excerpt: new TextDecoder('utf-8', { fatal: true }).decode(obj.bytes) };
    return bind(id, bundle, hit, pin, cite);
  } catch {
    return null;
  }
}

export function assess(view, folder) {
  const id = policy.required(view);
  return policy.decide(view, { [id]: checkedCard(id, folder) });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await import('./offline.mjs');
  const input = json(process.argv[2]);
  const results = (Array.isArray(input) ? input : [input]).map(view => assess(view));
  console.log(JSON.stringify(results, null, 2));
  if (results.some(x => x.missing)) process.exitCode = 1;
}
