<div align="center">
  <img alt="QuickSlate banner" src="./images/readme-banner.png" width="100%">
</div>

# [QuickSlate](https://demo.quickslate.pivi.dev/)

A self-hosted Markdown notebook for quick capture on desktop and phone. It is
built with React, TypeScript, Fastify, and PostgreSQL, and you run it on your
own server with Docker Compose. Notes save as you type, stay available offline
once opened, and sync when the server is back. You can write without choosing a
folder or tag first.

![React](https://img.shields.io/badge/react-%2320232a.svg?style=for-the-badge&logo=react&logoColor=%2361DAFB)
![TypeScript](https://img.shields.io/badge/typescript-%23007ACC.svg?style=for-the-badge&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/vite-%23646CFF.svg?style=for-the-badge&logo=vite&logoColor=white)
![PWA](https://img.shields.io/badge/pwa-5A0FC8.svg?style=for-the-badge&logo=pwa&logoColor=white)
![Radix UI](https://img.shields.io/badge/radix_ui-161618.svg?style=for-the-badge&logo=radixui&logoColor=white)
![Mermaid](https://img.shields.io/badge/mermaid-FF3670.svg?style=for-the-badge&logo=mermaid&logoColor=white)
![Fastify](https://img.shields.io/badge/fastify-000000.svg?style=for-the-badge&logo=fastify&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/postgresql-4169E1.svg?style=for-the-badge&logo=postgresql&logoColor=white)
![Zod](https://img.shields.io/badge/zod-3E67B1.svg?style=for-the-badge&logo=zod&logoColor=white)
![Bugsink](https://img.shields.io/badge/bugsink-4B5563.svg?style=for-the-badge)
![Vitest](https://img.shields.io/badge/vitest-6E9F18.svg?style=for-the-badge&logo=vitest&logoColor=white)
![Playwright](https://img.shields.io/badge/playwright-2EAD33.svg?style=for-the-badge&logo=playwright&logoColor=white)
![ESLint](https://img.shields.io/badge/eslint-4B3263.svg?style=for-the-badge&logo=eslint&logoColor=white)
![Prettier](https://img.shields.io/badge/prettier-F7B93E.svg?style=for-the-badge&logo=prettier&logoColor=black)
![Knip](https://img.shields.io/badge/knip-F56E0F.svg?style=for-the-badge)
![Husky](https://img.shields.io/badge/husky-42B983.svg?style=for-the-badge)
![commitlint](https://img.shields.io/badge/commitlint-000000.svg?style=for-the-badge&logo=commitlint&logoColor=white)
![pnpm](https://img.shields.io/badge/pnpm-%23F69220.svg?style=for-the-badge&logo=pnpm&logoColor=white)
![Node.js](https://img.shields.io/badge/node.js-6DA55F.svg?style=for-the-badge&logo=node.js&logoColor=white)
![Docker](https://img.shields.io/badge/docker-2496ED.svg?style=for-the-badge&logo=docker&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/github_actions-2088FF.svg?style=for-the-badge&logo=githubactions&logoColor=white)
![GitHub Pages](https://img.shields.io/badge/github_pages-222222.svg?style=for-the-badge&logo=github&logoColor=white)
![AI-generated](https://img.shields.io/badge/ai--generated-FF69B4.svg?style=for-the-badge)

The [live demo](https://demo.quickslate.pivi.dev/) starts with a fictional workspace. Create and edit notes, organise folders and tags, search, attach files, and import or export notes. Changes are stored in your own browser. Account administration and scheduled backups are available when self-hosting.
The [demo deployment guide](./docs/SHOWCASE.md) explains the static build.
The [application guide](./apps/quickslate/README.md) covers configuration,
imports, offline use, backups, and updates.

## Screenshots

Captured from the demo with fictional notes.

![The dark visual editor with a checklist and table beside the folder tree](./docs/screenshots/editor.jpg)

![All notes in dark mode with excerpts, dates and tags beside the folder tree](./docs/screenshots/list.jpg)

![A note with a Mermaid diagram on a phone, in the dark theme](./docs/screenshots/mobile-dark.jpg)

![The visual editor in light mode](./docs/screenshots/editor-light.jpg)

![About settings with the author portrait, version and project links](./docs/screenshots/about.jpg)

## Tech Stack

- **App**: React 19, TypeScript 6, Vite 8.
- **Editor**: MDXEditor with CodeMirror, Mermaid for diagrams.
- **Interface**: Radix Select, Phosphor icons, an installable PWA through
  `vite-plugin-pwa`.
- **Server**: Fastify 5, PostgreSQL 19 through `pg`, Argon2id password hashing
  with `@node-rs/argon2`.
- **Validation**: Zod 4 for requests, imports, and browser storage.
- **Offline storage**: IndexedDB with a local recovery journal.
- **Monitoring**: optional Bugsink error reporting through the Sentry SDK.
- **Delivery**: Docker Compose, with CI and releases on GitHub Actions.
- **Quality**: Vitest, Playwright with axe, ESLint, Prettier, Knip, Husky,
  commitlint.

## Features

### Writing

- Visual and Markdown editing: headings, lists, checklists, tables, code blocks,
  links, images, and Mermaid diagrams.
- Every edit is saved on the device first, then synced. An edit made on two
  devices at once keeps both versions.
- Revision history, with restore and undo.
- Tabs with preview and pinning, and a split view on wide screens.

### Organising

- Inbox, pinned and recent notes, nested folders, nested tags, archive, and a
  Trash that keeps items until you delete them.
- Notes listed inside the folder tree, with drag and drop and keyboard moves.
- Full-text search with folder, tag, pin, archive, Trash, and date filters.
- A command palette, keyboard shortcuts you can change, and bulk actions.

### Your data

- Attachments and internal note links.
- Import Markdown files and folders, QuickSlate exports, and Google Keep
  Takeout.
- Export a note as Markdown, Word, or PDF, and a folder or the whole workspace
  as a ZIP.
- Daily server backups, optionally encrypted with age, and a restore tool that
  verifies archives.

### Everywhere

- Works offline once opened, as a browser tab or an installed app.
- Share text and links into QuickSlate from other apps.
- English (UK) and Italian, light, dark, and system themes, and a layout built
  for phones.

The [demo deployment guide](./docs/SHOWCASE.md) explains the static build.
The [application guide](./apps/quickslate/README.md#what-is-included) has the
full list.

## How it works

```mermaid
flowchart LR
    Browser["Browser or installed PWA"] --> Local[("IndexedDB drafts and recovery journal")]
    Browser --> Proxy["HTTPS reverse proxy"]
    Proxy --> Api["Fastify API"]
    Api --> Database[("PostgreSQL")]
    Api --> Files["Attachments and backups on disk"]
```

1. The client writes every edit to IndexedDB first, so notes survive a lost
   connection or a closed tab.
2. When the server is reachable, the client syncs with the Fastify API. If the
   same note changed on two devices, both versions are kept.
3. PostgreSQL holds accounts, notes, folders, and tags. Attachments and daily
   backups live on the server's persistent storage.

The [architecture](./apps/quickslate/docs/ARCHITECTURE.md) describes the data
model and sync design in detail.

## Getting Started

QuickSlate targets Baseline Widely Available browsers. The current build targets
Chrome and Edge 111+, Firefox 114+ and Safari 16.4+. The main script budget is
215 kB over Brotli, or 260 kB with optional browser error reporting enabled.

**[Install QuickSlate from GHCR](#install-from-ghcr)** with Docker Compose.
The [published image](https://github.com/thisispivi/QuickSlate/pkgs/container/quickslate)
runs both the app and backup worker. The steps below build from source.

```bash
git clone https://github.com/thisispivi/QuickSlate.git
cd QuickSlate
git checkout "$(git describe --tags --abbrev=0)"
```

The last command checks out the latest release. Stay on `main` only to try
unreleased changes.

### Quick start

You need Docker with Compose, and Node.js to run the setup script.

1. Generate the settings file:

   ```bash
   node apps/quickslate/scripts/setup.mjs
   ```

   The script writes `.env` with random database credentials and a
   `SETUP_TOKEN`. It never overwrites an existing `.env`.

2. Start everything:

   ```bash
   docker compose up -d --build
   ```

3. Open <http://localhost:15555> and create the first account with the
   `SETUP_TOKEN` from `.env`. Registration closes once that account exists.

`.env.example` lists every setting.

### Development

You need Node.js 26 (the version in `.node-version`) and the pnpm version pinned
in `package.json` under `packageManager`. The
[development guide](./apps/quickslate/docs/DEVELOPMENT.md) covers the local
database and environment.

### Commands

Run them from the repository root.

| Command                 | What it does                                |
| ----------------------- | ------------------------------------------- |
| `pnpm dev`              | Starts the client and the API in watch mode |
| `pnpm lint`             | ESLint, Prettier check and Knip             |
| `pnpm typecheck`        | TypeScript                                  |
| `pnpm test`             | Unit tests                                  |
| `pnpm test:integration` | Integration tests against PostgreSQL        |
| `pnpm test:e2e`         | Playwright end-to-end tests                 |
| `pnpm build`            | Production build                            |
| `pnpm format`           | Fixes formatting                            |
| `pnpm backup`           | Creates a backup                            |
| `pnpm restore`          | Restores a backup                           |

## Development checks

Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` before pushing.
Husky runs the staged-file checks on commit and checks the commit message
format. On every pull request, CI repeats those checks, runs the integration
tests against PostgreSQL and the end-to-end tests against the built container,
and scans for secrets and insecure code. `main` accepts a change only when all
of them pass. The full gate and the rules for a change are in
[AGENTS.md](./AGENTS.md).

Integration tests need PostgreSQL, and end-to-end tests use Playwright. The
[development guide](./apps/quickslate/docs/DEVELOPMENT.md) explains how to set
both up, and the [architecture](./apps/quickslate/docs/ARCHITECTURE.md)
describes the data model and sync design.

## Deployment

QuickSlate runs with Docker Compose. For public access, set `APP_URL` to the
exact HTTPS origin, put a reverse proxy in front of the app, and set
`TRUST_PROXY` to the proxy's address: the app refuses to start in production
with an HTTPS `APP_URL` and no `TRUST_PROXY`. Read the
[security guide](./apps/quickslate/docs/SECURITY.md) before exposing an instance
publicly, and the
[backup and restore guide](./apps/quickslate/docs/BACKUP_AND_RESTORE.md) for how
backups are made and restored.

## Upgrading

New databases use a limited QuickSlate role. For an existing installation,
[move to a fresh database directory](apps/quickslate/docs/BACKUP_AND_RESTORE.md#database-ownership)
to apply the same permissions. Existing directories continue to work.

Pull the release you want, read its notes, then rebuild:
`docker compose up -d --build` from the repository root. A release that starts
with a **Breaking changes** section needs a step first:

- **From 1.x to 2.0 or later:** PostgreSQL moves from 18 to 19, which cannot
  read the old data directory. Take a backup and restore it as the
  [backup and restore guide](./apps/quickslate/docs/BACKUP_AND_RESTORE.md#upgrading-from-1x-to-20-postgresql-18-to-19)
  explains.
- **From 2.x to 3.0 or later:** with an HTTPS `APP_URL`, the app refuses to
  start until `TRUST_PROXY` is set to your proxy's address. See
  [Deployment](#deployment).
- **From 3.x to 4.0 or later:** the Scratchpad is gone. A migration turns each
  Scratchpad with content into an Inbox note titled "Scratchpad", so nothing is
  lost.
- **From 4.x to 5.0 or later:** `docker-compose.yml`, `.env` and the default data
  folders moved from `apps/quickslate/` to the repository root. Move your files
  before you start the new version, or it starts with an empty database:

  ```bash
  cd apps/quickslate && docker compose down && cd ../..   # before git pull
  git pull
  sudo mv apps/quickslate/.env apps/quickslate/data apps/quickslate/backups .
  docker compose up -d --build
  ```

  Skip `data` or `backups` if `.env` points them at absolute paths.

- **From 5.x to 6.0 or later:** set `BACKUP_INTERVAL_HOURS` to a whole number
  between 1 and 596 before starting the app and worker. The default is 24.

## Security

- Passwords are hashed with Argon2id. Session cookies are HttpOnly and
  `SameSite=Strict`, and only token hashes are stored.
- Every authenticated route scopes data to the session's account, and unsafe
  requests need the exact configured `Origin`.
- Inputs, imports, and browser persistence are validated, and SQL is
  parameterised.
- No telemetry, analytics, or external fonts. Error reporting to Bugsink is off
  unless a Bugsink DSN is set, and reports never hold error messages or notes.

The [security guide](./apps/quickslate/docs/SECURITY.md) has the full list and
the reverse proxy setup.

## Versioning and releases

Releases are automatic and follow [Semantic Versioning](https://semver.org/).
Every pull request that changes code bumps the version in
`apps/quickslate/package.json`, as
[AGENTS.md](./AGENTS.md#versioning-and-releases) describes. When CI passes on
`main`, the Release workflow tags the new version and publishes the
[GitHub release](https://github.com/thisispivi/QuickSlate/releases). The
settings dialog shows the version. Dependabot alerts and security updates are
on, and the `fix-vulnerabilities` skill triages them.

## Documentation

| Guide                                                              | Covers                                                                     |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| [Application guide](./apps/quickslate/README.md)                   | Docker setup, configuration, imports and exports, offline use, updates     |
| [Architecture](./apps/quickslate/docs/ARCHITECTURE.md)             | Data model, sync design, authentication, uploads, and backups              |
| [Backup and restore](./apps/quickslate/docs/BACKUP_AND_RESTORE.md) | Scheduled backups, manual backups, and restoring to the same or a new host |
| [Development](./apps/quickslate/docs/DEVELOPMENT.md)               | Local setup, checks, integration and browser tests, and agent skills       |
| [Security](./apps/quickslate/docs/SECURITY.md)                     | Security controls, reverse proxy setup, and reporting vulnerabilities      |
| [Engineering notes](./apps/quickslate/docs/ENGINEERING_NOTES.md)   | Deliberate boundaries and design direction                                 |
| [Coding guidelines](./CODING_GUIDELINES.md)                        | The canonical coding standard                                              |
| [Agent instructions](./AGENTS.md)                                  | Workflow, verification, versioning, and commit rules                       |

## Project Structure

```text
.
├── .claude/                Claude Code settings and project skills
├── .github/                CI, releases, Dependabot, security policy
├── apps/
│   └── quickslate/         The application
│       ├── docs/           Architecture, development, security, operations
│       ├── migrations/     Versioned PostgreSQL schema
│       ├── public/         PWA icons
│       ├── scripts/        Setup, backup, and restore tools
│       ├── src/            React client, API server, and shared contracts
│       └── tests/          Unit, integration, and end-to-end tests
├── docs/screenshots/       README screenshots
├── images/                 README banner
├── package.json            Workspace scripts that run the app's scripts
└── pnpm-workspace.yaml     Workspace and supply-chain settings
```

## Install from GHCR

1. In a new directory, download the latest QuickSlate release files for
   Docker Compose on Linux AMD64 or ARM64.

   ```sh
   base=https://github.com/thisispivi/QuickSlate/releases/latest/download
   curl -fsSLo compose.yaml "$base/compose.yaml"
   curl -fsSLo env.example "$base/env.example"
   cp -n env.example .env
   ```

2. Run `openssl rand -hex 32` twice. Edit `.env` and use one value for
   `POSTGRES_PASSWORD` and the other for `SETUP_TOKEN`. Set `APP_URL` to the
   address you use in your browser, including the port.

3. Run `docker compose up -d`. Open <http://localhost:15555> and enter
   `SETUP_TOKEN` to create the first account. Keep the same folder for uploads,
   PostgreSQL and backups.

For public HTTPS access, see [Deployment](#deployment) before starting the service.

The published image supports `BUGSINK_DSN` for server reports and
`BUGSINK_DSN_BACKUP` for backup reports at runtime. Setting `VITE_BUGSINK_DSN`
at runtime only changes the Content Security Policy. To enable browser reports,
[build locally](#quick-start) with `VITE_BUGSINK_DSN` set. For source map uploads,
also set `SENTRY_PROJECT` and `SENTRY_AUTH_TOKEN_FILE` before building.

### Update or roll back

Back up your data and read the [release notes](https://github.com/thisispivi/QuickSlate/releases)
before updating. Run `docker compose pull` then `docker compose up -d` in the
same directory. Keep your settings and storage. To pin a version, set
`IMAGE_TAG=v5.2.1` in `.env`. To roll back, select an earlier image tag and
repeat both commands. Restore a compatible backup if the schema changed.

## Credits

Made by [Andrea Piras (Pivi)](https://linktree.pivi.dev/) ·
[GitHub](https://github.com/thisispivi)

- Icons are from [Phosphor Icons](https://phosphoricons.com/), licensed under
  the
  [MIT License](https://github.com/phosphor-icons/homepage/blob/master/LICENSE).
- Language flags are from
  [circle-flags](https://github.com/HatScripts/circle-flags), licensed under the
  [MIT License](https://github.com/HatScripts/circle-flags/blob/gh-pages/LICENSE.md).
- The visual editor is [MDXEditor](https://mdxeditor.dev/), and code blocks use
  [CodeMirror](https://codemirror.net/), both under the MIT License.
- Diagrams in notes are rendered with [Mermaid](https://mermaid.js.org/) (MIT).
- Word exports use [docx](https://github.com/dolanmiu/docx) (MIT).

## License

[MIT](./LICENSE)
