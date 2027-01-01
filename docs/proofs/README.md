# Proofs, 28 December 2026

Throwaway test scripts, kept as a reference for the real code. They ran in a temporary folder and won't run from here as they are.

Test repositories: `fastapi/full-stack-fastapi-template`, `honojs/hono`, `getsentry/sentry`.

| Question | Result |
|---|---|
| Can `claude -p` run with no tools and a fixed answer format? | Yes, with a subscription. Only the answer form was available. An instruction hidden in the code to create a file did nothing |
| Does `--max-budget-usd` protect the limit? | Not alone. It is checked after a request: a $0.0001 cap spent $0.008 |
| What do login failures look like? | `is_error: true` with a clear message in `result` and status 401, or no status when not logged in. Cost 0 |
| Which key wins? | A bad `ANTHROPIC_API_KEY` failed even with a working subscription login, so the key wins |
| Native or WASM parser? | WASM. Same facts from 20,617 Sentry files in 17.5 s and 0.4 GB; native took 22.6 s and 4.4 GB, and its packages conflict |
| Do imports resolve? | Yes. Of imports inside the repository, 1, 7 and 11 weren't found |
| Can Claude group a large repository? | Yes. 161 Sentry folders into 8 systems and 47 components for $0.042, none missing, repeated or invented |
| Does a layout library draw a good map? | No. elkjs was fine at 12 components and unreadable at 60. Our own columns work at 47 (`map-columns.png`) |

Not tested: a working API key, and a `claude setup-token` token with a clean settings folder.

`parse.mjs` reads files, `lay.mjs` finds connections, `group.mjs` asks Claude to group, `cols.mjs` draws the columns, `claude-call.mjs` tests the call.
