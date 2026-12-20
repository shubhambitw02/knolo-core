// Shared by the local HTML and Node. Uppercase = commit, lowercase = reply.
(function (root) {
  'use strict';
  const record = 'calendar/17';
  const A = { id: 'A', record, edit: 1, value: 'Meet at 3 PM' };
  const B = { id: 'B', record, edit: 2, value: 'Meet at 4 PM' };
  const pair = ['ABab', 'BAab'];
  const earlyPair = ['ABba', 'BbAa'];

  function schedules(prefix = '') {
    if (prefix.length === 4) return [prefix];
    return [...'ABab']
      .filter(e => !prefix.includes(e) && (e === e.toUpperCase() || prefix.includes(e.toUpperCase())))
      .flatMap(e => schedules(prefix + e));
  }

  function server() {
    let value = '', revision = 0;
    return {
      put(next) {
        value = next;
        revision++;
        return true;
      },
      replaceIfCurrent(expected, next) {
        if (expected.record !== record || expected.revision !== revision || expected.value !== value) return false;
        return this.put(next);
      },
      read() {
        return { record, value, revision, authority: 'primary' };
      }
    };
  }

  // Simulate the broken UI independently from the state a careful host tracks.
  function replay(events) {
    const db = server();
    const sends = [{ ...A }, { ...B }];
    const view = { record, exclusive: true, complete: true,
      draft: { edit: B.edit, value: B.value }, sends, replies: [] };
    let badge = 'Saving';
    let prefix = '';
    for (const event of events) {
      prefix += event;
      if (!schedules().some(s => s.startsWith(prefix))) throw Error('Impossible event order');
      if (event === 'A' || event === 'B') db.put(event === 'A' ? A.value : B.value);
      else {
        view.replies.push(event.toUpperCase());
        if (event === 'b') badge = 'Saved';
      }
    }
    return { db, view, badge };
  }

  // Enumerate possible final values in the two-request model. Only compare
  // visible observations. A missing delivery may arrive at any later step.
  function possible(replies, sampled) {
    const outcomes = new Set();
    for (const order of schedules()) {
      for (let n = 0; n <= order.length; n++) {
        const { db, view } = replay(order.slice(0, n));
        if (view.replies.join('') !== replies.join('')) continue;
        if (sampled !== undefined && db.read().value !== sampled) continue;
        outcomes.add(replay(order).db.read().value);
      }
    }
    return [...outcomes].sort();
  }

  // Counterfactual with the same edits. B is queued locally while A is pending.
  // Failure to confirm A leaves B in the buffer instead of racing the old request.
  function serialized(acknowledgeA = true) {
    const db = server();
    const view = { record, exclusive: true, complete: true,
      draft: { edit: B.edit, value: B.value }, sends: [], replies: [] };
    const events = [];
    for (const request of [A, B]) {
      view.sends.push({ ...request });
      events.push('Send ' + request.id);
      db.put(request.value);
      if (request === A && !acknowledgeA) break;
      view.replies.push(request.id);
      events.push(request.id + ' OK');
    }
    return { db, view, events };
  }

  const api = { schedules, replay, pair, earlyPair, possible, serialized };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Race = api;
})(globalThis);
