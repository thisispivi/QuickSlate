# QuickSlate

A private scratchpad and Markdown notebook, built for quick capture on desktop and mobile. Notes save automatically, work offline after their first visit, and sync when the server returns. Organisation is optional.

## Start with Docker

Install Docker Engine with Compose. Run these commands from this directory:

```sh
node scripts/setup.mjs
docker compose up -d --build
```

Open **http://localhost:15555**. Create the first account using `SETUP_TOKEN` from the generated `.env` file. Registration closes after that account is created. The setup script generates random database credentials and never overwrites an existing `.env`.

Node is needed only to generate `.env` outside Docker. Alternatively copy `.env.example` to `.env`, generate at least 32 random bytes for `POSTGRES_PASSWORD` and 24 for `SETUP_TOKEN`, and fill them in yourself. Use hexadecimal values for the database password so the connection URL does not require escaping.

To use another port, change both `QUICKSLATE_PORT` and the port in `APP_URL`. For public access, set `APP_URL` to the exact HTTPS origin and put a reverse proxy in front of the app. When the proxy runs on the same host, set `QUICKSLATE_PORT=127.0.0.1:15555` so the app accepts connections only through it. PostgreSQL has no published port in the production Compose file.

## What is included

- Scratchpad, Inbox, pinned/recent notes, nested folders, tags, archive, and permanent-retention Trash.
- Visual and Markdown editing with headings, lists, checklists, tables, code blocks, links, and images.
- Local autosave, an offline outbox, optimistic concurrency, recovery copies, and revision history.
- PostgreSQL full-text search with folder, tag, pin, archive, Trash, and date filters.
- Attachments, Markdown/ZIP/Google Keep import, folder/workspace export, and internal note links.
- Command palette, keyboard shortcuts, bulk organisation, drag-and-drop, and mobile capture.
- English (UK), Italian, light/dark/system appearance, and an installable PWA.
- Local authentication, session controls, daily backups, and verified restore tooling.

## Configuration

| Variable                | Purpose                                                      | Default                                   |
| ----------------------- | ------------------------------------------------------------ | ----------------------------------------- |
| `APP_URL`               | Exact browser origin; mandatory; HTTPS for remote production | local setup uses `http://localhost:15555` |
| `POSTGRES_PASSWORD`     | Database password; mandatory, randomly generated             | none                                      |
| `SETUP_TOKEN`           | First-account setup token; mandatory                         | none                                      |
| `QUICKSLATE_PORT`       | Published port, optionally bound to an address               | `15555`                                   |
| `POSTGRES_PATH`         | Host database directory                                      | `./data/postgres`                         |
| `UPLOAD_PATH`           | Host attachment directory                                    | `./data/uploads`                          |
| `BACKUP_PATH`           | Host backup directory, suitable for a NAS or separate disk   | `./backups`                               |
| `MAX_UPLOAD_MB`         | Per-file upload and import limit, from 1 to 500              | `25`                                      |
| `BACKUP_INTERVAL_HOURS` | Interval between backups                                     | `24`                                      |
| `BACKUP_RETENTION_DAYS` | Completed backup retention                                   | `14`                                      |
| `TRUST_PROXY`           | Comma-separated proxy IPs/CIDRs; required behind a proxy     | empty                                     |
| `BUGSINK_DSN`           | Optional Bugsink project DSN for server error reports        | empty                                     |

The application also accepts `DATABASE_URL`, `PORT`, `UPLOAD_DIR`, `BACKUP_DIR`, and `NODE_ENV` when run outside Compose. Compose and the image supply these automatically. Environment validation stops startup when required settings are missing or unsafe.

Set `BUGSINK_DSN` in `.env` to report unexpected server request and startup failures to Bugsink. Reports include an error type, stack location, and request ID when available. They omit error messages, request contents, user data, and breadcrumbs. Expected validation and permission errors are not reported. Leave the value empty to disable reporting.

## Your data

Use Settings → Your data to import `.md` files, a Markdown folder hierarchy, a QuickSlate export, or a Google Keep Takeout ZIP. Keep notes keep their title, text or checklist, labels as tags, pinned, archived and trashed state, timestamps, and attached images. Imports always create new notes. ZIP exports include plain Markdown, attachments, and a versioned JSON manifest preserving note metadata and folder relationships. An imported Scratchpad becomes an ordinary note so your current Scratchpad stays intact.

Exports are portable snapshots, not disaster-recovery backups. Revision history and account data are included in server backups. ZIP operations have a 250 MiB uncompressed safety limit, and an uploaded import is also limited to `MAX_UPLOAD_MB`; large workspaces should export individual folders or use server backups.

Trash never expires. Notes and folders are deleted permanently only from Trash, with confirmation. The other permanent deletion is an attachment that no note uses any more, from the note's attachment list. Clear Trash permanently removes every trashed note and folder in one operation. Folder deletion moves its descendant folders and active notes to Trash; restoration restores the items deleted in that operation.

## Offline and mobile

Open QuickSlate online once to install its application cache. Previously opened notes stay available offline; new notes and Scratchpad edits queue on the device. A status indicator distinguishes local pending changes from server acknowledgement. Conflicts preserve both versions as separate notes. Attachments, organisation metadata changes, imports, and exports require connectivity.

Install through the browser's **Install app** action on Windows/Android or **Add to Home Screen** in Safari on iOS. HTTPS is required away from localhost. Text/URL sharing is supported where the browser implements Web Share Target. Browser or OS shortcuts may override app shortcuts; use the command palette when needed.

| Action     | Shortcut             |
| ---------- | -------------------- |
| New note   | Ctrl/Cmd + N         |
| Commands   | Ctrl/Cmd + K         |
| Search     | Ctrl/Cmd + Shift + F |
| Scratchpad | Ctrl/Cmd + /         |
| Pin        | Ctrl/Cmd + Shift + P |
| Archive    | Ctrl/Cmd + Shift + A |
| Trash      | Ctrl/Cmd + Shift + D |

## Maintenance

Migrations run transactionally before the HTTP server starts. Back up before updating. For a source checkout:

```sh
git pull
docker compose build
docker compose up -d
```

The health endpoint checks PostgreSQL. SIGTERM closes the HTTP listener and database pool. Runtime files live on host bind mounts, so container replacement preserves notes and attachments. Keep `.env` securely alongside your deployment configuration; backups intentionally omit its secrets.

See [backup and restore](docs/BACKUP_AND_RESTORE.md), [development](docs/DEVELOPMENT.md), [architecture](docs/ARCHITECTURE.md), [security](docs/SECURITY.md), and [engineering notes](docs/ENGINEERING_NOTES.md).
