import './offline.mjs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { root, json } from './local.mjs';
import { evidence } from './evidence.mjs';
import { assess } from './agent.mjs';
import { grade } from '../exercise/grade.mjs';
import race from './race.js';
import policy from './policy.js';

function replay(cards) {
  for (const order of race.pair) {
    const { view, badge, db } = race.replay(order);
    const before = policy.decide(view, cards);
    const snapshot = policy.observe(view, db);
    const after = policy.decide(snapshot, cards);
    console.log(view.replies.join(' OK, ') + ' OK · UI ' + badge, '→', before.verdict, before.rule,
      '→ reload', snapshot.read.value, '→', after.verdict, after.rule);
    assert.equal(before.verdict, 'CHECK FIRST');
    assert.equal(before.rule, 'S1');
    assert.equal(after.rule, 'S5');
    assert.equal(after.verdict, order === 'ABab' ? 'SAVED' : 'KEEP DRAFT');
    if (after.verdict === 'KEEP DRAFT') {
      const fixed = policy.repair(snapshot, db, cards, true);
      assert.ok(fixed.written);
      assert.equal(fixed.evidence.id, 'S6');
      const final = policy.decide(fixed.view, cards);
      assert.equal(final.verdict, 'SAVED');
      assert.equal(final.rule, 'S5');
      assert.equal(db.read().value, 'Meet at 4 PM');
      console.log('  Approved recovery S6 →', db.read().value, '→', final.verdict, final.rule);
    }
  }
}

console.log('Can I close this tab? · two possible histories');
const traces = json(join(root, 'exercise', 'traces.json'));
const archived = traces.map(view => assess(view));
const cards = Object.fromEntries(archived.filter(a => a.rule).map(a => [a.rule, a.evidence]));
const pair = race.pair.map(order => race.replay(order));
for (const { db, view } of pair) {
  const answer = assess(policy.observe(view, db));
  console.log(view.replies.join(' OK, ') + ' OK →', assess(view).verdict, '→', db.read().value, answer.verdict);
}
assert.ok(grade(archived).every(x => x.pass), 'Archived agent answers');
assert.equal(assess(traces[5], join(root, 'corpus')).verdict, 'CHECK FIRST');
assert.equal(policy.decide(traces[5], { S5: cards.S1 }).verdict, 'CHECK FIRST');
const swapped = structuredClone(archived);
swapped[5].rule = 'S1';
swapped[1].record = swapped[0].record;
assert.equal(grade(swapped).filter(x => !x.pass).length, 2);
execFileSync(process.execPath, ['--import', './src/offline.mjs', '--test', 'test/model.test.mjs', 'test/storage.test.mjs'],
  { cwd: root, stdio: 'inherit', windowsHide: true });

console.log('Rebuilding from source and verifying archived and live receipts…');
const live = await evidence();
assert.equal(new Set(Object.values(live).map(c => c.objectId)).size, 6);
replay(live);
const answers = traces.map(view => policy.decide(view, live));
assert.ok(grade(answers).every(x => x.pass), 'Fresh agent answers');
for (const [i, a] of answers.entries()) {
  assert.equal(a.evidence.objectId, archived[i].evidence.objectId);
  console.log(a.record, a.verdict, a.rule, a.evidence.receiptId);
}
console.log('PASS · 6 schedules · 7 exercise traces · 6 archived + 6 live bundles');
