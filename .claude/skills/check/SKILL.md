---
name: check
description: Run QuickSlate's definition of done and diagnose failures. Use before reporting any code, config, or docs change as finished, when asked to "run the checks", "verify", or "make CI pass", and whenever lint, typecheck, unit, integration, build, or end-to-end results need explaining.
---

# QuickSlate checks

The definition of done is the `checks` job in `.github/workflows/ci.yml`, plus the `browser-and-container` job when a change affects the UI, Docker image, Compose files, or backups. `apps/quickslate/AGENTS.md` and `apps/quickslate/docs/DEVELOPMENT.md` describe the same commands.

## Run order

Run every command from the repository root, in this order, with the committed lockfile. Do not run `pnpm install` without `--frozen-lockfile`, and do not update dependencies to make a check pass.

| Step | Command                 | Needs                                                                                               |
| ---- | ----------------------- | --------------------------------------------------------------------------------------------------- |
| 1    | `pnpm lint`             | ESLint, then `prettier --check .`, then Knip; stops at the first failure                            |
| 2    | `pnpm typecheck`        | `tsc --noEmit` over `src`, `scripts/**/*.ts`, `tests`, root `*.ts`                                  |
| 3    | `pnpm test`             | Vitest unit tests in `tests/unit`                                                                   |
| 4    | `pnpm test:integration` | `TEST_DATABASE_URL` pointing at a disposable database whose name ends in `_test`                    |
| 5    | `pnpm build`            | Vite client to `dist/client`, then `tsc -p tsconfig.server.json` to `dist/server`                   |
| 6    | `pnpm test:e2e`         | A running disposable instance at `E2E_URL` (default `http://localhost:15556`) and its `SETUP_TOKEN` |

Record each exit code and the unit test count. Compare against the previous run or the baseline you took before changing anything; a lower test count is a regression even when everything passes.

## Security scans while CI is paused

The CI and Release workflows are disabled until Actions minutes return, so the `security` job does not run. Before merging, run its two scans from the repository root with Docker, and treat any finding as a failed check:

```sh
docker run --rm -v "$PWD:/repo:ro" zricethezav/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f git /repo --redact
```

```sh
docker run --rm -v "$PWD:/src" -w /src semgrep/semgrep:1.187.0@sha256:0c8dfa7aa1ca8c50233ec9110e8cd88d139dedd603d56507493f74c6f4b3e062 semgrep scan --metrics=off --error --config p/typescript --config p/nodejsscan --config p/owasp-top-ten --config p/react --config p/github-actions --config p/dockerfile --exclude-rule ajinabraham.njsscan.xss.xss_node.express_xss --exclude-rule javascript.express.security.audit.xss.direct-response-write.direct-response-write --exclude-rule dockerfile.security.missing-user.missing-user --exclude-rule dockerfile.security.missing-user-entrypoint.missing-user-entrypoint --exclude-rule yaml.github-actions.security.workflow-run-target-code-checkout.workflow-run-target-code-checkout apps/quickslate/src apps/quickslate/scripts .github
```

Keep these in step with the `security` job in `.github/workflows/ci.yml`. When minutes return, re-enable the CI and Release workflows, restore the three required checks on the `main` ruleset, and drop this section.

## Hard rules

- Never claim a check passed unless you ran it and read the output.
- `pnpm test:integration` without `TEST_DATABASE_URL` reports the suite as skipped and exits 0. That is not a pass; report it as not run.
- The integration suite runs `DROP SCHEMA public CASCADE` on `TEST_DATABASE_URL`. Never point it at a database you care about. `tests/integration/api.test.ts` refuses names that do not end in `_test`; do not weaken that guard.
- End-to-end tests register the first account and create real notes. Use only a throwaway instance, never one holding real data.
- Do not run `restore.js`, `docker compose down -v`, or anything touching `data/`, `backups/`, or `.verification/` as part of checking.
- Do not disable rules, add Knip ignores, use `any`, or edit CI to get green. `CODING_GUIDELINES.md` requires Knip to report nothing.

## Integration database

`docs/DEVELOPMENT.md` starts PostgreSQL with `docker compose -f compose.yml -f compose.test.yml up -d postgres`, which publishes it on `127.0.0.1:15432`. That command uses the default Compose project (`name: quickslate`) and `POSTGRES_PATH` (default `./data/postgres`), the same ones a real deployment in this directory uses. Before running it, ask whether this checkout holds real data. If it does, stop and agree a separate project name (`-p`) and `POSTGRES_PATH` with the user rather than starting the default stack.

Then create a `quickslate_test` database in that server and set `TEST_DATABASE_URL=postgres://quickslate:<password>@127.0.0.1:15432/quickslate_test`. Do not print the password; read it into the variable without echoing it. CI uses its own `postgres:19-alpine` service instead.

## End-to-end and container

CI does this on Linux: `pnpm exec playwright install --with-deps chromium`, `pnpm run setup`, `docker compose up -d --build --wait`, then runs `pnpm test:e2e` with `E2E_URL=http://localhost:15555` and `.env` exported, then `docker compose run --rm backup node dist/server/scripts/backup.js`. Locally, only do this against a separate Compose project with empty data paths; the default project mounts `./data` and `./backups`.

## Diagnosing failures

Decide first whether the failure is the code or the environment.

Environment failures seen in this repository:

- **Prettier reports most files, ESLint passes.** The working tree has CRLF line endings. On Windows with `core.autocrlf=true`, check with `git ls-files --eol | grep w/crlf` in Git Bash. The root `.gitattributes` forces LF; a checkout made before that rule may still hold CRLF files. Convert only those working copies to LF, then confirm `git diff` shows no content change. Do not run `pnpm format`, which would rewrite every file.
- **Knip reports `lint-staged` as an unused devDependency and an unlisted binary.** Same cause: `.husky/pre-commit` has a CRLF ending, so Knip reads the binary name as `lint-staged\r`.
- **Docker commands fail to reach `dockerDesktopLinuxEngine`.** Docker Desktop is not running. Integration and end-to-end checks cannot run; report them as not run.
- **`pnpm` prints `Packages: +N -M` before a script runs.** The global pnpm differs from `packageManager` in `package.json` and pnpm is reconciling `node_modules`. The lockfile is not modified; confirm with `git status`.

Code failures:

- **ESLint:** fix the code. `consistent-type-imports` and the React hooks rules are errors by design (`eslint.config.js`).
- **Prettier:** run `pnpm exec prettier --write <changed files>` on the files you touched, not the whole tree.
- **Knip:** delete the unused export, file, or dependency. Entries are configured in `knip.json`.
- **Typecheck:** `noUncheckedIndexedAccess` and `noUnusedParameters` are on. Narrow with checks or Zod, not casts.
- **Unit tests:** read the failing assertion. Tests in `tests/unit` cover data-safety contracts; a failing one usually means behaviour changed, not that the test is wrong.
- **Build:** a server-only failure in step 5 usually comes from `tsconfig.server.json` using `NodeNext`, which needs explicit `.js` extensions in relative imports under `src/server`, `src/shared`, and `scripts`.

Anything else: read the full log and investigate before changing code. Report unexplained failures instead of guessing.

## Finishing

Rerun from the first failing step after a fix, then the remaining steps. Report each command with its result, the unit test count against the baseline, and every check you could not run with the reason.
