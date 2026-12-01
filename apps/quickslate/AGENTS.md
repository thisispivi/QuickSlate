# Application guidance

Read [`../../AGENTS.md`](../../AGENTS.md), [coding guidelines](../../CODING_GUIDELINES.md), and [architecture](docs/ARCHITECTURE.md) before implementation. These are canonical; update them when behaviour changes.

Use `pnpm`. Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and the appropriate integration/end-to-end checks. Inspect affected screens at desktop and mobile widths in both themes.

Use the `design-taste-frontend` (or `gpt-taste` for Codex) and `ponytail` skills when available. The product brief takes precedence over skill defaults: no source annotations, no unnecessary dependencies, no marketing layout, no decorative dashboard. Native CSS supplies modest motion and respects reduced motion.
