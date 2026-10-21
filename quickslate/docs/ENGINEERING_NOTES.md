# Engineering notes

## Deliberate boundaries

This is a single local-account workspace, with account-scoped storage for isolation. Public registration closes after setup. There is no sharing, collaborative editing, CRDT, or required external service.

Raw SQL through `pg` keeps transactions and PostgreSQL full-text search explicit. Shared Zod contracts type the client boundaries; database constraints enforce relationships. A second ORM layer would not simplify these queries.

The rich editor loads lazily. Its maintained Markdown editor and CodeMirror language support account for most frontend bytes; the application shell loads separately. Static assets are cached for offline operation. Mermaid loads only when a note contains a diagram, but its chunks are precached with the other static assets so diagrams render offline; this adds several megabytes to the first offline download. A bounded 250 MiB ZIP workflow is appropriate for small self-hosted workspaces; use server backups for larger datasets.

Images that share a Markdown paragraph render as one row in the visual editor; images separated by a blank line stack. Attaching several images at once places them in one paragraph. This is plain Markdown, so other renderers show them inline side by side when they fit. There is no custom gallery syntax.

Images linked by URL load directly from their host rather than through a server proxy. A proxy would hide the viewer's address but make the server fetch arbitrary URLs. Remote images are not cached for offline use and disappear if their host removes them; upload a copy to keep one.

PDF export uses the browser's print dialog rather than a PDF library, which keeps text selectable and vector diagrams sharp at no bundle cost; the user picks Save as PDF. Word export embeds remote images only when their host allows cross-origin reads and leaves the others out, and converts WebP and AVIF to PNG because Word cannot show them. Diagrams in Word are SVG with a PNG fallback, drawn with SVG text labels so they can be rasterised.

The note list refreshes every 20 seconds in the background. Only a change of view, filter or search shows the loading state or clears the list on failure, so background refreshes never replace visible content.

Bugsink reporting is optional and server-side. It captures unexpected request and startup failures with stack locations but strips messages and request data because note content or credentials can surface in exception text. Browser errors and the separate backup worker are not sent; extending coverage requires similarly strict redaction at those boundaries.

Google Keep Takeout archives are read as one JSON document per note beside its attachment files. Keep colours, note ordering and sharing data have no QuickSlate equivalent and are dropped; everything else becomes an ordinary note.

Attachment references are retained across revisions and shared note copies, so removing an image from a note does not delete its file. The note's attachment list marks files its current text no longer uses and offers permanent deletion. The server refuses while any note's current text, including notes in Trash, still refers to the file; earlier revisions that showed it lose it, which the confirmation states. Metadata is deleted in a transaction, then the file is unlinked while the backup lock is held in shared mode, so a backup never copies a half-deleted upload. Permanently deleting a note or clearing Trash removes, in the same way, the files no remaining note links to, and the idempotency records that hold copies of the deleted notes. Files orphaned by earlier releases stay on disk until removed by hand. There is no automatic Trash cleanup.

## Design direction

Initial pass: quiet neutral surfaces, restrained green state indicators, native system sans-serif type, compact support panels, and one dominant editor. Density is concentrated in navigation and the formatting toolbar. Mobile shows either the note list or the editor, with a 44px touch target policy and a capture action in the bottom navigation. Motion is limited to short state transitions and disabled for reduced motion.

The MDXEditor stylesheet is imported into the lowest `vendor` cascade layer so the application's semantic tokens override it in both themes. The editor also receives MDXEditor's `dark-theme` class, which reaches its portalled popups. MDXEditor hard-codes a light CodeMirror theme whose injected styles are unlayered, so code blocks use Lezer's class highlighter with `--code-*` tokens in unlayered rules at the end of the stylesheet; theme changes then apply without recreating editors. A CodeMirror view plugin places the copy button in MDXEditor's code block toolbar. Keyboard hints are written with `Ctrl` and shown as `⌘` on Apple platforms.

Dialogs use the native modal `<dialog>`. React's `autoFocus` runs before `showModal()` and cannot focus anything inside a closed dialog, so the initial focus target inside a dialog is marked with `data-autofocus` instead; without one the browser focuses the first focusable control. The dialog remembers the element that had focus when it rendered and returns focus there when it unmounts, because React removes the element before the browser's own restoration can run.

Dropdowns use Radix Select, already present through MDXEditor, so their menus follow the theme tokens in every browser; native select popups cannot be styled consistently. The menu renders inside the open modal dialog to stay in the top layer. Folder choices are listed depth-first and indented like the sidebar. MDXEditor's block type and code language menus share the same styles. Language options show round flags from `circle-flags`, bundled locally.

The logo in `public/icon.svg` is a Q whose tail is a pencil, with an S inside its bowl, on the dark text colour. The app shows the same file in the sidebar, sign-in and loading screens. The PNG app icons are full-bleed renders of it with the mark inside the maskable safe zone.

Taste's product UI principles govern the implementation. Marketing-page requirements such as hero imagery, AIDA sections, and display typography are inapplicable to this editing application. The interface has no sample notes or fabricated activity in a new workspace.
