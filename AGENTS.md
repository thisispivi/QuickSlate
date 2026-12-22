# Agent instructions

Read [CODING_GUIDELINES.md](./CODING_GUIDELINES.md) and
[apps/quickslate/docs/ARCHITECTURE.md](./apps/quickslate/docs/ARCHITECTURE.md)
before changing code. They are canonical; update them when behaviour changes.
Existing deviations are not precedent.

This file holds the workflow rules. `CLAUDE.md`, `apps/quickslate/AGENTS.md`,
and `.github/copilot-instructions.md` are thin adapters; do not copy rules into
them.

## Repository layout

- `apps/quickslate/` holds the application and its tooling. Run `pnpm` commands
  from the repository root; run `docker compose` from `apps/quickslate/`, where
  `compose.yml` and `.env` live.
- `.claude/skills/` holds step-by-step workflows: `check` (definition of done)
  and `fix-vulnerabilities`.

## Required verification

From the repository root: `pnpm lint`, `pnpm typecheck`, `pnpm test`,
`pnpm build`, and the integration and end-to-end checks the change affects
(`pnpm test:integration`, `pnpm test:e2e`). Inspect affected screens at desktop
and mobile widths in both themes.

## Repository rules

- Prioritise data safety, simplicity, correctness, and fast capture. Prefer the
  standard library and add nothing that is not needed yet.
- Never add Ponytail annotations or explanatory inline comments to source files.
  Document meaningful architectural limitations in
  `apps/quickslate/docs/ENGINEERING_NOTES.md`.
- New UI follows the app's own style (the semantic tokens in
  `apps/quickslate/src/styles.css`) unless the task says otherwise. A design
  borrowed from another project lends its layout, not its look.
- Use the installed Taste skills for design and visual review.
- Do not commit secrets, runtime data, build output, or test artefacts. Use pnpm
  consistently.

## Versioning and releases

`apps/quickslate/package.json` holds the version, and it is what triggers a
release. When CI passes on `main` and that version has no tag yet, the Release
workflow tags it and publishes the GitHub release with generated notes. Nobody
releases by hand, and nothing is committed back to `main`.

Every change that reaches `main` bumps the version in the same pull request,
following [Semantic Versioning](https://semver.org/):

| Bump  | When                                                                           | Commit type                                  |
| ----- | ------------------------------------------------------------------------------ | -------------------------------------------- |
| major | Breaking: removed or renamed behavior, config, API, or data users must migrate | `feat!:` or a `BREAKING CHANGE:` footer      |
| minor | A new user-visible feature                                                     | `feat:`                                      |
| patch | A fix, performance work, refactor, or dependency update                        | `fix:`, `perf:`, `refactor:`, `chore(deps):` |
| none  | Docs, tests, CI, or agent configuration only                                   | `docs:`, `test:`, `ci:`, `chore:`            |

- Compare against the last tag (`git describe --tags --abbrev=0`) and pick the
  highest bump the change needs. Bump once per pull request.
- Never create tags, GitHub releases, or changelog entries yourself.
- The pull request title is the release note. The "Version bump" check fails
  when code changes without a bump, unless the title type is `docs`, `test`,
  `ci`, `style`, `build`, or `chore` (but not `chore(deps)`).

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org/). Name
  branches `<type>/<short-description>`.
- The repository owner is the only author. Never add `Co-Authored-By` trailers,
  "Generated with" lines, or any other attribution to commits or pull requests.
- Do not bypass git hooks or CI checks.

## Security

Dependabot alerts and security updates are on. To triage and fix them, use the
`fix-vulnerabilities` skill in `.claude/skills/fix-vulnerabilities/`.
