# Software Mapper

An open-source map of your codebase, built for coding agents. Connect GitHub, pick a repository, and Software Mapper records its systems, components and dependencies. When an agent looks something up, it gets the explanation and the matching source code together.

> Status: the design is finished and building starts next. Nothing here is ready to install yet. See [plan.md](plan.md) and [tasks.md](tasks.md).

## Where it runs

The first version is for one developer and is meant to run on **a server that is always on**.

## How maps stay up to date

Maps update when code is pushed to the main branch. GitHub announces each push by sending a message (a webhook) to your Software Mapper address, so **GitHub must be able to reach that address from the internet**.

| Where you run it | How updates arrive |
|---|---|
| A server GitHub can reach (recommended) | GitHub notifies Software Mapper on each push |
| A laptop, or a server behind a firewall or VPN | GitHub can't reach it, so Software Mapper asks GitHub for new commits when it starts and every 15 minutes after that |

Without one of these, a map goes out of date without any warning and agents receive old code. If you run Software Mapper on your own computer, use the second method. Updates also pause while the computer is asleep or offline.
