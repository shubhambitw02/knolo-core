# Can I close this tab?

An agent sees a green **Saved** badge. The user moved a meeting from 3 PM to 4 PM. Both writes committed. Can the agent close the tab without losing the edit?

**Open [index.html](index.html) locally** after downloading the folder. Choose **Check both histories**, reveal the server order, then resave the retained draft. Try an early read to see a matching value that still cannot settle the question. No server or install needed for the visual replay.

| Same visible replies | Before reading | Fresh primary read | Agent action |
|---|---|---|---|
| A OK, B OK | CHECK FIRST | Meet at 4 PM | SAVED |
| A OK, B OK | CHECK FIRST | Meet at 3 PM | KEEP DRAFT |

The two reads use **the same S5 receipt**. One extra observation, whether the authoritative value equals the current draft after all writes settle, separates the histories. The hidden commit order never enters the decision.

## Reproduce

From this folder with Node.js 22.13+ (including built-in `node:sqlite`) and npm, install once and run the offline check.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

Expect `PASS · 6 schedules · 7 exercise traces · 6 archived + 6 live bundles`. Node 22 may print a SQLite experimental warning. The [storage test](test/storage.test.mjs) repeats all six orders against a temporary SQLite file, closing the connection after every statement. It reopens the database to check the saved value before and after recovery. No live service, browser or model is needed. Knolo runs in fresh temporary homes.

- Run `node demo/naive.mjs` to see the **intentional failure**. Ignoring older replies keeps the badge green even when a reload returns 3 PM.
- Run `node src/agent.mjs exercise/traces.json` to evaluate observations with the archived pack. See the [host contract](HOST.md) and [blind exercise](exercise/README.md).
- Run `npm run unit` for the simulator, policy and recovery checks alone.

## Verify the pack

```text
sha256     92ac1ae09eb48b8a4b1159ca8af50435f884b800b99b8deaa48007bbe55904ef
stateRoot  sha256-c08e3a31e3586eed0b4787de296f7995ba508a59fd89d885d442af1d51239c71
```

[Six original rules](corpus/) · [V5 image](proof/skills.v5) · [Pin](proof/pin.json) · [Policy](proof/policy.json) · [Redacted S5 bundle](proof/S5.json) · [All verify and cite outputs](proof/outputs.json)

```sh
node node_modules/@knolo/cli/bin/knolo.mjs receipt verify proof/S5.json --pack proof/skills.v5
node node_modules/@knolo/cli/bin/knolo.mjs receipt cite proof/S5.json --pack proof/skills.v5
```

The lockfile pins Box 0.1.2, MCP 0.2.4, CLI 6.2.11, Core 6.2.4 and Tools 0.2.2. The replay checks both pins and every image byte, mounts as `box:reader`, searches over stdio, gets each complete rule and exports caller-redacted receipts. It verifies and cites both sets against the rebuild. Fresh receipt IDs and times can differ. A wrong image, an unrelated valid rule or a clipped span must fail.

**Limits.** One writer, full replacements, commit acknowledgements and authoritative reads. Three of six possible event orders end at 3 PM. This count gives no production failure rate. Knolo verifies retrieval integrity. An independent simulator tests decisions. No live model or production storage was evaluated.

[Knolo challenge #294](https://github.com/HiveForensics-AI/knolo-core/issues/294) · Lane 3 · [Apache-2.0](LICENSE). OpenAI Codex produced and tested the original synthetic pack, replay and documentation for the human entrant.
