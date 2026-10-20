# QuickSlate

A private, self-hosted scratchpad and Markdown notebook for quick capture on desktop and mobile. Notes save automatically, remain available offline after their first visit, and sync when the server returns. Organisation is optional.

## Tech Stack

- Frontend: React, TypeScript, Vite, and MDXEditor
- Backend: Fastify and PostgreSQL
- Offline storage: IndexedDB with a local recovery journal
- Deployment: Docker Compose
- Languages: English (UK) and Italian
- Package manager: pnpm

## Project Structure

```text
.
├── .claude/             # Claude Code project settings and skills
└── quickslate/          # Application, deployment, tests, and documentation
    ├── docs/            # Architecture, development, security, and operations guides
    ├── migrations/      # Versioned PostgreSQL schema
    ├── public/          # PWA icons
    ├── scripts/         # Setup, backup, and restore tools
    ├── src/             # React client, API server, and shared contracts
    └── tests/           # Unit, integration, and end-to-end tests
```

## Getting Started

Install Docker Engine with Compose and Node.js, then run from `quickslate/`:

```sh
node scripts/setup.mjs
docker compose up -d --build
```

Open [http://localhost:15555](http://localhost:15555) and create the first account with `SETUP_TOKEN` from the generated `.env`. The setup script generates database credentials and leaves an existing `.env` untouched. For public access, configure the exact HTTPS origin in `APP_URL` and use a reverse proxy.

See the [application guide](quickslate/README.md) for configuration, imports, offline use, backups, and updates.

## Maintenance

Run the project checks from `quickslate/`:

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Integration tests require PostgreSQL; end-to-end tests use Playwright. See the [development guide](quickslate/docs/DEVELOPMENT.md) for their setup and the [architecture](quickslate/docs/ARCHITECTURE.md) for the data model and sync design.

## About

QuickSlate combines a fast editor with local drafts, conflict-safe sync, search, folders, tags, imports and exports, and daily backups. The server keeps account data and attachments on persistent storage. See the [security guide](quickslate/docs/SECURITY.md) before exposing an instance publicly.
