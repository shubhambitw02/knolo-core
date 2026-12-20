// A second implementation of the storage side. Every SQL statement gets a
// new connection. Only committed disk state can reach the next observation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { checkedCard, assess } from '../src/agent.mjs';
import { json, root, save } from '../src/local.mjs';
import policy from '../src/policy.js';
import race from '../src/race.js';

function openStore(t) {
  const dir = mkdtempSync(join(tmpdir(), 'tab-sql-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  function run(sql, args = [], method = 'run') {
    const db = new DatabaseSync(join(dir, 'meeting.sqlite'));
    try {
      return db.prepare(sql)[method](...args);
    } finally {
      db.close();
    }
  }
  run('CREATE TABLE notes (record TEXT PRIMARY KEY, value TEXT NOT NULL, revision INTEGER NOT NULL) STRICT');
  run("INSERT INTO notes VALUES ('calendar/17', '', 0), ('calendar/18', 'untouched', 0)");
  return {
    put(value) {
      const result = run('UPDATE notes SET value = ?, revision = revision + 1 WHERE record = ?', [value, 'calendar/17']);
      assert.equal(result.changes, 1);
    },
    read(record = 'calendar/17') {
      return { authority: 'primary', ...run('SELECT * FROM notes WHERE record = ?', [record], 'get') };
    },
    replaceIfCurrent(expected, value) {
      if (expected.record !== 'calendar/17') return false;
      const result = run(`UPDATE notes SET value = ?, revision = revision + 1
        WHERE record = ? AND revision = ? AND value = ?`,
      [value, expected.record, expected.revision, expected.value]);
      return result.changes === 1;
    }
  };
}

const cards = { S5: checkedCard('S5'), S6: checkedCard('S6') };
function execute(t, order) {
  const store = openStore(t);
  const { view } = race.replay(''); // Only the two sends. SQLite owns every write.
  const pending = new Map();
  for (const event of order) {
    if (event === 'A' || event === 'B') {
      store.put(view.sends.find(s => s.id === event).value);
      pending.set(event.toLowerCase(), event);
    } else {
      assert.ok(pending.has(event));
      view.replies.push(pending.get(event));
      pending.delete(event);
    }
  }
  return { store, view };
}

test('SQLite reload after all six orders, then reopen after each guarded repair', t => {
  const histories = new Map();
  let stale = 0;
  for (const order of race.schedules()) {
    const { store, view } = execute(t, order);
    const before = assess(view);
    assert.equal(before.verdict, 'CHECK FIRST');
    assert.equal(before.rule, 'S1');
    const snapshot = policy.observe(view, store);
    const after = assess(snapshot);
    assert.equal(after.rule, 'S5');
    assert.equal(after.evidence.bundleSha256, cards.S5.bundleSha256);
    const old = order.indexOf('A') > order.indexOf('B');
    assert.equal(snapshot.read.value, old ? 'Meet at 3 PM' : 'Meet at 4 PM');
    assert.equal(after.verdict, old ? 'KEEP DRAFT' : 'SAVED');
    histories.set(order, view);
    if (old) {
      stale++;
      const fixed = policy.repair(snapshot, store, cards, true);
      assert.equal(fixed.written, true);
      assert.equal(fixed.evidence.id, 'S6');
      assert.equal(assess(fixed.view).verdict, 'SAVED');
    }
    assert.equal(store.read().value, 'Meet at 4 PM');
    assert.equal(store.read().revision, old ? 3 : 2);
    assert.equal(store.read('calendar/18').value, 'untouched');
  }
  assert.equal(histories.size, 6);
  assert.equal(stale, 3);
  assert.deepEqual(histories.get('ABab'), histories.get('BAab'));
});

test('SQLite rejects a stale revision and a mixed snapshot even with approval', t => {
  const { store, view } = execute(t, 'BAab');
  const old = policy.observe(view, store);
  store.put('Different appointment');
  const current = store.read();
  assert.equal(policy.repair(old, store, cards, true).written, false);
  old.read.revision = current.revision;
  assert.equal(policy.repair(old, store, cards, true).written, false);
  assert.deepEqual(store.read(), current);
});

test('a real, verified S1 bundle plus its matching citation cannot substitute for S5', t => {
  const folder = mkdtempSync(join(tmpdir(), 'tab-evidence-'));
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 3 }));
  const proof = join(root, 'proof');
  for (const name of ['skills.v5', 'pin.json', 'S1.json']) {
    copyFileSync(join(proof, name), join(folder, name));
  }
  copyFileSync(join(proof, 'S1.json'), join(folder, 'S5.json'));
  const { S1 } = json(join(proof, 'outputs.json'));
  save(join(folder, 'outputs.json'), { S1, S5: S1 });
  const { store, view } = execute(t, 'ABab');
  assert.equal(assess(view, folder).rule, 'S1');
  const match = policy.observe(view, store);
  assert.equal(assess(match).verdict, 'SAVED');
  assert.deepEqual(assess(match, folder), {
    record: 'calendar/17', verdict: 'CHECK FIRST', missing: 'S5'
  });
});
