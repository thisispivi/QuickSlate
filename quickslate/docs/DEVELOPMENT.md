# Development

Use Node 24 and pnpm 11.8.0. The committed lockfile provides reproducible dependency installation. The app uses a compatible TypeScript 6 release because the current typescript-eslint release does not yet support TypeScript 7.

```sh
pnpm install --frozen-lockfile
pnpm run setup
docker compose -f compose.yml -f compose.test.yml up -d postgres
```

The test override exposes PostgreSQL only on `127.0.0.1:15432`. Never use this override for production. To run the app on the host, add `DATABASE_URL=postgres://quickslate:YOUR_PASSWORD@127.0.0.1:15432/quickslate` to `.env`, matching the generated database password. `APP_URL=http://localhost:15555` matches the Vite development server. Then run `pnpm dev`. Fastify uses port 3000 and Vite proxies `/api` requests.

## Checks

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

`pnpm lint` runs ESLint, Prettier, and Knip. Knip reports unused files, exports, and dependencies; delete what it finds rather than ignoring it. `pnpm format` applies formatting. Do not bypass failed checks with disabled rules or unsafe casts.

`pnpm install` installs Git hooks with Husky. The pre-commit hook runs ESLint and Prettier on staged files through lint-staged, and the commit-msg hook enforces [Conventional Commits](https://www.conventionalcommits.org/) with commitlint, for example `fix(editor): keep pending drafts on reload`.

Integration tests require a disposable PostgreSQL database whose name ends in `_test`. Set `TEST_DATABASE_URL` and run `pnpm test:integration`. The suite recreates that database's public schema; it refuses other database names. It tests real SQL transactions, authentication, isolation, concurrency, Scratchpad conversion, revisions, and Trash semantics.

Run browser tests against an isolated deployed instance:

```sh
pnpm exec playwright install chromium
pnpm test:e2e
```

Set `E2E_URL` (default `http://localhost:15556`) and export that instance's `SETUP_TOKEN`. Optional `E2E_USERNAME` and `E2E_PASSWORD` override the test credentials. Browser tests create real notes and use first-run registration, so use a disposable workspace. Screenshots and traces are written under ignored test directories. Browser tests run against the production image in CI.

## Agent skills

Before UI work, the implementation installed and read Taste using `pnpm dlx skills add Leonxlnx/taste-skill --skill design-taste-frontend -a codex -g -y`. Ponytail was installed with `pnpm dlx skills add DietrichGebert/ponytail --skill ponytail -a codex -g -y`. Both are discoverable under the user's `.agents/skills` directory. The existing `taste-design` skill supplies the product UI rules; the current frontend Taste package explicitly focuses on marketing surfaces, so its landing-page defaults do not govern the editor.

On a new coding environment, repeat the commands if those skills are absent. The authoritative project rules remain in `AGENTS.md` and `CODING_GUIDELINES.md`. User requirements override skill defaults, including the ban on Ponytail source comments.
