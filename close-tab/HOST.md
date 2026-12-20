# Host contract

Use this policy before closing a tab, discarding a local buffer or reporting that an edit survived. The example reads the persisted record without replacing the draft. Never test for data loss by refreshing away the only copy.

## Observable inputs

Pass a single JSON object or an array to `node src/agent.mjs path/to/observations.json`. Use synthetic or appropriately protected local data. The command reads local files and prints the record ID, verdict, rule and evidence. It omits draft text from the output. Keep record IDs out of public logs. The reference code never clicks a live tab or writes to a real service.

```json
{
  "record": "calendar/17",
  "exclusive": true,
  "complete": true,
  "draft": { "edit": 2, "value": "Meet at 4 PM" },
  "sends": [
    { "id": "A", "record": "calendar/17", "edit": 1, "value": "Meet at 3 PM" },
    { "id": "B", "record": "calendar/17", "edit": 2, "value": "Meet at 4 PM" }
  ],
  "replies": ["A", "B"],
  "read": {
    "start": { "record": "calendar/17", "edit": 2, "after": ["A", "B"] },
    "record": "calendar/17",
    "authority": "primary",
    "value": "Meet at 3 PM"
  }
}
```

- The host owns a complete per-record log. Scope IDs to the account, resource and field. Mint unique request IDs including retries. Record every send before dispatch. A new edit gets a monotonically increasing positive integer even if the user types the same text.
- Set `exclusive` only for an isolated writer with no competing tabs, devices, jobs or queued external changes. Set `complete` only if all relevant work is tracked, including offline queues. Unknown history after a restart cannot establish either flag. The policy trusts host observations and cannot authenticate those assertions.
- A reply means the server committed that exact full replacement. A generic success callback, optimistic cache, abort or [HTTP 202](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.3) is insufficient. Keep unresolved requests in the log.
- Omit `read` until checking. Capture `Policy.begin(view)` when dispatching the read. Bind the returned value to that capture, including the original ordered list of successful replies. Read from a source that reflects all completed writes. [Caches can serve stale data](https://www.rfc-editor.org/rfc/rfc9111.html#section-4.2.4). Bypassing a browser cache cannot guarantee a caught-up replica.
- Re-evaluate on each edit, new send, scope change or completed operation. Invalidate old observations synchronously before allowing a close. Use an explicit canonicalization contract if a server normalizes fields. This pack compares exact strings, including empty strings.

## Decision order

| Check | Rule | Action |
|---|---|---|
| Scope, ownership or log is invalid | [S4](corpus/S4/SKILL.md) | CHECK FIRST |
| Current generation has no send | [S3](corpus/S3/SKILL.md) | KEEP DRAFT |
| Any send lacks its commit reply | [S2](corpus/S2/SKILL.md) | CHECK FIRST |
| No read yet | [S1](corpus/S1/SKILL.md) | CHECK FIRST |
| Wrong record, source, generation or read timing | [S4](corpus/S4/SKILL.md) | CHECK FIRST |
| Settled read equals current draft | [S5](corpus/S5/SKILL.md) | SAVED |
| Settled read differs | [S5](corpus/S5/SKILL.md) | KEEP DRAFT |
| Approved repair of known older text | [S6](corpus/S6/SKILL.md) | Resave conditionally and apply S5 again |

Both caution states preserve the buffer. Only SAVED permits closing at the checked instant. An absent or unverified required rule returns CHECK FIRST with `missing` and causes the agent CLI to exit nonzero. The integration test fails on any missing evidence. The browser displays the checked-in excerpt snapshot. It does not run a verifier.

## Why the observation matters

Both sends precede the first commit. Of four events, each commit must precede its own reply. Choosing two positions for A's ordered pair fixes B's two positions. That gives six orders. Grouping them by the only visible evidence, reply order, leaves both final values possible in each group. No function of those replies can always answer correctly. The 3 PM outcome can even occur with B replying last. Reading 4 PM before A replies is also inconclusive. A could already have committed before B, or it could still overwrite B.

The deliberately naive badge protects the newest UI from an older callback. It has no control over server execution. Debouncing reduces requests and can leave an unsent edit. Client cancellation can leave the server outcome unknown. A retry can add another writer to the queue. Do not rely on [beforeunload](https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event) for recovery. Preserve the buffer during editing with an appropriate retention and privacy policy.

## Prevent and recover

Serialize full replacements per record and coalesce waiting edits only when intermediate states have no independent meaning. If A is unresolved, pause and reconcile before dispatching B. This can increase latency. In this example, a read immediately before discard provides the final check without polling after every keystroke.

The server supplies a monotonic revision for **repair only**. Neither overlapping save returns it. The host withholds it on early reads. Require approval and compare the observed older value against known sends. Bind the value, record ID and revision to a single snapshot. A newer revision accidentally paired with older text could otherwise overwrite someone else's work.

The [SQLite replay](test/storage.test.mjs) uses one conditional update. Only one affected row counts as a write. Reopen the database and apply S5 again before reporting success.

```sql
UPDATE notes SET value = ?, revision = revision + 1
WHERE record = ? AND revision = ? AND value = ?
```

The test controls execution order and verifies persistence across connection closes. It does not measure concurrent load or power-loss durability. With HTTP, an atomic precondition such as [If-Match with a strong validator](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.1.1) can guard a write. Keep the validator attached to its representation and use a non-reused version if intervening changes back to the same text matter. On conflict, retain both versions and ask for a merge. A real async host must hold the per-record queue and recheck identity and generation across every await. Without those guarantees, decline automated recovery.

## What is verified

The [check](src/check.mjs) uses Knolo's [pack sharing](https://github.com/HiveForensics-AI/knolo-core/blob/2ba248d73c45a96513a20a2340c4e5e7c2eac19d/docs/guides/pack-share-mount.md), [portable receipts](https://github.com/HiveForensics-AI/knolo-core/blob/2ba248d73c45a96513a20a2340c4e5e7c2eac19d/docs/guides/receipt-bundle.md) and [verified answers](https://github.com/HiveForensics-AI/knolo-core/blob/2ba248d73c45a96513a20a2340c4e5e7c2eac19d/docs/guides/verified-answer.md) workflows with the challenge versions. Only the six fixed searches in [pack.mjs](src/pack.mjs) enter the audit. Redaction leaves search terms visible. The host matches each plan, authorized object, full byte range and source text. The same checked card can support opposite verdicts on different observations.

Use a trusted checkout. The pin and evidence files are local trust inputs, without an independent publisher signature. Live searches use a new audit directory. CLI children have restricted file permissions, a minimal environment and Node network guards. These checks do not isolate arbitrary untrusted code. To regenerate the proof in a **new copy without a proof directory**, run `node --import ./src/offline.mjs src/evidence.mjs --record`. It refuses to overwrite an existing proof directory. Run `npm test` in that copy to compare the new archive against a fresh build.
