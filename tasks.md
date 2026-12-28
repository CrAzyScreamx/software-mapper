# Tasks

Plan: [plan.md](plan.md). To continue, take the first task marked In progress, or else the first Pending one.

Status: Pending, In progress, Done, Blocked.

## Progress

| Milestone | Goal | Done | Status |
|---|---|---|---|
| 0. Proofs | Settle what the docs leave open, before building on it | 3 of 3 | Done |
| 1. Foundation | An empty app that installs, runs and passes its checks | 0 of 5 | In progress |
| 2. GitHub | The owner signs in and the app can read chosen repositories | 0 of 5 | Pending |
| 3. Reading code | A repository becomes facts, without Claude | 0 of 6 | Pending |
| 4. Building maps | Facts become an explained map, within the limits | 0 of 7 | Pending |
| 5. Lookups | An agent asks a question and gets a useful answer | 0 of 6 | Pending |
| 6. Web app | Every chosen page, working with real data | 0 of 10 | Pending |
| 7. Staying up to date | Maps follow the main branch | 0 of 4 | Pending |
| 8. Review | Three review rounds and one QA round | 0 of 4 | Pending |
| 9. Release | Someone else can install and trust it | 0 of 5 | Pending |
| 10. Containers | The app and database start with one command | 0 of 1 | Pending |

## 0. Proofs

| # | Task | What it does | Status |
|---|---|---|---|
| 0.1 | Claude call | Run `claude -p` with every tool off and a JSON schema, once per login type; confirm the answer, cost and what happens at the budget limit. Subscription done; a real API key moved to 4.1 | Done |
| 0.2 | Map layout | Draw three real repositories of different sizes with elkjs and compare with the design. Result: our own columns | Done |
| 0.3 | Parser speed | Parse a large repository with tree-sitter in Node; choose the native or the WASM version. Result: WASM | Done |

## 1. Foundation

| # | Task | What it does | Status |
|---|---|---|---|
| 1.1 | Project setup | Git, pnpm workspace with `server` and `web`, strict TypeScript, lint, format and test commands | In progress |
| 1.2 | Settings check | Read and validate environment variables at start; stop with a clear message if one is missing | Pending |
| 1.3 | Database | Postgres with pgvector, first tables (repositories, files, symbols, connections, components, systems) and migrations | Pending |
| 1.4 | Jobs | Jobs table and worker with retries that continues after a restart | Pending |
| 1.5 | Automatic checks | GitHub Actions runs lint, types and tests on each push | Pending |

## 2. GitHub

| # | Task | What it does | Status |
|---|---|---|---|
| 2.1 | Setup code | One-time code in the server log that makes its user the owner | Pending |
| 2.2 | GitHub App | Create the app through GitHub's manifest flow and store its keys encrypted | Pending |
| 2.3 | Sign in | GitHub sign-in, sessions and sign out; refuse everyone but the owner | Pending |
| 2.4 | Repository list | List the repositories the app may read | Pending |
| 2.5 | Copy code | Shallow clone with a one-hour token that never reaches logs or disk | Pending |

## 3. Reading code

| # | Task | What it does | Status |
|---|---|---|---|
| 3.1 | File filter | Skip ignored, generated, binary and secret files; count lines per folder | Pending |
| 3.2 | Secret finder | Hide secrets found inside other files, tested with fake keys | Pending |
| 3.3 | TypeScript and JavaScript | Files, functions, classes, imports and calls, including path aliases and workspaces | Pending |
| 3.4 | Python | The same facts for Python, including packages and relative imports | Pending |
| 3.5 | Outside connections | Record packages and services used, by name only | Pending |
| 3.6 | Fact tests | Two small sample repositories with a known correct result | Pending |

## 4. Building maps

| # | Task | What it does | Status |
|---|---|---|---|
| 4.1 | Claude runner | One function that makes every Claude call by the rules in plan.md; test with a real API key and a `setup-token` token | Pending |
| 4.2 | Cost estimate | Tokens and price before a build | Pending |
| 4.3 | Grouping | Sort files into components and systems; reject anything the parser didn't find | Pending |
| 4.4 | Explaining | One call per component, saved at once | Pending |
| 4.5 | Limits | Per build, per month and weekly Claude use; stop cleanly and keep finished parts | Pending |
| 4.6 | Stop and continue | Stop a build and continue it without paying twice | Pending |
| 4.7 | Quality check | Score maps of three known repositories by hand and tune the instructions | Pending |

## 5. Lookups

| # | Task | What it does | Status |
|---|---|---|---|
| 5.1 | Meaning search | Create the search data on the server with a small local model | Pending |
| 5.2 | Combined search | Rank by names, text, meaning and connections; say so when nothing matches | Pending |
| 5.3 | Answer | Explanation, connections and code with path and lines, under a size limit | Pending |
| 5.4 | Agent address | MCP at `/mcp/<repository>` with a token for that repository only | Pending |
| 5.5 | History | Save each question, its answer and whether anything matched | Pending |
| 5.6 | Search tests | Thirty real questions with known answers, run on each change | Pending |

## 6. Web app

| # | Task | What it does | Status |
|---|---|---|---|
| 6.1 | Theme | Colors from the one main color, fonts, controls and dropdowns | Pending |
| 6.2 | Sidebar and sign in | Repository list with status, first-time setup and sign-in page | Pending |
| 6.3 | Map a repository | List, then the confirm page with cost, limit and folders | Pending |
| 6.4 | Building page | Map fills in live, with stop and continue | Pending |
| 6.5 | Map drawing | Systems and components with routed lines, selection and keyboard use | Pending |
| 6.6 | Map files and questions | Files level for one component, side panel and question box | Pending |
| 6.7 | Component page | Explanation, code, editing and the flag for changed code | Pending |
| 6.8 | Lookups page | Questions, exact answers and the No answer list | Pending |
| 6.9 | Settings page | Claude, agents, spending, GitHub and deleting a map | Pending |
| 6.10 | Screen check | Every page at 1280, 1920 and 2560 px, plus contrast and keyboard | Pending |

## 7. Staying up to date

| # | Task | What it does | Status |
|---|---|---|---|
| 7.1 | Webhook | Receive pushes, check the signature, ignore repeats | Pending |
| 7.2 | Fallback check | Look for new commits at start and every 15 minutes | Pending |
| 7.3 | Partial update | Read changed files and explain only affected components | Pending |
| 7.4 | Keep edits | Keep the owner's text and flag it when its code changes | Pending |

## 8. Review

| # | Task | What it does | Status |
|---|---|---|---|
| 8.1 | Review round 1 | Bugs and security in every part; fix what is confirmed | Pending |
| 8.2 | Review round 2 | How the parts work together, limits and failures; fix what is confirmed | Pending |
| 8.3 | Review round 3 | Fresh look at the fixes, simplicity and match with plan.md | Pending |
| 8.4 | QA round | Use the running app as the owner and as an agent, against the design | Pending |

## 9. Release

| # | Task | What it does | Status |
|---|---|---|---|
| 9.1 | Subscription rule | Get Anthropic's answer; hide the option in the public version if it isn't allowed | Pending |
| 9.2 | Security review | Tokens, webhook, untrusted repository text and access between repositories | Pending |
| 9.3 | Real use | Run it for a week with a real agent on a real repository | Pending |
| 9.4 | Backup | Document backup, restore and upgrade, and test a restore | Pending |
| 9.5 | README and license | Install guide, screenshots and license | Pending |

## 10. Containers

| # | Task | What it does | Status |
|---|---|---|---|
| 10.1 | Docker Compose | App and database start with one command, with health checks | Pending |
