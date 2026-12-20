'use strict';
const $ = id => document.getElementById(id);
const cards = globalThis.Cards ?? {};
let step = 0;
let early = false;
let revealed = false;

function node(tag, text, cls = '') {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = cls;
  return el;
}
function row(title, value, cls = '') {
  const line = node('div', '', 'line');
  line.append(node('span', title), node('strong', value, cls));
  return line;
}
const time = value => value.replace('Meet at ', '');

function timeline(events) {
  const track = node('div', '', 'track');
  for (const event of events) {
    if (track.childElementCount) track.append(node('span', '→'));
    track.append(node('b', event, event.endsWith('OK') ? 'ack' : 'write'));
  }
  return track;
}

function panel(order, i, used) {
  const { db, view, badge } = Race.replay(order);
  let observed = step || early ? Policy.observe(view, db) : view;
  let fixed = false;
  if (step === 2 && Policy.decide(observed, cards).verdict === 'KEEP DRAFT') {
    const result = Policy.repair(observed, db, cards, true);
    fixed = result.written;
    observed = result.view;
    if (fixed) used.add(result.evidence);
  }
  const answer = Policy.decide(observed, cards);
  if (answer.evidence) used.add(answer.evidence);
  const article = node('article', '');
  const title = node('div', '', 'window');
  const heading = node('h2', 'Tab history 0' + (i + 1));
  const dots = node('span', '•••', 'dots');
  dots.setAttribute('aria-hidden', 'true');
  heading.prepend(dots);
  title.append(heading, node('span', '✓ ' + badge, 'badge'));
  const body = node('div', '', 'body');
  body.append(node('div', fixed ? 'Retained draft · resaved' : 'Latest draft · B', 'tiny'),
    node('p', view.draft.value, 'draft'),
    row('Replies', observed.replies.join(' OK  →  ') + ' OK', 'reply'),
    row(early && !step ? 'Early read' : 'Fresh read', observed.read?.value ?? 'Not checked'));
  if (revealed) {
    const events = [...order].map(c => c === c.toUpperCase() ? 'Write ' + c : c.toUpperCase() + ' OK');
    body.append(node('div', 'Original server order', 'tiny order'), timeline(events));
  }
  const cls = { 'KEEP DRAFT': 'bad', SAVED: 'good' }[answer.verdict] ?? '';
  const verdict = row('Agent · ' + (answer.rule ?? 'missing evidence'), answer.verdict, 'verdict ' + cls);
  verdict.classList.add('bottom');
  body.append(verdict);
  article.append(title, body);
  $('panels').append(article);
  return { observed, answer };
}

function render() {
  const orders = early ? Race.earlyPair.map(s => step ? s : s.slice(0, s.indexOf('b') + 1)) : Race.pair;
  $('status').textContent = early && !step ? 'Only B has replied.' : 'Both saves succeeded.';
  const used = new Set();
  $('panels').replaceChildren();
  const results = orders.map((order, i) => panel(order, i, used));
  const [first, second] = results;
  const possible = Race.possible(first.observed.replies, first.observed.read?.value);
  const missing = results.some(r => r.answer.missing) || (step === 2 && second.answer.verdict !== 'SAVED');
  const message = [
    ['Two outcomes fit the evidence. ' + possible.map(time).join(' or ') + '.',
      early ? 'A is unconfirmed. Even a matching read is too early.' : 'A saved 3 PM. B saved 4 PM. The replies cannot tell us which write finished last.',
      early ? 'Wait for A and read again →' : 'Check both histories →'],
    ['Only the first tab is safe to close.',
      'The second still holds your 4 PM draft. Resave it once against the version just read.',
      'Resave draft and verify →'],
    ['Both records now match the draft.',
      'The second tab sent one guarded write (R), then read the record again. Both can close.',
      'Replay from start ↺']
  ][step];
  if (missing) message.splice(0, 3, 'Keep the draft open.', 'Evidence is missing or recovery stopped.', 'Reset ↺');
  for (const [i, id] of ['finding', 'detail', 'next'].entries()) $(id).textContent = message[i];
  $('next').onclick = () => { step = missing ? 0 : (step + 1) % 3; render(); };
  $('early').textContent = early ? 'Back to both replies' : 'Try an early read';
  $('reveal').textContent = revealed ? 'Hide server order' : 'Reveal server order';
  $('reveal').setAttribute('aria-pressed', String(revealed));
  $('early').setAttribute('aria-pressed', String(early));
  [...$('steps').children].forEach((el, i) => {
    if (step === i) el.setAttribute('aria-current', 'step');
    else el.removeAttribute('aria-current');
  });
  $('steps').firstElementChild.textContent = early ? '01  Early' : '01  Replies';
  $('rules').replaceChildren();
  for (const rule of used) {
    const block = node('div', '');
    const link = node('a', rule.receiptId);
    link.href = 'proof/' + rule.id + '.json';
    block.append(node('p', rule.text), link, node('code', ' · ' + rule.query + ' · ' + rule.objectId));
    $('rules').append(block);
  }
}

$('reveal').onclick = () => { revealed = !revealed; render(); };
$('reset').onclick = () => { step = 0; early = revealed = $('drop').checked = false; queue(); render(); };
$('early').onclick = () => { early = !early; step = 0; revealed = false; render(); };
document.querySelector('header a').onclick = () => { $('proof').open = true; };
const table = node('table', '');
const heading = table.insertRow();
for (const title of ['Event order', 'Replies', 'Reload', 'Agent']) heading.append(node('th', title));
for (const order of Race.schedules()) {
  const { db, view } = Race.replay(order);
  const answer = Policy.decide(Policy.observe(view, db), cards);
  const line = table.insertRow();
  const events = [...order].map(c => c === c.toUpperCase() ? c : c.toUpperCase() + ' OK');
  for (const field of [events.join(' → '), view.replies.join(' → '), time(db.read().value), answer.verdict]) {
    line.append(node('td', field));
  }
}
$('orders').append(table);
function queue() {
  const { db, view, events } = Race.serialized(!$('drop').checked);
  const answer = Policy.decide(Policy.observe(view, db), cards);
  $('queue').replaceChildren(timeline(events), node('p',
    'Draft ' + time(view.draft.value) + ' · primary ' + time(db.read().value) + ' · ' +
    answer.verdict + ' (' + (answer.rule ?? 'missing evidence') + ')'));
}
$('drop').onchange = queue;
queue();
render();
