# QuickSlate

A private, self-hosted scratchpad and Markdown notebook for quick capture on desktop and mobile. Notes save automatically, remain available offline after their first visit, and sync when the server returns. Organisation is optional.

![React](https://img.shields.io/badge/react-%2320232a.svg?style=for-the-badge&logo=react&logoColor=%2361DAFB) ![TypeScript](https://img.shields.io/badge/typescript-%23007ACC.svg?style=for-the-badge&logo=typescript&logoColor=white) ![Vite](https://img.shields.io/badge/vite-%23646CFF.svg?style=for-the-badge&logo=vite&logoColor=white) ![Fastify](https://img.shields.io/badge/fastify-000000.svg?style=for-the-badge&logo=fastify&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/postgresql-4169E1.svg?style=for-the-badge&logo=postgresql&logoColor=white) ![pnpm](https://img.shields.io/badge/pnpm-%23F69220.svg?style=for-the-badge&logo=pnpm&logoColor=white) ![Docker](https://img.shields.io/badge/docker-2496ED.svg?style=for-the-badge&logo=docker&logoColor=white)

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

## Versioning and releases

Releases are automatic and follow [Semantic Versioning](https://semver.org/).
Every pull request that changes code bumps the version in `quickslate/package.json`, as
[AGENTS.md](./AGENTS.md#versioning-and-releases) describes. When CI passes on
`main`, the Release workflow tags the new version, publishes the
[GitHub release](https://github.com/thisispivi/QuickSlate/releases), and the settings dialog shows the version.
Dependabot alerts and security updates are on; the `fix-vulnerabilities` skill
triages them.

## License

[MIT](./LICENSE)
