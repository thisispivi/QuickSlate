<div align="center">
  <img alt="QuickSlate logo" src="./quickslate/public/icon-512.png" height="96">
</div>

# [QuickSlate](https://github.com/thisispivi/QuickSlate)

QuickSlate is a self-hosted scratchpad and Markdown notebook for quick capture on desktop and mobile, built with React, TypeScript, Vite, Fastify, and PostgreSQL. Notes save automatically, stay available offline once they have been opened, and sync when the server is reachable again. You can write without choosing a folder or tag first.

![React](https://img.shields.io/badge/react-%2320232a.svg?style=for-the-badge&logo=react&logoColor=%2361DAFB) ![TypeScript](https://img.shields.io/badge/typescript-%23007ACC.svg?style=for-the-badge&logo=typescript&logoColor=white) ![Vite](https://img.shields.io/badge/vite-%23646CFF.svg?style=for-the-badge&logo=vite&logoColor=white) ![Fastify](https://img.shields.io/badge/fastify-000000.svg?style=for-the-badge&logo=fastify&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/postgresql-4169E1.svg?style=for-the-badge&logo=postgresql&logoColor=white) ![Node.js](https://img.shields.io/badge/node.js-6DA55F?style=for-the-badge&logo=node.js&logoColor=white) ![pnpm](https://img.shields.io/badge/pnpm-%23F69220.svg?style=for-the-badge&logo=pnpm&logoColor=white) ![Docker](https://img.shields.io/badge/docker-2496ED.svg?style=for-the-badge&logo=docker&logoColor=white) ![Vitest](https://img.shields.io/badge/vitest-6E9F18.svg?style=for-the-badge&logo=vitest&logoColor=white) ![Playwright](https://img.shields.io/badge/playwright-2EAD33.svg?style=for-the-badge&logo=playwright&logoColor=white) ![ESLint](https://img.shields.io/badge/eslint-4B3263.svg?style=for-the-badge&logo=eslint&logoColor=white) ![Prettier](https://img.shields.io/badge/prettier-F7B93E.svg?style=for-the-badge&logo=prettier&logoColor=black)

The [application guide](apps/quickslate/README.md) covers configuration, imports, offline use, backups, and updates.

## Tech Stack

- **Frontend**: React, TypeScript, Vite, and MDXEditor
- **Backend**: Fastify and PostgreSQL
- **Offline storage**: IndexedDB with a local recovery journal
- **Deployment**: Docker Compose
- **Languages**: English (UK) and Italian
- **Package manager**: pnpm
- **Quality**: ESLint, Prettier, Knip, Vitest, and Playwright

## Features

- A fast editor with local drafts and sync that keeps both versions when edits conflict.
- Search, folders, and tags.
- Imports, exports, and daily backups.
- Account data and attachments kept on the server's persistent storage.

The [application guide](apps/quickslate/README.md#what-is-included) has the full feature list.

## Getting Started

You need Docker Engine with Compose, and Node.js to run the setup script. Development uses Node.js 24 and pnpm 12.21.0. Run these commands from `apps/quickslate/`:

```sh
node scripts/setup.mjs
docker compose up -d --build
```

Open [http://localhost:15555](http://localhost:15555) and create the first account with the `SETUP_TOKEN` from the generated `.env`. The setup script generates the database credentials and leaves an existing `.env` untouched.

## Development checks

Run the project checks from the repository root:

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Integration tests need PostgreSQL, and end-to-end tests use Playwright. The [development guide](apps/quickslate/docs/DEVELOPMENT.md) explains how to set both up, and the [architecture](apps/quickslate/docs/ARCHITECTURE.md) describes the data model and sync design.

## Deployment

QuickSlate runs with Docker Compose. For public access, set `APP_URL` to the exact HTTPS origin and put a reverse proxy in front of the app. Read the [security guide](apps/quickslate/docs/SECURITY.md) before exposing an instance publicly, and the [backup and restore guide](apps/quickslate/docs/BACKUP_AND_RESTORE.md) for how backups are made and restored.

## Versioning and releases

Releases are automatic and follow [Semantic Versioning](https://semver.org/).
Every pull request that changes code bumps the version in `apps/quickslate/package.json`, as
[AGENTS.md](./AGENTS.md#versioning-and-releases) describes. When CI passes on
`main`, the Release workflow tags the new version and publishes the
[GitHub release](https://github.com/thisispivi/QuickSlate/releases). The settings dialog shows the version.
Dependabot alerts and security updates are on, and the `fix-vulnerabilities` skill
triages them.

## Documentation

| Guide                                                       | Covers                                                                     |
| ----------------------------------------------------------- | -------------------------------------------------------------------------- |
| [Application guide](apps/quickslate/README.md)                   | Docker setup, configuration, imports and exports, offline use, updates     |
| [Architecture](apps/quickslate/docs/ARCHITECTURE.md)             | Data model, sync design, authentication, uploads, and backups              |
| [Backup and restore](apps/quickslate/docs/BACKUP_AND_RESTORE.md) | Scheduled backups, manual backups, and restoring to the same or a new host |
| [Development](apps/quickslate/docs/DEVELOPMENT.md)               | Local setup, checks, integration and browser tests, and agent skills       |
| [Security](apps/quickslate/docs/SECURITY.md)                     | Security controls, reverse proxy setup, and reporting vulnerabilities      |
| [Engineering notes](apps/quickslate/docs/ENGINEERING_NOTES.md)   | Deliberate boundaries and design direction                                 |
| [Coding guidelines](./CODING_GUIDELINES.md)                 | The canonical coding standard                                              |
| [Agent instructions](./AGENTS.md)                           | Workflow, verification, versioning, and commit rules                       |

## Project Structure

```text
.
├── .claude/             # Claude Code project settings and skills
├── apps/
│   └── quickslate/      # Application, deployment, tests, and documentation
│       ├── docs/            # Architecture, development, security, and operations guides
│       ├── migrations/      # Versioned PostgreSQL schema
│       ├── public/          # PWA icons
│       ├── scripts/         # Setup, backup, and restore tools
│       ├── src/             # React client, API server, and shared contracts
│       └── tests/           # Unit, integration, and end-to-end tests
├── package.json         # Workspace scripts that run the app's scripts
└── pnpm-workspace.yaml  # Workspace and supply-chain settings
```

## License

[MIT](./LICENSE)
