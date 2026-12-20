import test from 'node:test';
import assert from 'node:assert/strict';
import race from '../src/race.js';
import policy from '../src/policy.js';

// Unit doubles supply rule identities only. npm test also requires the real MCP cards.
const cards = Object.fromEntries(['S1','S2','S3','S4','S5','S6'].map(id => [id, { id }]));
const { replay, schedules } = race;
const { decide, observe, repair } = policy;

function expect(view, verdict, rule, catalog = cards) {
  const answer = decide(view, catalog);
  assert.equal(answer.record, 'calendar/17');
  assert.equal(answer.verdict, verdict);
  assert.equal(answer.rule, rule);
  assert.equal(answer.evidence, catalog[rule]);
}

test('exhaustive oracle groups schedules by visible replies, without leaking order', () => {
  const oracle = { ABab: 4, ABba: 4, AaBb: 4, BAab: 3, BAba: 3, BbAa: 3 };
  assert.deepEqual(schedules().sort(), Object.keys(oracle).sort());
  const groups = new Map();
  for (const [order, hour] of Object.entries(oracle)) {
    const { db, view, badge } = replay(order);
    assert.equal(badge, 'Saved');
    assert.equal(db.read().value, 'Meet at ' + hour + ' PM');
    assert.deepEqual(view.replies, [...order.replace(/[AB]/g, '').toUpperCase()]);
    expect(view, 'CHECK FIRST', 'S1');
    expect(observe(view, db), hour === 4 ? 'SAVED' : 'KEEP DRAFT', 'S5');
    const key = JSON.stringify(view);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(hour);
  }
  assert.equal(groups.size, 2);
  for (const outcomes of groups.values()) assert.deepEqual([...new Set(outcomes)].sort(), [3, 4]);
  assert.deepEqual(replay('ABab').view, replay('BAab').view);
  for (const invalid of ['a', 'ABaa', 'AAB', 'Bx']) assert.throws(() => replay(invalid));
});

test('every proper prefix blocks close even after a primary read', () => {
  for (const schedule of schedules()) {
    for (let length = 0; length < 4; length++) {
      const { view, db } = replay(schedule.slice(0, length));
      expect(observe(view, db), 'CHECK FIRST', 'S2');
    }
  }
});

test('the extra observation separates the pair only after settlement', () => {
  const both = ['Meet at 3 PM', 'Meet at 4 PM'];
  for (const replies of [['A', 'B'], ['B', 'A']]) {
    assert.deepEqual(race.possible(replies), both);
    for (const value of both) assert.deepEqual(race.possible(replies, value), [value]);
  }
  assert.deepEqual(race.possible(['B'], 'Meet at 4 PM'), both);
});

test('queue B behind A, retain B when A cannot be reconciled', () => {
  const queued = race.serialized();
  assert.deepEqual(queued.events, ['Send A', 'A OK', 'Send B', 'B OK']);
  assert.equal(queued.db.read().value, 'Meet at 4 PM');
  expect(observe(queued.view, queued.db), 'SAVED', 'S5');
  const blocked = race.serialized(false);
  assert.deepEqual(blocked.events, ['Send A']);
  assert.equal(blocked.view.draft.value, 'Meet at 4 PM');
  assert.equal(blocked.db.read().value, 'Meet at 3 PM');
  expect(observe(blocked.view, blocked.db), 'KEEP DRAFT', 'S3');
});

test('a matching read started early can arrive late', () => {
  const early = replay('Bb');
  const stale = observe(early.view, early.db).read;
  const final = replay('BbAa');
  assert.equal(stale.value, final.view.draft.value);
  assert.notEqual(stale.value, final.db.read().value);
  expect({ ...final.view, read: stale }, 'CHECK FIRST', 'S4');
  expect(observe(final.view, final.db), 'KEEP DRAFT', 'S5');
});

test('record, scope and generation are checked even when text matches', () => {
  const { view, db } = replay('ABba');
  const v = observe(view, db);
  const { read } = v;
  for (const patch of [{ record: 'calendar/71' }, { authority: 'cache' }, { authority: 'replica' },
    { start: null }, { start: { ...read.start, edit: 1 } },
    { start: { ...read.start, record: 'calendar/71' } }, { value: null }]) {
    expect({ ...v, read: { ...read, ...patch } }, 'CHECK FIRST', 'S4');
  }
  for (const patch of [{ exclusive: false }, { complete: false }, { complete: undefined },
    { replies: ['A', 'A'] }, { replies: ['A', 'C'] }, { sends: [v.sends[0], v.sends[0]] },
    { sends: [{ ...v.sends[0], record: 'calendar/71' }, v.sends[1]] }, { draft: {} },
    { draft: { edit: 2, value: 'changed' } }]) expect({ ...v, ...patch }, 'CHECK FIRST', 'S4');
  for (const value of ['Meet at 5 PM', '', v.draft.value]) {
    expect({ ...v, draft: { edit: 3, value } }, 'KEEP DRAFT', 'S3');
  }
  assert.equal(decide(null, cards).verdict, 'CHECK FIRST');
});

test('lost ACK, timeout or queued retry cannot be erased by a matching value', () => {
  const { db, view } = replay('ABab');
  expect(observe({ ...view, replies: ['B'] }, db), 'CHECK FIRST', 'S2');
  const retry = { ...view.sends[0], id: 'A2' };
  expect(observe({ ...view, sends: [...view.sends, retry] }, db), 'CHECK FIRST', 'S2');
});

test('empty strings are data, equality does not trim or fold case', () => {
  const { db, view } = replay('ABab');
  for (const value of ['', 'meet at 4 pm', 'Meet at 4 PM ']) {
    db.put(value);
    expect(observe(view, db), 'KEEP DRAFT', 'S5');
  }
  view.draft.value = view.sends[1].value = '';
  db.put('');
  expect(observe(view, db), 'SAVED', 'S5');
});

test('missing or irrelevant evidence cannot authorize a verdict or a repair', () => {
  const { db, view } = replay('ABab');
  const v = observe(view, db);
  for (const catalog of [null, {}, { S5: cards.S1 }]) {
    assert.deepEqual(decide(v, catalog), { record: v.record, verdict: 'CHECK FIRST', missing: 'S5' });
  }
  const stale = replay('BAab');
  const before = observe(stale.view, stale.db);
  assert.equal(repair(before, stale.db, { S5: cards.S5 }, true).written, false);
  assert.equal(stale.db.read().revision, 2);
});

test('repair retains the buffer, requires approval, writes once and checks again', () => {
  const { view, db } = replay('BAab');
  const v = observe(view, db);
  const original = structuredClone(v);
  assert.equal(repair(v, db, cards, false).written, false);
  const next = repair(v, db, cards, true);
  assert.equal(next.written, true);
  assert.equal(next.evidence.id, 'S6');
  assert.deepEqual(v, original);
  assert.deepEqual(next.view.replies, ['A', 'B', 'R']);
  assert.equal(db.read().revision, 3);
  assert.equal(next.view.read.value, 'Meet at 4 PM');
  assert.equal(db.read().value, 'Meet at 4 PM');
  expect(next.view, 'SAVED', 'S5');
  assert.equal(repair(next.view, db, cards, true).written, false);
  assert.equal(repair(v, db, cards, true).written, false);
  assert.equal(db.read().revision, 3);
});

test('unknown content, pending work and intervening writes stop recovery', () => {
  for (const mode of ['before', 'between', 'pending', 'aba', 'unsent']) {
    const { view, db } = replay('BAab');
    if (mode === 'before') db.put('Dentist');
    if (mode === 'pending') view.replies.pop();
    if (mode === 'unsent') view.draft = { edit: 3, value: 'Dentist' };
    const v = observe(view, db);
    if (mode === 'between' || mode === 'aba') db.put('Third party');
    if (mode === 'aba') db.put(v.read.value);
    const previous = db.read();
    const result = repair(v, db, cards, true);
    assert.equal(result.written, false);
    assert.deepEqual(db.read(), previous);
    assert.deepEqual(result.view.draft, v.draft);
  }
});

test('mixing an old value with a newer revision cannot authorize a repair', () => {
  const { view, db } = replay('BAab');
  const old = observe(view, db);
  db.put('Unrelated change');
  const latest = db.read();
  old.read.revision = latest.revision;
  assert.equal(repair(old, db, cards, true).written, false);
  assert.deepEqual(db.read(), latest);
});

test('the two early reads expose identical observations to the agent', () => {
  const reads = race.earlyPair.map(order => {
    const { view, db } = replay(order.slice(0, order.indexOf('b') + 1));
    const observed = observe(view, db);
    expect(observed, 'CHECK FIRST', 'S2');
    return observed;
  });
  assert.deepEqual(reads[0], reads[1]);
});

test('a sparse reply list or read capture is incomplete evidence', () => {
  const { view, db } = replay('ABab');
  const v = observe(view, db);
  delete v.read.start.after[0];
  expect(v, 'CHECK FIRST', 'S4');
  delete v.replies[0];
  expect(v, 'CHECK FIRST', 'S4');
});

test('a completed repair still needs a suitable new read before close', () => {
  const { view, db } = replay('BAab');
  const old = observe(view, db);
  const read = db.read;
  db.read = () => ({ ...read(), authority: 'replica' });
  const repaired = repair(old, db, cards, true);
  assert.equal(repaired.written, true);
  assert.equal(repaired.view.read.value, view.draft.value);
  expect(repaired.view, 'CHECK FIRST', 'S4');
});
