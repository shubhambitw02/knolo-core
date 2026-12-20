// Intentionally red. Run explicitly with node demo/naive.mjs.
import assert from 'node:assert/strict';
import race from '../src/race.js';

for (const order of race.pair) {
  const { db, view, badge } = race.replay(order);
  console.log(view.replies.join(' OK, '), 'OK /', badge, '/ reload:', db.read().value);
  if (badge === 'Saved') assert.equal(db.read().value, view.draft.value, 'Saved must survive reload');
}
