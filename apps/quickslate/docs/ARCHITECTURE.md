# Architecture

QuickSlate is one application: Vite builds a React browser client; Fastify
serves its static files and a same-origin REST API. PostgreSQL is the authority
for accounts, sessions, notes, folders, tags, revisions, and attachment
metadata. The database is accessible only on the Compose network. SQL migrations
run under a database advisory lock before HTTP startup. Both Compose files allow
PostgreSQL two minutes to initialise before counting failed health checks.

The Node 26 build writes gzip and Brotli copies of JavaScript, CSS and SVG.
Fastify negotiates these for static files only. Fingerprinted assets are
immutable for one year. Other files and navigation responses revalidate, and
missing assets return 404.

The separate GitHub Pages demo build uses the same browser client and a service
worker implementing the workspace REST contract with IndexedDB. Fictional seed
data, mutations and attachment blobs stay in each browser. Server account and
backup administration are explained in the demo settings. The normal build
retains its Fastify API and authentication. See the
[demo deployment guide](../../../docs/SHOWCASE.md).

The About settings panel bundles the author portrait with the app, including the
same-origin offline assets used by both builds.

`src/app.tsx` only loads the session and composes the workspace. Its state lives
in hooks with one job each: the open note (`use-open-note.ts`), tabs and the
side note (`use-workspace-tabs.ts`), folders, tags and the tree cache
(`use-organisation.ts`), note and bulk actions (`use-note-actions.ts`), the
address bar and startup (`use-url-sync.ts`), and the compact-mode and phone
drawer (`use-drawer.ts`).

The mobile navigation drawer fills the viewport up to 600px wide, reserves the
safe areas and has an explicit close button. Wider tablets retain an overlay
drawer with a tappable backdrop.

On mobile, `use-mobile-viewport.ts` sizes the workspace to the visible viewport
above the on-screen keyboard without overriding pinch zoom. The note body
scrolls between the fixed editor heading and footer, and focus, selection
changes and typing keep the caret in view in both editor modes. The browser's
theme colour follows the active theme.

Markdown is the portable editor representation. MDXEditor supplies visual
editing; a source textarea preserves arbitrary Markdown. The UI loads full
bodies only for opened notes. List and full-text search requests are bounded.
PostgreSQL indexes titles and the first 65,536 characters of each body. Search
checks the remainder literally with an overlap for words spanning the index
boundary. A server error on one save leaves it queued while other notes sync.
Folder and tag filters remain metadata. A search query covers every note outside
the Archive and Trash, whatever view is open; from a folder or tag the user can
limit it to that folder, subfolders included, or that tag. `visible-notes.ts`
applies the same rule to local drafts so offline results match. The note list
shows the year for dates outside the current local year. The sidebar shows how
many active notes each folder holds directly, excluding archived and trashed
notes; the counts arrive with the bootstrap, which the client refetches after
each completed sync and during background refreshes.

The visual and Markdown editors use the available panel width. Visual-editor
formatting controls fit in a single horizontally scrollable row on mobile, with
scroll shadows at the edges and 44px touch targets. Long tag names truncate
inside their chips so the editor never needs to scroll sideways. Visual-editor
tables are compact and rounded. Columns fit their content between a narrow
minimum and a readable maximum, wrap longer cell text, and scroll horizontally
within the editor when they exceed that space. The Markdown source remains
unchanged and portable. Fenced code blocks tagged `mermaid` keep their editable
source and show the diagram beneath it, rendered in the browser by Mermaid with
the current theme tokens.

Server ZIP imports feed the decoder 4 KiB at a time and check actual output
against a 250 MiB total before retaining each chunk. Keep imports store one copy
of each referenced file per note. The same size budget applies to the resulting
text and file copies combined. Generated links count toward the note length
limit.

Workspace exports list absent uploads in `missingAttachments` in
`quickslate.json` and include only available files in the importable attachment
list.

A note exports from the browser as Markdown, HTML, PDF or Word, always in the
light theme. Marked turns the Markdown into HTML with raw HTML escaped, as in
the editor; Mermaid blocks become SVG and attachments are embedded as data URLs.
Links and images with HTML character references in the scheme export as text.
The HTML file carries its own stylesheet built from the light theme tokens. PDF
prints that page from a hidden frame through the browser's print dialog, and
Word converts the same HTML and stylesheet with `docx/html`.

Trash retains notes and folders until explicit permanent deletion. Clear Trash
is disabled when neither notes nor folders are in Trash. It deletes an account's
trashed notes and folders in one transaction, preserving active content and
other accounts' data.

IndexedDB stores opened notes and pending changes per account. An immediate
localStorage recovery journal closes the asynchronous IndexedDB write window.
Server saves use optimistic versions and a stable mutation ID. Normal saves
retain only timestamps, version, note ID and a request digest. A retry with the
same payload reconstructs the original response even after later edits.
Conflicts retain both returned notes because the retry cannot supply the other
device's version. Daily cleanup and sign-in prune records older than 30 days,
and a retry after that is treated as a fresh save, so an outdated one becomes a
conflict copy. The request body limit is four times the note content limit plus
1 MiB, so a note at the limit saves even in three-byte characters, and the
editor warns from 90% of the limit. The server preserves conflicting submissions
as separate notes and revisions. A save that changes the title or content keeps
the replaced version as a revision only if the same session has not recorded one
for that note in the last 10 minutes (`revisions.session_id`, migration
`006-revision-sessions.sql`), so typing yields one revision per pause rather
than one per autosave. A save marked `checkpoint`, sent when a revision is
restored or that restore is undone, always records one, as do tag rewrites and
conflicts. Clients reconcile acknowledgements against the exact draft sent,
retaining edits made during a request. Refresh and removal check the displayed
note again after storage writes. An edit made while accepting a server version
continues on that version. A draft the server refuses for good (a 4xx other than
401, 408, 409 and 429) stays queued and journalled but no longer blocks the
drafts after it; its note shows that it is saved on this device only. A draft
whose folder was deleted on another device is sent again into the Inbox. Cached
records are read one at a time: an unreadable cached note is dropped and fetched
again, and an unreadable draft stays in storage, out of the queue, with a
warning. Timeouts, HTTP 408, 409 and 5xx leave the draft queued and allow the
next note to sync. Network failures, 401 and 429 stop the round. JSON requests
allow at least 15 seconds and one second per 32 KiB of body, rounded up. Uploads
and imports have no fixed timeout. Web Locks reserve each tab's draft keys until
the workspace closes. A new workspace takes over abandoned keys and continues
the displayed draft on the next edit. Without Web Locks a reload reuses the tab
ID in session storage. Web Locks serialise synchronisation across tabs, and
server versions are the last check between devices. A new note (Alt N, `+`, the
capture button) is the only capture path. It stays in memory, unsaved, until its
first edit, so closing an empty new note leaves nothing behind; anything typed
is saved as usual. Migration `002-remove-scratchpad.sql` turned each former
Scratchpad with content, tags or history into an Inbox note titled "Scratchpad"
with its revisions, deleted empty ones and dropped `notes.kind`. A queued edit
to a removed Scratchpad is kept as a conflict copy, and a Scratchpad in an older
export imports as an ordinary note.

Authentication is local and registration closes after the first account. Initial
setup requires the operator's one-time setup token. Passwords use Argon2id.
Sessions are random HttpOnly cookies, and the server stores only their hashes.
API rate limits run before session lookup and body parsing. Non-API routes serve
only GET and HEAD. Multipart requests accept one file and no fields. Unsafe
methods require an exact configured origin and a custom header. Each query
enforces account ownership.

Uploads use lowercase UUID filenames in a persistent directory. Attachment IDs
are case-insensitive. Metadata retains original names, detected content type,
length, and SHA-256. Upload, Keep import and QuickSlate import all store files
through `src/server/attachments.ts`, so names are cleaned the same way (control
characters and DEL dropped, directories stripped, 200 characters at most) and
the MIME type is always detected from the bytes rather than taken from an
archive. Files are served only through authorised routes. Saves and all three
import formats record references to existing uploads owned by the account.
Workspace transfers collect links while rewriting each body once. Imports reject
duplicate IDs within each collection. Exports check the selected body bytes
before loading notes in the same repeatable-read snapshot. Migration
`010-import-links.sql` backfills missing links without removing any existing
ones. Linking takes a key-share lock on each upload. Trash cleanup locks
candidate files in ID order and rechecks links in a separate statement after
pending saves commit. A file can be deleted permanently once no note's current
text refers to it. Only PNG, JPEG, GIF, WebP, and AVIF render inline; every
other file, including SVG, downloads as an attachment.

Settings and the worker health check warn when no valid backup status exists or
the last completed backup is older than twice the configured interval. The
backup interval accepts 1–596 whole hours to avoid timer overflow. Backups take
up to ten minutes to acquire an exclusive advisory lock. The scheduler retries
failures after 15 minutes and waits the configured interval after success.
Mutation transactions take the shared counterpart. The backup holds it for the
database dump and the uploads copy only, which keeps them consistent;
compression, encryption and retention run unlocked. The dump and uploads are
staged outside the backup directory. Partial files in the backup directory are
removed on failure and at scheduler startup. A compressed archive, manifest, and
checksum are completed before retention runs. The backup directory is a host
bind mount. Restore verifies integrity and requires an explicit destructive
confirmation. The restore list retains the sessions table but omits its data, so
all devices must sign in again. With the app stopped, restore compares upload
checksums against the verified archive, atomically replaces damaged copies and
logs the repair count. It retains unrelated files.

Optional Bugsink DSNs enable error reporting through the Sentry-compatible SDK,
one project each for the server (`BUGSINK_DSN`), the backup worker
(`BUGSINK_DSN_BACKUP`) and the browser (`VITE_BUGSINK_DSN`, compiled in at build
time). The server sends unexpected request failures, startup failures and
crashes; the backup worker sends failed backups with the step and exit code; the
browser sends uncaught errors. Each report holds the error type, stack, version
and environment. Error messages and request, page or user data are excluded.
Only production builds report, and never the demo. Without a DSN nothing is
sent, and the browser bundle leaves the SDK out.

The runtime image uses a separate production install for the server and worker.
Browser libraries are build dependencies bundled by Vite with their third-party
notices.

Keyboard model: each composite widget has one Tab stop and moves with the arrow
keys, following the WAI-ARIA Authoring Practices, through `moveFocus` in
`src/components/roving.ts`. The note list is a listbox: ↑/↓/Home/End move,
typing jumps to a title, Enter focuses the opened note title and returning to
the list restores the row. Delete moves the note to Trash with Undo; the "Select
notes" button enters selection mode, where a click or Space toggles a note, the
bar offers Select all and Cancel, and the bulk actions stay disabled until
something is selected. Each option holds only the title, so it is the accessible
name, while the excerpt and date describe it and a stretched pseudo-element
keeps the whole row clickable. The folders are an ARIA tree in its flat form
(each row is a `treeitem` with `aria-level`, `aria-setsize` and
`aria-posinset`), in `src/features/notes/folder-tree.tsx`: ↑/↓/Home/End move,
typing jumps to a name, →/← open, close or move to the child or parent, Enter
opens, F2 renames inline, Delete moves the folder to Trash with Undo, and
right-click, a long press, Shift F10 or the Menu key open a context menu
(`src/components/context-menu.tsx`). New folders and renames are edited inline,
with empty and duplicate sibling names rejected before saving; Dragging a folder
shows where it will land: a line before or after a row, or an outline to nest
inside it, and hovering a closed folder for a moment opens it. Alt with ↑/↓
reorders a folder among its siblings and "Move to…" changes its parent, so
neither needs a mouse. `POST /api/folders/:id/move` takes the new parent and
index and renumbers that parent's folders in one transaction, after the same
cycle check as saving a folder. Tags move with ↑/↓ and Shift F10 or the Menu key
opens a tag's actions. Settings loads on demand. Its sections are tabs: General
(language, editor), Appearance (theme, list layout and order), Sidebar (notes in
folders, tag order, compact mode), Keyboard shortcuts (hidden on touch devices),
Import and export, Backups, Account (password, sessions, sign out) and About.
Account shows sign-in and last activity times, with activity refreshed hourly.
Each panel loads its own data and shows its own loading, error and retry states.
Two skip links come first in the page. The sync status announces only problems
and the recovery from them; "Saved" is visual only. End-to-end tests run axe
against WCAG 2.1 A and AA. Layout: the sidebar and one main area. The main area
shows either the list page of the current view, folder or tag, or the editor;
there is no permanent list column. The list page's search field searches only
that view, folder or tag and is labelled after it ("Search in Work"); the
palette keeps "Search notes". Choosing a view, folder or tag in the sidebar
shows its list page; opening a note from the list, the tree, the switcher or a
tab shows the editor (the `editing` state in
`src/features/editor/use-open-note.ts`, the same switch phones use). The tab
strip starts with a button named after the current list that returns to it, and
the list page shows the same strip, so the open notes stay one click away. Open
notes sit in Notepad-style tabs above the editor (`src/features/editor/tabs.ts`
holds the pure model, `tab-strip.tsx` the strip). A single click in the list or
tree opens a preview tab (italic) that the next single click replaces; a double
click, the quick switcher, a new note or editing makes it permanent. Tabs close
with ×, middle click, Delete or Alt W and never discard data, since drafts are
already durable. Pinned tabs stay first, show only the icon and survive Close
others and Close to the right. A dot replaces × while the note has a queued
draft. The open tabs, their order, pins and the preview tab live in preferences
(at most 50), so a reload restores them; notes that no longer exist are dropped.
Alt PageDown/PageUp switch tabs and Alt 1…9 jumps to one. On mobile the strip is
hidden and a count in the editor header lists the open notes. Below 768px
dialogs open as bottom sheets with a handle and safe-area padding, the drawer
closes before a dialog opens from it, and every control is at least 44px. On
touch devices (`hover: none`) the command-palette button, shortcut hints and the
keyboard-shortcuts setting are hidden. At 1280px and wider, "Open to the side"
in a tab's menu, or dropping a tab on the right half of the editor, shows a
second note beside the first; the side note is transient and closes below that
width or when trashed. Compact mode (the former "Hide navigation") gives the
editor the whole width; hovering the left edge slides the sidebar back over it
until the pointer moves away or Escape is pressed. With "Show notes in folders"
on (the default, a preference), an expanded folder also lists its own notes
after its subfolders, sorted by title. They load on expand, 50 at a time with a
"Show N more" row; the first page of every open folder and the Inbox comes from
one `GET /api/notes/tree` request per 100 folders, on load and on each
background refresh, so a large tree stays within the API rate limit, and are
cached in the offline store's metadata; local drafts are layered on top
(`src/features/notes/tree-notes.ts`), so an unsynced rename shows at once. Notes
in no folder follow the top-level folders at the root of the tree, with a "Load
more" row since no count is kept for them; the Inbox itself appears only once,
in the navigation above, which is also where a note is dropped to take it out of
its folder. Clicking a note opens it without changing the list. The open note is
highlighted, and opening a note from anywhere expands its folders and scrolls it
into view. Note rows have Enter, F2 rename, Delete to Trash, ← to the folder,
dragging to another folder, and a context menu with Open, Rename, Move to…, Pin,
Duplicate, Archive and Move to Trash. Inside a folder, the list header is a
breadcrumb from Inbox to the folder: each ancestor is a link, and each `›` opens
a menu of that level's folders. Subfolders are listed above the notes when not
searching. The list has List, Details (columns for name, modified date and tags;
List on phones) and Grid layouts, and sorts by last modified, date created or
name. Both choices are preferences, and the server applies the same order
(`sort` on `GET /api/notes`) as the offline list. Name order uses the trimmed
title, otherwise the first 200 characters of the content without leading `#`,
`>`, `*`, `-` and whitespace, compared case-insensitively, then the note id;
accented names can still differ slightly between the database collation and the
browser. The list header shows the number of loaded notes, the folder's total
when a folder has more to load, and "50+ notes" elsewhere while more pages
exist. Online lists include new in-memory notes and overlay queued edits, marked
as unsaved. A missing note is removed from the device after a 404 unless it has
local changes. Offline lists and failed requests retain cached notes. Failed
list, search and pagination requests offer Retry alongside local notes. The
20-second background refresh reloads as many rows as are loaded, so "Load more"
results stay. A link or reload that names a view, folder or tag shows that list;
only a bare address reopens the last note.

Tags: writing `#tag` in a note tags it. `src/shared/inline-tags.ts` finds inline
tags (nested with `/`, needing a letter, skipping fenced and inline code, links,
URLs and heading lines), and `DraftStore.edit` reconciles them on every content
change before the draft is queued: tags removed from the text leave, new ones
join, and tags added through the picker stay. Imports (Markdown, Keep and
QuickSlate archives) add the inline tags of each note's text to its tags on the
server. Typing `#` in either editor opens a listbox of existing tags with counts
(`tagCounts` from the bootstrap); ↑/↓ choose, Enter or Tab insert, Escape
dismisses until the word changes. The visual editor inserts with `insertText` so
the editor applies the change, and the needless `\#` it writes before a tag is
removed when its Markdown is normalised. The metadata row's tag picker is an
ARIA combobox (no `<datalist>`): Enter, Tab and comma commit, a pasted
comma-separated list adds each tag, Backspace in the empty field removes the
last chip, and the last option creates a new tag.

Tag filters: a location carries a list of tags (`?tag=a&tag=b`). A note matches
when it has every tag, each counting its nested tags (`work` matches `work/x`),
ignoring case: `hasTag` on the client and the same rule in SQL. Clicking a tag
filters by it alone; Ctrl/Cmd+click or Ctrl+Enter adds or removes it without
leaving the current view, folder or search. The tags show as removable chips
above the list. Unlike the folder, which a search ignores unless it is limited
with the scope chip, tag filters always apply, including while searching. Note
rows show up to three tags, then `+N`.

Tag management: the sidebar builds a tree from `a/b` tag names, summing counts
into parents, and hides tags no live note uses. Rename (F2), colour and delete
(Delete) run on the server in one transaction per request
(`src/server/tag-routes.ts`). Under a per-user advisory lock, they rewrite every
affected note's tags and `#tag` text with `renameTag`, record a revision before
any content change, and bump each note's version. Renaming moves nested tags
with their parent. The transaction removes all source tags before inserting
their new names so overlapping paths keep their colours. Deleting removes only
that tag and keeps its word in the text. The delete response carries each
changed note's previous tags, content and new version, and the toast's Undo
sends it to `/api/tags/restore`, which restores only notes whose version still
matches, so a later edit is never overwritten. Restores accept the same content
length as saves. If the combined request exceeds the body or note count limit,
Undo explains how to reapply the tag. The client flushes pending drafts before a
tag change, reloads the list once and refreshes affected notes in the two
visible editors. Other cached notes refresh on opening. "Edit tag…" in a tag's
menu opens a dialog (`src/features/notes/tag-dialog.tsx`) with its note count,
its name, a colour swatch radio group and Delete; saving renames first, which
merges into an existing tag of that name, then sets the colour. Colours are a
fixed set of thirteen theme tokens stored in `tags.colour` (migration
`007-more-tag-colours.sql` widened the check) and tint the `#` of tag chips in
the list and the editor as well as the sidebar dot.

Quick switcher and global search: Ctrl K, `/` or the mobile Search button opens
a combobox over grouped options (`src/features/notes/switcher.ts` scores and
groups them). An empty query lists the last eight opened notes (`recentNotes` in
local preferences), views and commands. A query lists notes, folders with their
path, tags, views and commands; note titles and the bodies of notes in the draft
store match locally at once, so it works offline, and a server search over
titles and bodies of every note follows after 120ms. A body match shows a
one-line quote around the first occurrence. Labels and quotes are truncated with
an ellipsis, so the list never scrolls sideways. A leading `>`, `#` or `/`
limits results to commands, tags or folders.

Navigation state lives in the URL: `view`, `folder` or `tag`, and `note`, read
and written by `src/features/notes/url-state.ts`. The location is a
`NoteLocation` (`src/features/notes/note-location.ts`). The app shell around the
notes (drawer, URL sync, global shortcuts and their editor, the command palette,
workspace chrome and dialogs) lives in `src/features/workspace`. Opening a note
or changing view pushes a history entry; startup and `popstate` restore state
without pushing, so Back and Forward move between notes and views and a reload
keeps them. Bulk actions open every selected note before editing any of them.
Reversible actions (moving notes to Trash, archiving, bulk moves and tags,
restoring a revision) show a toast whose Undo edits the notes back through the
normal versioned save, so a conflict follows the usual conflict path. Toasts
stay 10 seconds with an action and 5 without, pause while hovered or focused,
and close with Escape. Errors that belong to a field or a form (a folder or tag
name, a password, an import) stay inline next to it with `role="alert"`; errors
from actions with no form of their own (moves, tag changes, uploads, exports,
signing other devices out) are error toasts, and so are failed background
operations the user started. Hover hints use the app's tooltip only
(`src/components/tooltip.tsx`): it labels every icon-only button from its
`aria-label`, any element with `data-tooltip`, and with `data-tooltip-overflow`
only when that label is truncated; it opens on hover after 400ms or at once on
focus and closes with Escape. It renders as a manual popover in the top layer,
so it sits above modal dialogs and toasts and is positioned against the
viewport. Native `title` attributes are not used, and MDXEditor's own toolbar
tooltip is hidden in favour of it.
