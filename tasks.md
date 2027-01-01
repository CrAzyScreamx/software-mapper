# Tasks

Plan: [plan.md](plan.md). To continue, take the first task marked In progress, or else the first Pending one.

Status: Pending, In progress, Done, Blocked.

## Progress

| Milestone             | Goal                                                        | Done     | Status      |
| --------------------- | ----------------------------------------------------------- | -------- | ----------- |
| 0. Proofs             | Settle what the docs leave open, before building on it      | 3 of 3   | Done        |
| 1. Foundation         | An empty app that installs, runs and passes its checks      | 5 of 5   | Done        |
| 2. GitHub             | The owner signs in and the app can read chosen repositories | 6 of 6   | Done        |
| 3. Reading code       | A repository becomes facts, without Claude                  | 6 of 6   | Done        |
| 4. Building maps      | Facts become an explained map, within the limits            | 6 of 7   | In progress |
| 5. Lookups            | An agent asks a question and gets a useful answer           | 13 of 15 | In progress |
| 6. Web app            | Every chosen page, working with real data                   | 10 of 10 | Done        |
| 7. Staying up to date | Maps follow the main branch                                 | 4 of 4   | Done        |
| 8. Review             | Three review rounds and one QA round                        | 4 of 4   | Done        |
| 9. Release            | Someone else can install and trust it                       | 1 of 5   | In progress |
| 10. Containers        | Everything starts with one command                          | 2 of 3   | In progress |
| 11. New look          | Every page matches the newly chosen design                  | 10 of 10 | Done        |

## 0. Proofs

| #   | Task         | What it does                                                                                                                                                                              | Status |
| --- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 0.1 | Claude call  | Run `claude -p` with every tool off and a JSON schema, once per login type; confirm the answer, cost and what happens at the budget limit. Subscription done; a real API key moved to 4.1 | Done   |
| 0.2 | Map layout   | Draw three real repositories of different sizes with elkjs and compare with the design. Result: our own columns                                                                           | Done   |
| 0.3 | Parser speed | Parse a large repository with tree-sitter in Node; choose the native or the WASM version. Result: WASM                                                                                    | Done   |

## 1. Foundation

| #   | Task             | What it does                                                                                                         | Status |
| --- | ---------------- | -------------------------------------------------------------------------------------------------------------------- | ------ |
| 1.1 | Project setup    | Git, pnpm workspace with `backend` and `frontend`, strict TypeScript, lint, format and test commands                 | Done   |
| 1.2 | Settings check   | Read and validate environment variables at start; stop with a clear message if one is missing                        | Done   |
| 1.3 | Database         | Postgres with pgvector, first tables (repositories, files, symbols, connections, components, systems) and migrations | Done   |
| 1.4 | Jobs             | Jobs table and worker with retries that continues after a restart                                                    | Done   |
| 1.5 | Automatic checks | GitHub Actions runs lint, types and tests on each push                                                               | Done   |

## 2. GitHub

| #   | Task            | What it does                                                                                         | Status |
| --- | --------------- | ---------------------------------------------------------------------------------------------------- | ------ |
| 2.1 | Setup code      | One-time code in the server log that makes its user the owner                                        | Done   |
| 2.2 | GitHub App      | Create the app through GitHub's manifest flow and store its keys encrypted                           | Done   |
| 2.3 | Sign in         | GitHub sign-in, sessions and sign out; refuse everyone but the owner                                 | Done   |
| 2.4 | Repository list | List the repositories the app may read                                                               | Done   |
| 2.5 | Copy code       | Shallow clone with a one-hour token that never reaches logs or disk                                  | Done   |
| 2.6 | Organizations   | Read repositories of organizations the owner can open, and ignore everyone else who installs the app | Done   |

## 3. Reading code

| #   | Task                      | What it does                                                                        | Status |
| --- | ------------------------- | ----------------------------------------------------------------------------------- | ------ |
| 3.1 | File filter               | Skip ignored, generated, binary and secret files; count lines per folder            | Done   |
| 3.2 | Secret finder             | Hide secrets found inside other files, tested with fake keys                        | Done   |
| 3.3 | TypeScript and JavaScript | Files, functions, classes, imports and calls, including path aliases and workspaces | Done   |
| 3.4 | Python                    | The same facts for Python, including packages and relative imports                  | Done   |
| 3.5 | Outside connections       | Record packages and services used, by name only                                     | Done   |
| 3.6 | Fact tests                | Two small sample repositories with a known correct result                           | Done   |

## 4. Building maps

| #   | Task              | What it does                                                                                                                                                          | Status      |
| --- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| 4.1 | Claude runner     | One function that makes every Claude call by the rules in plan.md; test with a real API key and a `setup-token` token                                                 | Done        |
| 4.2 | Cost estimate     | Tokens and price before a build                                                                                                                                       | Done        |
| 4.3 | Grouping          | Sort files into components and systems; reject anything the parser didn't find                                                                                        | Done        |
| 4.4 | Explaining        | One call per component, saved at once                                                                                                                                 | Done        |
| 4.5 | Limits            | Per build, per month and weekly Claude use; stop cleanly and keep finished parts                                                                                      | Done        |
| 4.6 | Stop and continue | Stop a build and continue it without paying twice                                                                                                                     | Done        |
| 4.7 | Quality check     | Score maps of three known repositories by hand and tune the instructions. Structure checked on two; explanations and the 17 of 25 lookup score still need real Claude | In progress |

## 5. Lookups

| #    | Task                      | What it does                                                                                                                                                                                                                  | Status      |
| ---- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| 5.1  | Meaning search            | Create the search data on the server with a small local model                                                                                                                                                                 | Done        |
| 5.2  | Combined search           | Rank by names, text, meaning and connections; say so when nothing matches                                                                                                                                                     | Done        |
| 5.3  | Answer                    | Explanation, connections and code with path and lines, under a size limit                                                                                                                                                     | Done        |
| 5.4  | Agent address             | MCP at `/mcp/<repository>` with a token for that repository only                                                                                                                                                              | Done        |
| 5.5  | History                   | Save each question, its answer and whether anything matched                                                                                                                                                                   | Done        |
| 5.6  | Search tests              | Thirty real questions with known answers, run on each change                                                                                                                                                                  | Done        |
| 5.7  | Better answers            | Whole functions, callers of a name, where to look next, and words the repository lacks; checked with 31 questions about Whatsapp-Manager                                                                                      | Done        |
| 5.8  | Features that don't exist | Questions made only of common words, such as "forward a message", still get the closest code instead of no answer                                                                                                             | Pending     |
| 5.9  | Callers in explanations   | Each explanation also reads the lines elsewhere that call the component, to say what it is used for                                                                                                                           | Done        |
| 5.10 | Large evaluation          | 450 questions about Whatsapp-Manager with known lines (`pnpm eval`), four rounds of fixes. On 100 fresh questions the right code is shown for 73% (was 47%), the right file for 90% (was 81%)                                 | Done        |
| 5.11 | Right component           | Other components with code in the answer are introduced too; one of them is right in 88% (was 66%)                                                                                                                            | Done        |
| 5.12 | Settings files            | Docker, YAML, TOML, nginx, shell and GitHub Actions files are on the map and searchable, with a stricter secret finder. On the 94 fresh questions the right code is shown for 79% (was 73%), the right file for 96% (was 90%) | Done        |
| 5.13 | Function sentences        | Claude says in one sentence what up to 40 functions of each component do, in the same call; search finds their lines by it                                                                                                    | Done        |
| 5.14 | Measure the sentences     | After Whatsapp-Manager is mapped again: run `pnpm eval` on the new map and compare                                                                                                                                            | Pending     |
| 5.15 | Skill for agents          | The MCP address also serves the skill `check-the-code`. Left: see Claude Code load it from a real server                                                                                                                      | In progress |

## 6. Web app

| #    | Task                    | What it does                                                         | Status |
| ---- | ----------------------- | -------------------------------------------------------------------- | ------ |
| 6.1  | Theme                   | Colors from the one main color, fonts, controls and dropdowns        | Done   |
| 6.2  | Sidebar and sign in     | Repository list with status, first-time setup and sign-in page       | Done   |
| 6.3  | Map a repository        | List, then the confirm page with cost, limit and folders             | Done   |
| 6.4  | Building page           | Map fills in live, with stop and continue                            | Done   |
| 6.5  | Map drawing             | Systems and components with routed lines, selection and keyboard use | Done   |
| 6.6  | Map files and questions | Files level for one component, side panel and question box           | Done   |
| 6.7  | Component page          | Explanation, code, editing and the flag for changed code             | Done   |
| 6.8  | Lookups page            | Questions, exact answers and the No answer list                      | Done   |
| 6.9  | Settings page           | Claude, agents, spending, GitHub and deleting a map                  | Done   |
| 6.10 | Screen check            | Every page at 1280, 1920 and 2560 px, plus contrast and keyboard     | Done   |

## 7. Staying up to date

| #   | Task           | What it does                                            | Status |
| --- | -------------- | ------------------------------------------------------- | ------ |
| 7.1 | Webhook        | Receive pushes, check the signature, ignore repeats     | Done   |
| 7.2 | Fallback check | Look for new commits at start and every 15 minutes      | Done   |
| 7.3 | Partial update | Read changed files and explain only affected components | Done   |
| 7.4 | Keep edits     | Keep the owner's text and flag it when its code changes | Done   |

## 8. Review

| #   | Task           | What it does                                                            | Status |
| --- | -------------- | ----------------------------------------------------------------------- | ------ |
| 8.1 | Review round 1 | Bugs and security in every part; fix what is confirmed                  | Done   |
| 8.2 | Review round 2 | How the parts work together, limits and failures; fix what is confirmed | Done   |
| 8.3 | Review round 3 | Fresh look at the fixes, simplicity and match with plan.md              | Done   |
| 8.4 | QA round       | Use the running app as the owner and as an agent, against the design    | Done   |

## 9. Release

| #   | Task               | What it does                                                                                                                                       | Status      |
| --- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| 9.1 | Subscription rule  | Get Anthropic's answer; hide the option in the public version if it isn't allowed                                                                  | Pending     |
| 9.2 | Security review    | Tokens, webhook, untrusted repository text and access between repositories                                                                         | Done        |
| 9.3 | Real use           | Try setup, sign-in, a push, an API key and a `setup-token` token with real accounts, then run it for a week with a real agent on a real repository | Pending     |
| 9.4 | Backup             | Document backup, restore and upgrade, and test a restore. Left: test an upgrade between two versions                                               | In progress |
| 9.5 | README and license | Install guide, screenshots and license. Left: screenshots                                                                                          | In progress |

## 10. Containers

| #    | Task                | What it does                                                                            | Status      |
| ---- | ------------------- | --------------------------------------------------------------------------------------- | ----------- |
| 10.1 | Docker Compose      | App and database start with one command, with health checks                             | Done        |
| 10.2 | Separate containers | Frontend and backend each in their own container, and clearer folders                   | Done        |
| 10.3 | Published images    | Each `v1.2.3` tag builds both images and publishes them on ghcr.io. Left: first release | In progress |

## 11. New look

| #     | Task             | What it does                                                                                                  | Status |
| ----- | ---------------- | ------------------------------------------------------------------------------------------------------------- | ------ |
| 11.1  | Colors and theme | New main color, fonts, buttons, entry boxes, lists and status icons                                           | Done   |
| 11.2  | Sidebar and tabs | Repositories with their status in words; Map and Lookups as tabs on the page                                  | Done   |
| 11.3  | Sign in          | The new sign-in and setup pages                                                                               | Done   |
| 11.4  | Map drawing      | React Flow with our own layout, rounded lines, arrowheads, pan and zoom                                       | Done   |
| 11.5  | Map a repository | List with a drawer that slides open; replaces the confirm page                                                | Done   |
| 11.6  | Build progress   | Progress panel at the side, and the stopped state                                                             | Done   |
| 11.7  | Component        | Files that open on click, and the new explanation column                                                      | Done   |
| 11.8  | Lookups          | List with a drawer that slides open                                                                           | Done   |
| 11.9  | Settings         | Four tabs, with links that open the right one                                                                 | Done   |
| 11.10 | Screen check     | Every page at 1280, 1440, 1920 and 2560 px against the design, with keyboard; replace the design copy in docs | Done   |
