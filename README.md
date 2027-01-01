# Software Mapper

An open-source map of your codebase, built for coding agents. Connect GitHub, pick a repository, and Software Mapper records its systems, components and dependencies. When an agent looks something up, it gets the explanation and the matching source code together.

> **Status:** the first version is built and can be installed. It has only been tested with stand-ins for GitHub and Claude, see [Never tested](#never-tested). The plan is in [plan.md](plan.md).

## What it does

- Reads TypeScript, JavaScript and Python. A parser finds the files, functions, imports and calls; this costs nothing.
- Reads settings too: Docker, YAML, TOML, nginx, shell and GitHub Actions files. They have no functions, and are found by what they say.
- Claude sorts the files into systems and components, and explains each one and its most important functions.
- You see the map in your browser, and can change its names and explanations.
- Your agents ask questions through MCP, one address and token for each repository.

It is made for one person: whoever sets it up is the only one who can sign in.

## Where it runs

The first version is for one developer and is meant to run on **a server that is always on**.

## How maps stay up to date

Maps update when code is pushed to the default branch, usually `main`. GitHub announces each push by sending a message (a webhook) to your Software Mapper address, so **GitHub must be able to reach that address from the internet**.

| Where you run it                               | How updates arrive                                                                                                   |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| A server GitHub can reach (recommended)        | GitHub notifies Software Mapper on each push                                                                         |
| A laptop, or a server behind a firewall or VPN | GitHub can't reach it, so Software Mapper asks GitHub for new commits when it starts and every 15 minutes after that |

Without one of these, a map goes out of date without any warning and agents receive old code. If you run Software Mapper on your own computer, use the second method. Updates also pause while the computer is asleep or offline.

## Install with Docker

You need Docker with Compose, git, and an address with https that points to your server, such as `https://mapper.example.com`.

**1. Get the code**, open its folder, and make the settings file:

```
cp .env.example .env
```

**2. Make the two secrets.** This works in PowerShell and on Linux:

```
docker run --rm node:24-trixie-slim node -e "const r = require('node:crypto').randomBytes; console.log('ENCRYPTION_KEY=' + r(32).toString('base64') + '\nPOSTGRES_PASSWORD=' + r(24).toString('hex'))"
```

Open `.env` and replace the lines `ENCRYPTION_KEY=` and `POSTGRES_PASSWORD=` with the two it prints. Set `PUBLIC_URL` to your address.

**3. Start:**

```
docker compose up -d
```

The first start builds the images, which takes a few minutes. Afterwards it starts by itself with Docker.

**4. Add https.** Software Mapper listens only on the server itself, on port 8787. A reverse proxy opens it to the internet. With [Caddy](https://caddyserver.com), this is the whole `Caddyfile`, and it gets the certificate by itself:

```
mapper.example.com {
	reverse_proxy 127.0.0.1:8787
}
```

Only to try it out on your own computer, skip this step and set `PUBLIC_URL=http://localhost:8787`.

## First setup

1. Show the setup code: `docker compose logs backend`
2. Open your address and enter the code. It works once, and makes you the owner.
3. Click **Create on GitHub**. This makes a GitHub App of your own that can only read code. Then choose which repositories it may see.
4. Sign in with GitHub.

   To use repositories of an organization too, open **Settings**, GitHub, and add the organization. See [Organizations](#organizations).

5. On **Settings**, connect Claude with an API key, or with a subscription token from `claude setup-token`. Anthropic may not allow a subscription in an app like this; an API key doesn't have that question.
6. Map a repository. You see the estimated cost and set a limit before anything is spent.

## Organizations

You can map repositories of every organization that has your GitHub App and that you can open. **Settings**, GitHub, has the button **Add an organization**, which opens GitHub's list of your accounts. Organizations GitHub names to the app are also listed there; it can leave out those that don't have the app yet. If you don't own one, an owner may have to approve; then choose **Check again**.

GitHub only allows this for a public app, so the app is created as one. Others could install it on their own accounts, but Software Mapper leaves those out. The app was made by an older version? Then Settings shows a button to make it public first.

Your organizations are read each time you sign in. Leave one, and its repositories are no longer offered after the next sign-in. Maps you already made stay, and keep updating while the app is installed there, until you delete them.

## Connect an agent

On **Settings**, under Agents, choose the repository and create the command. Run it in the project where Claude Code works. The token is shown only once; you can replace it at any time.

The same address also gives the agent a skill, `check-the-code`: when to look something up, and how to check the answer. Claude Code 2.1.353 or newer finds it by itself, and may ask you before it first uses it. Skills are in `backend/src/lookups/skills`, one folder each.

Other agents that support MCP over HTTP can use the address and the `Authorization` header from that command.

## Costs, and what is sent to Claude

- Claude is paid through your own key or subscription. Software Mapper costs nothing.
- Every build has a limit, at least $0.50. All builds together have a monthly limit, $20 until you change it. Both are checked before each call to Claude.
- Sent to Claude: paths and names, and parts of the code of each component. After a push, only components that changed are sent again.
- Files that hold secrets are skipped, and secrets found in other files are hidden first. This can miss one, so don't rely on it alone.
- Search runs on your server. The first build downloads a 55 MB search model from huggingface.co.
- Answers to your agent contain source code, and go wherever that agent sends them.

## Update

Make a backup first. Then, in the folder with the code:

```
git pull
docker compose up -d --build --remove-orphans
```

A build that is under way stops, and goes on after the restart. What is already paid for is kept.

## Backup

You need two things: the database and your `.env`.

> **Keep `ENCRYPTION_KEY` in a safe place, apart from the backup.** Your Claude key and the keys of the GitHub App are stored encrypted with it. If you lose it, nobody can bring them back: you have to start again with an empty database and build your maps again.

Save the database to `backup.dump`:

```
docker compose exec db pg_dump -U mapper -Fc -f /var/lib/postgresql/backup.dump mapper
docker compose cp db:/var/lib/postgresql/backup.dump backup.dump
```

Bring it back, also on a new server with the same `ENCRYPTION_KEY`. **This replaces everything in the database:**

```
docker compose stop backend
docker compose up -d --wait db
docker compose cp backup.dump db:/var/lib/postgresql/backup.dump
docker compose exec db pg_restore -U mapper -d mapper --clean --if-exists /var/lib/postgresql/backup.dump
docker compose up -d
```

`docker compose down` keeps your data. `docker compose down -v` deletes it.

## When something doesn't work

- `docker compose logs backend` says what is wrong, such as a missing setting.
- `docker compose ps` shows whether all three parts are healthy.
- "password authentication failed": `POSTGRES_PASSWORD` was changed after the first start. Put the old one back.

## Development

| Folder      | What is in it                                                                                                     |
| ----------- | ----------------------------------------------------------------------------------------------------------------- |
| `frontend/` | The web app: React, TypeScript and MUI. In Docker, Caddy serves it and passes `/api` and `/mcp` on to the backend |
| `backend/`  | The API, the agent address and the background work: Node, TypeScript and Hono                                     |
| `shared/`   | The types both sides use                                                                                          |
| `docs/`     | The build guide, the design and the early proofs                                                                  |

Both have their own `Dockerfile`; `compose.yaml` starts them with the database.

You need Node 24, pnpm (`corepack enable`), git 2.36 or newer, and Docker for the test database.

```
pnpm install
docker run -d --name mapper-dev-db -p 127.0.0.1:5455:5432 -e POSTGRES_USER=mapper -e POSTGRES_PASSWORD=mapper -e POSTGRES_DB=mapper_test pgvector/pgvector:0.8.5-pg18-trixie
pnpm check
```

`pnpm check` runs lint, types and all tests. To click through everything with a made-up GitHub and Claude, without any cost, run these in two terminals and open http://localhost:5173:

```
pnpm --filter backend demo
pnpm --filter frontend dev
```

To release a version, wait until the checks of its commit pass, then push a tag such as `v1.2.3`. The release does not repeat them. GitHub Actions publishes `software-mapper-backend` and `software-mapper-frontend` on ghcr.io, for x86-64.

For the real server without Docker, fill in `DATABASE_URL` in `.env` too, install Claude Code 2.1.299 or newer, then run `pnpm build` and `pnpm start`.

## Never tested

- The real GitHub: creating the app, signing in, copying a repository, and webhooks.
- A working Claude API key, and a token from `claude setup-token`. Early trials used a normal Claude sign-in.
- A server on the internet with a real certificate, and computers with ARM processors.

## License

MIT
