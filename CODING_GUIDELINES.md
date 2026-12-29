# Coding guidelines

## Structure and naming

Use strict TypeScript, including unchecked indexed access and unused-symbol
checks. Use `unknown` at boundaries and Zod to narrow it; never use `any` or
suppress type errors. Use camelCase for values, PascalCase for components and
types, and kebab-case for files. Keep browser features together in
`src/features`, shared contracts in `src/shared`, server routes in `src/server`,
and deployment scripts in `scripts`.

Use explicit relative imports and type-only imports. Components own transient UI
state; the offline store owns persisted drafts. Split components by meaningful
responsibility, not arbitrary line count. Prefer small functions, early returns,
plain objects, and native APIs. No generic repositories, service proxies, or
dependency injection framework.

## Boundaries and persistence

Validate environment variables, API requests, imported archives, and browser
persistence. REST responses have predictable error codes and never contain stack
traces. All data access must be scoped to the authenticated user. Parameterise
SQL. Use transactions, foreign keys, unique constraints, migration versioning,
and optimistic note versions. Never silently replace conflicting content.
Preserve revisions before content replacement: autosaves keep at most one
revision per note per session every 10 minutes, while restores, server-side
rewrites and conflicts always keep one. Trash has no expiration.

Local edits must be durable before sending network requests. A failed request
must leave the draft queued. A response for an older draft must never erase
newer typing. Continue a recovered draft after reload and keep live tabs'
edits independent. Changing editor mode must not discard unsupported Markdown.
Permanent deletion of notes and folders is restricted to Trash; the only other
permanent deletion is an attachment no note still uses. Both require explicit
confirmation.

## UI and accessibility

Use semantic HTML, labelled controls, native modal dialogs with focus
restoration, visible focus, keyboard alternatives to dragging, and 44px touch
targets on mobile. Keep the editor dominant. Use semantic CSS tokens for
system/light/dark themes. Respect reduced motion. All application strings belong
in typed locale dictionaries; dates and numbers use `Intl`. Keep English and
Italian keys aligned. Do not require metadata before capture.

## Security, errors, and logging

Use Argon2id for passwords, random opaque sessions stored as hashes, HttpOnly
cookies, exact-origin mutation checks, and rate limits. Never trust forwarded
headers without configured proxy trust. Use safe generated attachment filenames
and explicit download headers. No external assets or telemetry; optional Bugsink
error reporting is the only outbound integration. Log structured operational
events, never passwords, tokens, cookies, note bodies, or raw request payloads.
User errors should explain recovery without exposing implementation details.
When a list fails to load, offer a retry and keep locally available rows visible.

## Comments and documentation

No explanatory inline comments, comments between statements, commented-out code,
TODOs, or Ponytail source annotations. TSDoc belongs immediately on genuinely
non-obvious exported contracts, with constraints, errors, and side effects. Do
not restate obvious types. Generated files may retain required comments. Record
meaningful engineering decisions in Markdown.

## Dependencies and review

Apply Ponytail: check existing code, standard library, native platform, and
current dependencies before adding anything. Use maintained libraries for
difficult domains such as rich editing, cryptography, and database access. Keep
one package manager and a committed lockfile. Remove experiments and unused
dependencies; Knip must report nothing. Commit messages follow Conventional
Commits. Simplicity means minimal complexity, not compressed code or omitted
requirements.

Test data safety, permissions, conflicts, restore, and meaningful user
workflows. Run lint, formatting, typecheck, tests, and build continuously.
Integration tests use real PostgreSQL; end-to-end tests use Playwright. Review
error paths, mobile layout, localisation, accessibility, dead code, and security
before completion. Never claim an unexecuted check passed.
