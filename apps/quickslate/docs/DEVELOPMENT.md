# Development

Use Node 24 and pnpm 12.21.0. The committed lockfile provides reproducible
dependency installation. The app uses a compatible TypeScript 6 release because
the current typescript-eslint release does not yet support TypeScript 7.

```bash
pnpm install --frozen-lockfile
pnpm run setup
docker compose -f docker-compose.yml -f docker-compose.test.yml up -d postgres
```

The test override exposes PostgreSQL only on `127.0.0.1:15432`. Never use this
override for production. It uses the same Compose project and `POSTGRES_PATH` as
a deployed instance in this directory, so on a machine that also runs your real
QuickSlate, use a separate checkout or set a different `-p` project name and
`POSTGRES_PATH`. To run the app on the host, add
`DATABASE_URL=postgres://quickslate:YOUR_PASSWORD@127.0.0.1:15432/quickslate` to
`.env`, matching the generated database password.
`APP_URL=http://localhost:15555` matches the Vite development server. The
generated `QUICKSLATE_PORT=127.0.0.1:15555` publishes the Compose app on
loopback only; set `QUICKSLATE_PORT=15555` to reach it from other machines when
no reverse proxy runs on the host. Then run `pnpm dev`. Fastify uses port 3000
and Vite proxies `/api` requests.

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

The [`check` skill](../../../.claude/skills/check/SKILL.md) lists the full
order, including integration and browser tests, and how to tell code failures
from environment ones. `pnpm lint` runs ESLint, Prettier, and Knip. Knip reports
unused files, exports, and dependencies; delete what it finds rather than
ignoring it. `pnpm format` applies formatting. Do not bypass failed checks with
disabled rules or unsafe casts.

`pnpm install` installs Git hooks with Husky. The pre-commit hook runs ESLint
and Prettier on staged files through lint-staged, and the commit-msg hook
enforces [Conventional Commits](https://www.conventionalcommits.org/) with
commitlint, for example `fix(editor): keep pending drafts on reload`.

Integration tests require a disposable PostgreSQL database whose name ends in
`_test`. Set `TEST_DATABASE_URL` and run `pnpm test:integration`. The suite
recreates that database's public schema; it refuses other database names. It
tests real SQL transactions, authentication, isolation, concurrency, Scratchpad
conversion, revisions, and Trash semantics.

Run browser tests against an isolated deployed instance:

```bash
pnpm exec playwright install chromium
pnpm test:e2e
```

Set `E2E_URL` (default `http://localhost:15556`) and export that instance's
`SETUP_TOKEN`. Optional `E2E_USERNAME` and `E2E_PASSWORD` override the test
credentials. Browser tests create real notes and use first-run registration, so
use a disposable workspace. Screenshots and traces are written under ignored
test directories. Browser tests run against the production image in CI.

## Agent skills

Install the Taste and Ponytail skills for the coding agents in use:

```bash
npx skills add Leonxlnx/taste-skill --skill design-taste-frontend gpt-taste -a claude-code codex -g
npx skills add DietrichGebert/ponytail --skill ponytail -a claude-code codex -g
```

The repository's `.claude/settings.json` also enables the Trail of Bits
`insecure-defaults` and `differential-review` plugins for Claude Code; a new
session picks them up.

Taste targets marketing pages, so apply only its product-relevant rules here:
audit before changing, one accent, one radius scale, plain copy without em
dashes, complete empty, loading, and error states, both themes, reduced motion,
and mobile. The authoritative project rules remain in `AGENTS.md` and
`CODING_GUIDELINES.md`. User requirements override skill defaults, including the
ban on Ponytail source comments.

For a registry install, follow the
[GHCR guide](../../../README.md#install-from-ghcr).

## Maintaining registry releases

Use Arcane's digest checks on `latest` and open release notes from the GitHub
source label.

After CI passes on main, Release publishes both architectures and attaches the
install files from the tagged commit. Actions needs write access to contents and
packages. Grant the repository write access to any existing package. For
anonymous pulls, make the package public in GitHub Package settings.

If publishing stops partway through, rerun **all jobs** on the original Release
run. The same tag must still point to that commit. The workflow skips existing
files and reuses a published commit image.
