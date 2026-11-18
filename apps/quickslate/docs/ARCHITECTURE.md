# Architecture

QuickSlate is one application: Vite builds a React browser client; Fastify serves its static files and a same-origin REST API. PostgreSQL is the authority for accounts, sessions, notes, folders, tags, revisions, and attachment metadata. The database is accessible only on the Compose network. SQL migrations run under a database advisory lock before HTTP startup.

Markdown is the portable editor representation. MDXEditor supplies visual editing; a source textarea preserves arbitrary Markdown. The UI loads full bodies only for opened notes. List and full-text search requests are bounded. PostgreSQL indexes note text; folder and tag filters remain metadata. The sidebar shows how many active notes each folder holds directly, excluding archived and trashed notes; the counts arrive with the bootstrap, which the client refetches after each completed sync and during background refreshes.

The visual and Markdown editors use the available panel width. Visual-editor tables are compact and rounded. Columns fit their content between a narrow minimum and a readable maximum, wrap longer cell text, and scroll horizontally within the editor when they exceed that space. The Markdown source remains unchanged and portable. Fenced code blocks tagged `mermaid` keep their editable source and show the diagram beneath it, rendered in the browser by Mermaid with the current theme tokens.

A note exports from the browser as Markdown, HTML, PDF or Word, always in the light theme. Marked turns the Markdown into HTML with raw HTML escaped, as in the editor; Mermaid blocks become SVG and attachments are embedded as data URLs. The HTML file carries its own stylesheet built from the light theme tokens. PDF prints that page from a hidden frame through the browser's print dialog, and Word converts the same HTML and stylesheet with `docx/html`.

Trash retains notes and folders until explicit permanent deletion. Clear Trash deletes an account's trashed notes and folders in one transaction, preserving active content and other accounts' data.

IndexedDB stores opened notes and pending changes per account. An immediate localStorage recovery journal closes the asynchronous IndexedDB write window. Server saves use optimistic versions and a stable mutation ID. The server preserves conflicting submissions as separate notes and revisions. Clients reconcile acknowledgements against the exact draft sent, retaining edits made during a request. Web Locks serialise synchronisation across tabs, and server versions are the last check between devices.

Authentication is local and registration closes after the first account. Initial setup requires the operator's one-time setup token. Passwords use Argon2id. Sessions are random HttpOnly cookies, and the server stores only their hashes. Unsafe methods require an exact configured origin and a custom header. Each query enforces account ownership.

Uploads use random UUID filenames in a persistent directory. Metadata retains original names, detected content type, length, and SHA-256. Files are served only through authorised routes. A file can be deleted permanently once no note's current text refers to it. Only PNG, JPEG, GIF, WebP, and AVIF render inline; every other file, including SVG, downloads as an attachment.

Backups take an exclusive advisory lock while mutation transactions take its shared counterpart. This keeps a database dump and uploaded files consistent. A compressed archive, manifest, and checksum are completed before retention runs. The backup directory is a host bind mount. Restore verifies integrity and requires an explicit destructive confirmation; it is run with the app stopped.

An optional Bugsink DSN enables server error reporting through the Sentry-compatible SDK. Only unexpected request and startup failures are sent, with error type, stack location, and request ID. Error messages and request or user data are excluded. Without a DSN, the application has no external error reporting dependency at runtime.
