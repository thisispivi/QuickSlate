# QuickSlate

QuickSlate is a self-hosted Markdown notebook for quick capture on desktop and
mobile. Notes save automatically, stay available offline once they have been
opened, and sync when the server is reachable again. You can write without
choosing a folder or tag first.

## Start with Docker

You need Docker Engine with Compose. Run these commands from the repository
root:

```bash
node apps/quickslate/scripts/setup.mjs
docker compose up -d --build
```

Open <http://localhost:15555> and create the first account with the
`SETUP_TOKEN` from the generated `.env` file. Registration closes once that
account exists. The setup script generates random database credentials and never
overwrites an existing `.env`.

Node is needed only to generate `.env` outside Docker. You can instead copy
`.env.example` to `.env` and fill it in yourself, with at least 32 random bytes
for `POSTGRES_PASSWORD` and 24 for `SETUP_TOKEN`. Write the database password in
hexadecimal so the connection URL needs no escaping.

To use another port, change both `QUICKSLATE_PORT` and the port in `APP_URL`.
For public access, set `APP_URL` to the exact HTTPS origin and put a reverse
proxy in front of the app. The default `QUICKSLATE_PORT=127.0.0.1:15555` accepts
connections only from this host, so a proxy on the same host is the only way in.
To reach the app from other machines without a proxy, set
`QUICKSLATE_PORT=15555` to publish it on every interface. The production Compose
file publishes no PostgreSQL port.

## What is included

- Inbox, pinned and recent notes, nested folders, tags, archive, and a Trash
  that keeps items until you delete them.
- Visual and Markdown editing with headings, lists, checklists, tables, code
  blocks, links, and images.
- Local autosave, an offline outbox, optimistic concurrency, recovery copies,
  and revision history.
- PostgreSQL full-text search with folder, tag, pin, archive, Trash, and date
  filters.
- Attachments, Markdown, ZIP and Google Keep import, folder and workspace
  export, and internal note links.
- Command palette, keyboard shortcuts, bulk organisation, drag-and-drop, and
  mobile capture.
- English (UK) and Italian, light, dark and system appearance, and an
  installable PWA.
- Local authentication, session controls, daily backups, and restore tooling
  that verifies archives.

## Configuration

| Variable                 | Purpose                                                          | Default                                   |
| ------------------------ | ---------------------------------------------------------------- | ----------------------------------------- |
| `APP_URL`                | Exact browser origin; mandatory; HTTPS for remote production     | local setup uses `http://localhost:15555` |
| `POSTGRES_PASSWORD`      | Database password; mandatory, randomly generated                 | none                                      |
| `SETUP_TOKEN`            | First-account setup token; mandatory                             | none                                      |
| `QUICKSLATE_PORT`        | Published port, optionally bound to an address                   | `127.0.0.1:15555`                         |
| `POSTGRES_PATH`          | Host database directory                                          | `./data/postgres`                         |
| `UPLOAD_PATH`            | Host attachment directory                                        | `./data/uploads`                          |
| `BACKUP_PATH`            | Host backup directory, suitable for a NAS or separate disk       | `./backups`                               |
| `BACKUP_WORK_PATH`       | Host directory for temporary backup files                        | `./data/backup-work`                      |
| `MAX_UPLOAD_MB`          | Per-file upload and import limit, from 1 to 500                  | `25`                                      |
| `BACKUP_INTERVAL_HOURS`  | Hours between backups (1–596)                                    | `24`                                      |
| `BACKUP_RETENTION_DAYS`  | Completed backup retention                                       | `14`                                      |
| `BACKUP_AGE_RECIPIENT`   | Optional age public key that backups are encrypted to            | empty                                     |
| `TRUST_PROXY`            | Comma-separated proxy IPs/CIDRs; required behind a proxy         | empty                                     |
| `BUGSINK_DSN`            | Optional Bugsink project DSN for server error reports            | empty                                     |
| `BUGSINK_DSN_BACKUP`     | Optional Bugsink project DSN for failed backups                  | empty                                     |
| `VITE_BUGSINK_DSN`       | Optional Bugsink project DSN for browser errors; needs a rebuild | empty                                     |
| `SENTRY_PROJECT`         | Bugsink slug of the browser project, for source maps             | empty                                     |
| `SENTRY_AUTH_TOKEN_FILE` | File with a Bugsink token that may upload source maps            | `.sentry-auth-token.disabled`             |
| `HEALTH_CHECK_TOKEN`     | Optional token (16+ characters) for detailed health answers      | empty                                     |

Outside Compose, the application also reads `DATABASE_URL`, `PORT`,
`UPLOAD_DIR`, `BACKUP_DIR`, and `NODE_ENV`. Compose and the image set these for
you. Startup stops when a required setting is missing or unsafe.

Three optional DSNs in `.env` send errors to Bugsink, one project each:
`BUGSINK_DSN` for unexpected server failures and crashes, `BUGSINK_DSN_BACKUP`
for failed backups, and `VITE_BUGSINK_DSN` for uncaught browser errors. A report
has the error type, stack, version, and environment. It leaves out error
messages, request and page contents, user data, and breadcrumbs. Expected
validation and permission errors are never sent. An empty value turns that part
off, and only production builds report.

`VITE_BUGSINK_DSN` is compiled into the browser bundle, so rebuild the image
after changing it, and anyone who opens the app can read it. For readable
browser stacks, set `SENTRY_PROJECT` and point `SENTRY_AUTH_TOKEN_FILE` at a
file holding a Bugsink token. The build then uploads its source maps and deletes
them.

## Your data

Settings → Your data imports `.md` files, a Markdown folder hierarchy, a
QuickSlate export, or a Google Keep Takeout ZIP. A Keep note brings its title,
text or checklist, labels (as tags), pinned, archived and trashed state,
timestamps, and attached images. Every import creates new notes. A Scratchpad
from an older QuickSlate export becomes an ordinary Inbox note. A ZIP export
holds plain Markdown, the attachments, and a versioned JSON manifest with note
metadata and folder relationships.

Exports are portable snapshots and do not replace disaster-recovery backups.
Server backups include revision history and account data. ZIP operations have a
250 MiB uncompressed safety limit, and an uploaded import is also capped by
`MAX_UPLOAD_MB`. For a large workspace, export individual folders or use server
backups.

Trash never expires. Notes and folders can be deleted permanently only from
Trash, after a confirmation. The one other permanent deletion is an attachment
that no note uses any more, from the note's attachment list. Clear Trash
permanently removes every trashed note and folder in one operation. Deleting a
folder moves its descendant folders and active notes to Trash, and restoring it
brings back the items deleted in that operation.

## Offline and mobile

Open QuickSlate online once to install its application cache. Notes you have
opened before stay available offline, and new notes and edits queue on the
device. A status indicator shows whether a change is still pending on the device
or the server has acknowledged it. A conflict keeps both versions as separate
notes. Attachments, changes to organisation metadata, imports, and exports need
a connection.

To install the app, use the browser's **Install app** action on Windows and
Android, or **Add to Home Screen** in Safari on iOS. Away from localhost this
needs HTTPS. Sharing text and URLs into QuickSlate works in browsers that
implement Web Share Target. Browser or OS shortcuts can take precedence over the
app's; use the command palette when that happens, or change the keys in
Settings. The defaults:

| Action                  | Shortcut          |
| ----------------------- | ----------------- |
| New note                | Alt/⌥ + N         |
| Commands and switcher   | Ctrl/Cmd + K      |
| Search every note       | /                 |
| Keyboard shortcuts      | ?                 |
| Close the tab           | Alt/⌥ + W         |
| Next or previous tab    | Alt/⌥ + PgDn/PgUp |
| Go to tab 1 to 9        | Alt/⌥ + 1…9       |
| Visual or Markdown mode | Alt/⌥ + M         |
| Pin or unpin the note   | Alt/⌥ + P         |
| Compact mode            | Ctrl/Cmd + \      |
| Settings                | Ctrl/Cmd + ,      |

## Maintenance

Migrations run in a transaction before the HTTP server starts. Back up before
updating. To update a source checkout:

```bash
git pull
docker compose build
docker compose up -d
```

The health endpoint checks PostgreSQL and answers 503 when it is down. Set
`HEALTH_CHECK_TOKEN` and send it as a bearer token to also get the version and
the database check, as described in [SECURITY.md](docs/SECURITY.md). SIGTERM
closes the HTTP listener and the database pool. Runtime files live on host bind
mounts, so replacing the container keeps notes and attachments. Backups leave
out the secrets in `.env`, so store that file securely with your deployment
configuration.

See [backup and restore](docs/BACKUP_AND_RESTORE.md),
[development](docs/DEVELOPMENT.md), [architecture](docs/ARCHITECTURE.md),
[security](docs/SECURITY.md), and
[engineering notes](docs/ENGINEERING_NOTES.md).
