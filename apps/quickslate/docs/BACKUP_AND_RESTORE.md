# Backup and restore

Run the commands on this page from the repository root.

Compose runs a backup scheduler using the same application image. It backs up on
startup, then every 24 hours by default, and keeps archives for 14 days. Set
`BACKUP_INTERVAL_HOURS` to a whole number from 1 to 596. Larger values overflow
the scheduler timer and prevent startup. `BACKUP_RETENTION_DAYS` controls
retention. Retention never touches Trash. The worker waits up to ten minutes for
active writes such as imports. After a failure it retries in 15 minutes. After a
success it waits the configured interval. Scheduled runs never overlap.

The snapshot is assembled in `BACKUP_WORK_PATH` (default `./data/backup-work`),
next to the database and uploads. The worker writes the archive, checksum and
status in `BACKUP_PATH` with a `.partial` suffix until each is complete. It
removes partial files on failure. At startup the scheduler removes leftover
working folders and partial backup files from interrupted runs. The worker sets
ownership and restores owner read, write and search permissions on the working
directory only. The mount must support these changes. The working folder needs
free space for one dump and one copy of the uploads.

Set `BACKUP_PATH` to a directory on another disk or a mounted NAS so a failure
of the application disk does not take the backups with it. Backups on the same
disk protect against application mistakes but cannot recover a failed disk. Copy
completed archives and their `.sha256` files to your independent backup system.

## Create a backup

```bash
docker compose run --rm backup node dist/server/scripts/backup.js
```

The backup takes a PostgreSQL advisory lock shared with all note mutations. It
holds the lock only while it writes a custom-format database dump and copies
attachment storage, so saves wait seconds, not the whole run. It then writes a
versioned manifest, compresses the snapshot, and produces a SHA-256 sidecar. It
publishes the archive and checksum before deleting expired complete archives.
Partial or failed runs do not trigger retention cleanup. A failed run logs
`{"event":"backup_failed","step":…,"code":…}` with the step that failed
(`pg_dump`, `copy_uploads`, `tar`, `encrypt`, …) and an exit or system error
code such as `ENOSPC`, never error text. The Settings screen shows the latest
completed backup. Archives, checksums, and the status file are readable only by
the container user (mode `0600`); read them on the host as root or that user
(UID 10001).

Archives contain `database.dump`, `manifest.json`, and `uploads/`. No plaintext
account passwords or `.env` secrets are included; the database does contain
password hashes and session hashes and should be treated as private.

## Encrypt backups

To encrypt archives before they reach the backup disk, create an
[age](https://age-encryption.org) key pair on a machine you trust and keep the
identity file away from the server and its backups:

```bash
age-keygen -o quickslate-backup.key
```

Set `BACKUP_AGE_RECIPIENT` in `.env` to the public key it prints. Current age
releases create a post-quantum hybrid key (`age1pq1…`); a classic X25519 key
from `age-keygen -pq=false` (`age1…`) works too. Restart the backup service
after the change. Archives are then named `quickslate-TIMESTAMP.tar.gz.age`,
hold no readable `database.dump`, and the `.sha256` sidecar covers the encrypted
file. The server only ever holds the public key, so it cannot read its own
backups; losing the identity file makes every encrypted archive unrecoverable.
An empty `BACKUP_AGE_RECIPIENT` keeps archives unencrypted.

## Restore

Restoration replaces the destination database. Keep a fresh backup of the
destination first. Stop the app and scheduler, while leaving PostgreSQL running:

```bash
docker compose stop app backup
docker compose run --rm --no-deps backup node dist/server/scripts/restore.js /backups/quickslate-TIMESTAMP.tar.gz --confirm-restore
docker compose up -d
```

For an encrypted archive, mount the identity file read-only for that one run and
pass it with `--identity`:

```bash
docker compose run --rm --no-deps -v /secure/path/quickslate-backup.key:/run/identity:ro backup node dist/server/scripts/restore.js /backups/quickslate-TIMESTAMP.tar.gz.age --identity /run/identity --confirm-restore
```

Without `--identity`, or with the wrong identity, the restore stops before
touching any data. Replace the archive name with an actual file in your backup
directory. The sidecar must be next to it. Without `--confirm-restore`, the tool
refuses to change data. It checks the checksum, archive paths, entry types, and
manifest before restoration; links and other non-regular entries are rejected.
PostgreSQL restore runs in one transaction. Every device must sign in again with
the password in effect when the backup was made. If you changed that password
after a theft or suspected compromise, change it again before reopening access
to the server.

Uploaded files use immutable UUID names. Restore compares each existing file
with the verified archive using SHA-256 and replaces a damaged copy by renaming
a completed file into place. The `repaired` count in `restore_completed`
excludes missing files copied from the archive. Extra files remain untouched.

For a new host: copy the repository or build image, create a new `.env` with the
correct origin and new database password, copy the archive and checksum into
`BACKUP_PATH`, start only PostgreSQL (`docker compose up -d postgres`), run the
restore command above, and start the remaining services. Account credentials
come from the restored database, not the new setup token.

## Upgrading from 1.x to 2.0 (PostgreSQL 18 to 19)

Version 2.0 runs PostgreSQL 19, which cannot open a PostgreSQL 18 data
directory. The PostgreSQL 19 container refuses to start while the old cluster is
still inside `POSTGRES_PATH` (default `./data/postgres`), so move it aside and
carry your data over with a backup and a restore:

1. On 1.x, create a backup with the command above and check that the archive and
   its `.sha256` file are in `BACKUP_PATH`.
2. Stop everything with `docker compose down`, update the repository to 2.0, and
   rebuild with `docker compose build`.
3. Rename the folder `POSTGRES_PATH` points to, for example `./data/postgres` to
   `./data/postgres-18`, and leave `POSTGRES_PATH` unchanged so the new server
   starts in an empty folder.
4. Start only the new database: `docker compose up -d postgres`.
5. Restore the archive from step 1 with the restore command above.
6. Start the remaining services with `docker compose up -d`, sign in, and check
   your notes and attachments.
7. Once you are satisfied, delete the renamed folder from step 3.

To start over without your data, skip the backup and restore: run
`docker compose down`, update, delete or rename the `POSTGRES_PATH` folder, run
`docker compose up -d --build`, and create the account again with `SETUP_TOKEN`.

After recovery, sign in, open notes and attachments, inspect revision history,
and create a fresh backup. Test recovery periodically using a separate Compose
project and empty data paths. Do not test destructive restoration against your
only copy.

## Database ownership

A new Compose database gives the application and backup worker ownership of only
the QuickSlate database. The administrator has no password and uses the
container's local socket. Initialization runs only on an empty data directory.

For an existing installation, stop writes and take a final verified backup
before stopping the stack. Keep the old database directory intact. Set
`POSTGRES_PATH` to a new empty directory, start only PostgreSQL, then use the
restore procedure above with that backup. Check that
`docker compose exec postgres psql -U quickslate -c 'SELECT rolsuper FROM pg_roles WHERE rolname=current_user'`
returns `f`. Start the stack and verify notes and uploads before resuming edits.
To roll back before accepting writes, stop the stack and restore the old path.
