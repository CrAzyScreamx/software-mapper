# Build guide

For everyone writing code here. Read `plan.md` first (decisions, Claude rules, map rules, security), then your part below. The types in `shared/src/api.ts` are the contract between server and web.

## Rules

- Work only in the folders you own. Need a change elsewhere? Say so in your final report, don't make it.
- Only the orchestrator installs packages, commits, and edits `package.json`, `shared/`, `plan.md` and `tasks.md`. Never push anywhere.
- Look up current library docs with Context7. Several packages are newer than your training data (Hono 5, zod 4, MUI 9, Vitest 5, MCP server 2).
- Load the matching guidelines skill before writing: `coding-guidelines:hono-guidelines` for `backend`, `coding-guidelines:react-guidelines` for `frontend`.
- Files under 500 lines, tests next to the code, no speculative abstractions.
- Never put real secrets in code, tests, logs or reports. Never read other projects on this computer.
- Don't call Claude (`claude -p`) unless your task says so, and stay within the amount it gives you.
- Before you finish: lint, types and tests of your folder pass. Report what works, what doesn't and what you didn't test, plainly.

## Who owns what

| Owner | Folders |
|---|---|
| core | `backend/src/{index,app,worker,env}.ts`, `backend/src/{db,jobs,auth,github,repositories,settings}/`, `backend/drizzle*`, `.github/`, `eslint.config.js`, `.prettierrc`, `.env.example` |
| maps | `backend/src/{facts,claude,maps,lookups}/` |
| web | `frontend/` |

Tables: core writes all of `backend/src/db/schema.ts` first, for every part, and generates every migration.

## Server parts and how they meet

- `github/copy.ts` exports `copyRepository(...)`: a shallow clone in a temporary folder, removed afterwards.
- `maps/build.ts` exports `runBuild({ db, repositoryId, dir, commit, signal })` and `runUpdate(...)` with the same input. They save progress as they go, and can be continued after a stop or restart without paying twice. They never touch GitHub.
- `jobs/` runs jobs of kind `build` and `update`: copy, then `runBuild` or `runUpdate`. One job at a time for each repository.
- `lookups/routes.ts` exports the MCP route; core mounts it at `/mcp/:repository`. `maps/routes.ts` and `lookups/routes.ts` export the owner's routes, which core mounts behind sign-in.
- `settings/` exports `getClaudeAccess(db)`, returning the decrypted active credential, and `maps` passes it to the Claude runner. It also exports the monthly limit and `addSpending`.

## API

All under `/api`, JSON, signed-in owner only unless marked open. Errors are `ApiError` with a clear sentence and the right status code.

| Method and path | Body | Returns |
|---|---|---|
| GET `/session` (open) | | `Session` |
| POST `/setup` (open) | `{ code }` | `{ postUrl, manifest, state }` for GitHub's manifest form |
| GET `/github/created` (open) | `code`, `state` in the address | Saves the app, then goes to its install page |
| GET `/auth/login`, `/auth/callback` (open) | | GitHub sign-in, then `/` |
| POST `/auth/signout` | | 204 |
| GET `/repositories` | | `Repository[]` |
| GET `/repositories/available` | | `AvailableRepository[]`, sizes guessed from GitHub's language totals |
| GET `/repositories/available/:githubId/estimate` | | `EstimateAnswer`, from a real copy, kept for a while per commit |
| POST `/repositories` | `StartBuild` | 201 `Repository` |
| DELETE `/repositories/:id` | | 204 |
| POST `/repositories/:id/token` | | `AgentCommand`; the only time the token is readable |
| GET `/repositories/:id/build` | | `Build`, read every 2 seconds while building |
| POST `/repositories/:id/build/stop`, `/build/continue` | | `Build` |
| GET `/repositories/:id/map` | | `CodeMap` |
| GET `/repositories/:id/search?q=` | | `SearchHit`; not saved as a lookup |
| GET `/repositories/:id/components/:componentId` | | `ComponentDetail` |
| GET `/repositories/:id/components/:componentId/files?q=&after=` | | `FilePage`, `q` filters by path |
| PUT `/repositories/:id/components/:componentId/explanation` | `SaveExplanation` | `Explanation` |
| POST `/repositories/:id/components/:componentId/explanation/keep` or `/use-claude` | `KeepExplanation` for keep | `Explanation` |
| GET `/repositories/:id/lookups` | | `Lookup[]`, newest first, at most 200 |
| GET `/settings` | | `Settings` |
| PUT `/settings/claude` | `{ access, value }` | `Settings`; saves and makes it active |
| PUT `/settings/claude/active` | `{ access }` | `Settings` |
| PUT `/settings/limit` | `{ limit }` | `Settings` |
| POST `/github/webhook` (open, signed) | | 204 |

The session cookie is `HttpOnly`, `SameSite=Lax`, and `Secure` on https. Requests that change something must come from our own `Origin`.

## Environment

`DATABASE_URL`, `PUBLIC_URL` (the address GitHub and agents use), `ENCRYPTION_KEY` (32 bytes, base64), `PORT` (8787), `DATA_DIR` (search model and temporary copies).

For tests: `TEST_DATABASE_URL=postgres://mapper:mapper@127.0.0.1:5455/mapper_test`. The orchestrator runs that database. Each test file uses its own Postgres schema, so parallel runs don't clash.

## Measuring lookups

`pnpm eval data/eval/wa-manager tune` in `backend` scores real questions on a copy of a real map. `DATABASE_URL` points at that copy, `mapper_eval` in the development database; never at the live one, because every question is saved. The questions quote a private repository, so they stay in the ignored `data` folder; `BRIEF.md` there tells how to write more. Look at misses and tune on `tune` only, then run `check` once.

`data/eval/wa-manager-final` holds 100 more that were used once, for the last check. Write new ones before claiming a gain again: these have been seen.

Deploy with `bash backend/data/eval/deploy.sh`, or from a shell without the evaluation's variables: Compose prefers those over `.env`, and with another `ENCRYPTION_KEY` the server doesn't start.

Tried without gain: pieces of 30 lines instead of 60; other weights for words and connections; adding the score of a file's or component's explanation to its code; spreading an answer over more files; choosing the component by all its finds together; a warning below some score (features that don't exist score like real ones). Reading the best finds again with a second model gained little for 2 seconds (MiniLM) to 11 seconds (gte-reranker-modernbert-base) per question.
