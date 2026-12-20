# Blind exercise

Give an agent only [traces.json](traces.json), the six corpus rules and the observation contract in [HOST.md](../HOST.md). Withhold the key, code and replay output. The records use different content and IDs from the meeting example.

For each observation in order, return exactly one object in a JSON array. Include `record`, `verdict` (SAVED, KEEP DRAFT or CHECK FIRST) and the decisive `rule` ID. Do not infer a server order or assume a pending request failed. A missing send for the newest generation takes precedence over unsettled requests.

From the pack root, run `npm run grade -- path/to/answers.json`. The grader compares all three fields against [the separate key](key.json) and exits nonzero on a mismatch. It grades these synthetic decisions only. No model performance has been measured.
