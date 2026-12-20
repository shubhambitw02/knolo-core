// Only client observations enter this module. No schedule, clock, UI badge or case ID.
(function (root) {
  'use strict';
  const text = x => typeof x === 'string' && x.trim().length > 0;
  const edit = x => Number.isSafeInteger(x) && x > 0;
  // The array iterator visits holes. Array.every would skip missing entries.
  const same = (a, b) => a.length === b.length && [...a].every((x, i) => x === b[i]);

  // Capture when starting the read. A response arriving after the last ACK
  // could still have been sampled before that ACK.
  function begin(view) {
    return { record: view.record, edit: view.draft.edit, after: [...view.replies] };
  }

  function observe(view, db) {
    const start = begin(view);
    const { record, value, authority, revision } = db.read();
    const read = { start, record, value, authority };
    // Early snapshots must not reveal a commit count. A revision is needed
    // only for a conditional repair after settlement.
    if (required({ ...view, read }) === 'S5' && value !== view.draft.value) read.revision = revision;
    return { ...view, read };
  }

  function required(view) {
    if (!view || view.complete !== true || view.exclusive !== true || !text(view.record)) return 'S4';
    const { draft, sends, replies, read, record } = view;
    if (!edit(draft?.edit) || typeof draft.value !== 'string' ||
        !Array.isArray(sends) || !Array.isArray(replies)) return 'S4';
    const ids = new Set();
    const values = new Map([[draft.edit, draft.value]]);
    for (const s of sends) {
      if (!text(s?.id) || ids.has(s.id) || s.record !== record || !edit(s.edit) ||
          s.edit > draft.edit || typeof s.value !== 'string' ||
          (values.has(s.edit) && values.get(s.edit) !== s.value)) return 'S4';
      ids.add(s.id);
      values.set(s.edit, s.value);
    }
    if (new Set(replies).size !== replies.length) return 'S4';
    for (const id of replies) if (!ids.has(id)) return 'S4';
    if (!sends.some(s => s.edit === draft.edit)) return 'S3';
    if (replies.length !== ids.size) return 'S2';
    if (!read) return 'S1';
    if (read.authority !== 'primary' || read.record !== record || typeof read.value !== 'string' ||
        read.start?.record !== record || read.start.edit !== draft.edit ||
        !Array.isArray(read.start.after) || !same(read.start.after, replies)) return 'S4';
    return 'S5';
  }

  // The host supplies a catalog from the verified retrieval boundary.
  function decide(view, catalog) {
    const rule = required(view);
    const evidence = catalog?.[rule];
    const record = text(view?.record) ? view.record : null;
    if (evidence?.id !== rule) return { record, verdict: 'CHECK FIRST', missing: rule };
    let verdict = 'CHECK FIRST';
    if (rule === 'S3') verdict = 'KEEP DRAFT';
    if (rule === 'S5') verdict = view.draft.value === view.read.value ? 'SAVED' : 'KEEP DRAFT';
    return { record, verdict, rule, evidence };
  }

  // A real async adapter must hold the per-record queue and re-check the
  // generation after each await. Compare and replace in ONE storage operation.
  function repair(view, db, catalog, approved) {
    const prior = decide(view, catalog);
    const refused = reason => ({ view, reason, written: false });
    if (prior.rule !== 'S5' || prior.verdict !== 'KEEP DRAFT') return refused('No settled mismatch');
    if (catalog?.S6?.id !== 'S6' || approved !== true) return refused('Need repair rule and approval');
    const { record, draft, sends, replies, read } = view;
    if (!edit(read.revision) || !sends.some(s => s.edit < draft.edit && s.value === read.value)) {
      return refused('Unknown version or unrelated edit');
    }
    let id = 'R';
    while (replies.includes(id)) id += 'R';
    if (typeof db.replaceIfCurrent !== 'function' ||
        db.replaceIfCurrent(read, draft.value) !== true) return refused('Conflict');
    const sent = { id, record, edit: draft.edit, value: draft.value };
    const next = { ...view, sends: [...sends, sent], replies: [...replies, id] };
    return { view: observe(next, db), written: true, evidence: catalog.S6 };
  }

  const api = { begin, observe, required, decide, repair };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Policy = api;
})(globalThis);
