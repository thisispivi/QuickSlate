# QuickSlate demo

The [live demo](https://demo.quickslate.pivi.dev/) uses the React application with a browser-local API implemented by a service worker. The fictional workspace is seeded on first use and mutations and attachments are stored in IndexedDB. Each browser has an independent workspace. Clear the site's browser data to start fresh. Export a copy before clearing data.

The demo provides notes, Markdown and visual editing, folders, tags, search, revisions, trash, attachments, imports and exports. Account administration and scheduled server backups are documented in the settings as self-hosting features.

Build and preview from the repository root:

```sh
pnpm demo:build
pnpm demo:preview
```

Open <http://localhost:15557>. Service workers require HTTPS or localhost. The deployable static files are in `apps/quickslate/dist/demo`. Enable GitHub Pages with GitHub Actions as the publishing source and set `demo.quickslate.pivi.dev` as the custom domain. Configure a DNS CNAME from that hostname to `thisispivi.github.io`. Release CI builds and deploys the demo from the successful main commit.
