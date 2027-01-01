# Software Mapper: plan

Source of truth for what we build. Progress lives in [tasks.md](tasks.md).

## What it is

An open-source map of a codebase, made for coding agents. The owner connects GitHub, picks a repository and builds a map of its systems, components and files. An agent asks a question and gets the explanation, the dependencies and the matching code in one answer.

**First version:** one developer, one always-on server, dark theme, English, computer screens (1280 px and wider).

**Not in the first version:** several users or roles, languages other than TypeScript/JavaScript and Python, phone layouts, connections between repositories.

## Decisions

| Topic      | Decision                                                                                                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Maps       | One repository per map, monorepos included. Repositories are never connected, in maps or lookups                                                                                                             |
| Facts      | A parser reads the code. Claude only groups and explains, and never invents a connection                                                                                                                     |
| Claude     | `claude -p` with an API key or a subscription token. The app always shows which is in use                                                                                                                    |
| Spending   | Estimate before each build, a limit per build and a limit per month. A stopped build keeps its finished parts. A build limit is at least $0.50, more than one step can cost, so Continue always gets further |
| Updates    | On push to the default branch through a webhook. If GitHub can't reach the server, check every 15 minutes. After the owner stops an update, or it reaches its limit, pushes wait until the owner continues   |
| Your edits | Survive rebuilds. If the code under an edit changes, the edit stays and is flagged                                                                                                                           |
| Lookups    | Search by names, connections and meaning. The model for meaning runs on the server                                                                                                                           |
| License    | MIT                                                                                                                                                                                                          |
| Secrets    | Files that hold secrets are skipped. Secrets found in other files are hidden from Claude and from answers                                                                                                    |

## Design

- All pages: https://claude.ai/artifact/W25zR2YDLHHrEYpTPy6XWd (private to the owner). Boards marked "chosen" win.
- The new design is on the canvas pages whose names start with "New". `docs/design/` holds pictures of the finished pages with sample data.
- Every color comes from one main color, `#3b6ea8`: accent = hue − 137.5 and brightness 95%; light shade = saturation cut by 61.8% and brightness 81%; dark shade = brightness × 0.382; page background = brightness × 0.382 twice.
- Theme: areas are separated by thin lines, corners are 3 px, and the font is Atkinson Hyperlegible Next. Text is 15 px on every screen: a larger screen shows more, not bigger.
- Text on the accent color is always dark, on hover too. Dropdowns use our own arrow, with the same side margin as the text.

| Page             | Chosen design                                                                          |
| ---------------- | -------------------------------------------------------------------------------------- |
| Sign in          | Name, one sentence and one GitHub button beside a map                                  |
| Sidebar          | Repositories with their status in words. Map and Lookups are tabs on the page          |
| Map a repository | A list. Clicking a repository slides open a drawer with cost, limit and folders        |
| Building         | The map fills in as parts finish, with the progress in a panel on the side             |
| Map              | Systems / Components / Files switch, drawn with React Flow, lines with rounded corners |
| Component        | Explanation on the left; on the right a list of files whose code opens on click        |
| Lookups          | A list of questions. Clicking one slides open a drawer with the exact answer           |
| Settings         | Claude, Agents, Spending and GitHub, each in its own tab                               |

## Map rules

- At most 8 systems with 8 components each, in rows of up to four columns.
- All boxes share one grid, so lines run in the gaps and never cross a box.
- Lines appear for the selected component only: the 8 strongest, with the rest listed in the side panel. Small maps, up to about 25 connections, show faint lines all the time as in the design.

## How it works

1. **Copy:** get the code from GitHub with a read-only token that lasts one hour.
2. **Read:** the parser records files, functions, classes, imports and calls. No Claude, no cost.
3. **Group:** Claude sorts files into components and systems, starting from the folder structure.
4. **Explain:** Claude explains each component in its own small call, with one sentence for each important function. Each result is saved at once.
5. **Index:** text and meaning are indexed for search.
6. **Update:** after a push, only components whose files changed are explained again.

## Technology

| Part            | Choice                                                                            | Why                                                                               |
| --------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Server          | Node 24, TypeScript, Hono                                                         | Runs TypeScript directly, no build step                                           |
| Web app         | React, Vite, MUI themed with our colors                                           | Matches the project's coding guidelines                                           |
| Database        | Postgres with pgvector, Drizzle                                                   | Facts, text search and meaning search in one place                                |
| Background work | One jobs table in Postgres                                                        | Enough for one owner. Move to Redis and BullMQ if several workers are needed      |
| Parser          | tree-sitter, WASM version                                                         | Same results as the native version with far less memory, and no install conflicts |
| Map layout      | Our own columns                                                                   | A layout library was unreadable on large repositories. See `docs/proofs/`         |
| Search model    | Transformers.js                                                                   | Runs on the server, so code isn't sent to another company                         |
| Agents          | MCP over HTTP, one address per repository                                         | Works with any agent that supports MCP                                            |
| Install         | Docker Compose: frontend (Caddy), backend and database, each in its own container | One command to run, one address for everything                                    |

## Rules for calling Claude

- Start each call in an empty folder with a clean settings folder and only the variables it needs.
- Turn everything off: `--safe-mode`, `--tools ""`, `--strict-mcp-config`, `--disable-slash-commands`, `--no-session-persistence`. Repository text is untrusted and must never be able to trigger an action.
- Get answers through `--json-schema`. Use a result only if `structured_output` is present and `is_error` is false.
- Set `CLAUDE_CODE_DISABLE_FILE_MENTIONS=1`. Without it, a line such as `@/some/file` in a repository puts that server file in the request, even with every tool off (tested). Needs Claude Code 2.1.299 or newer; refuse to build with an older one. The text after `@` still reaches Claude as a system message, so put a space after every `@`, and break up words Claude Code reacts to, such as `ultrathink`. A test compares the real program's request with what we sent.
- Check our own limit before every call, using the highest price that call could reach. `--max-budget-usd` is only a backstop: it is checked after a request, so one call can pass it.
- With a subscription, read `rate_limit_event` from `--output-format stream-json`. It shows how much of the owner's weekly Claude use is gone.
- With a subscription: set `CLAUDE_CODE_OAUTH_TOKEN`, leave `ANTHROPIC_API_KEY` out completely (it would win), and don't use `--bare` (it ignores the token).
- Keep instructions short, send data as TOON, leave out empty sections, stay under 15,000 input tokens.
- Connections come only from the parser. Claude is never asked for them: in the proof it named one that the code didn't show.
- Explanations must not mention instructions found inside the code.
- Check every grouping: each folder exactly once, none invented.

## Security

- First start prints a one-time setup code in the server log. Whoever enters it becomes the owner; every other GitHub account is refused.
- The GitHub App asks only for read access to code (`Contents`), which also covers push events.
- Check each webhook's `X-Hub-Signature-256` against the raw body with a constant-time comparison.
- Encrypt stored keys and tokens. Store agent tokens only as hashes, so a new one is shown once.
- An agent token opens one repository only.
- The GitHub App is public, because GitHub refuses private ones on organizations. Only repositories of the owner and of organizations the owner could open at the last sign-in are listed; other installations are ignored.

## Risks

| Risk                                                                  | What we do                                                                |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Anthropic may not allow subscription login in an app like this        | Ask before release. The API key option doesn't depend on it               |
| Cost estimates are off                                                | Compare with real cost after each build and adjust. The limits still hold |
| A first build uses up the owner's weekly Claude limit                 | Show the use before and during a build, and pause when it runs low        |
| The parser misreads a few files (1.7% of Sentry)                      | It recovers and keeps going. Show the count, and don't fail the build     |
| Calls can't always be traced, mostly in Python and dynamic JavaScript | Record how sure each connection is, and don't draw guesses as facts       |

## Open questions

- **Agent token on Settings:** the design always shows the command with its token. Because tokens are stored as hashes, the full command can be copied only right after a token is created.
