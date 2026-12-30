# Engineering notes

## Release checks

CI keeps a separate run for each main commit. Release checks for changes since
an existing version tag and fails if shipping files changed. Documentation,
tests and workflow changes can keep their version.

Image builds verify the runtime against `.node-version`. Release rebuilds the
runtime stage to fetch Alpine package updates while retaining the build cache.
Trivy checks the lockfile and built image on code pull requests. A weekly run
checks the current lockfile and published latest image. Fixable high and
critical findings block the check. Review the affected package and update the
dependency or base image before merging. Scanner failures also fail the job.

## Deliberate boundaries

This is a single local-account workspace, with account-scoped storage for
isolation. Public registration closes after setup. There is no sharing,
collaborative editing, CRDT, or required external service.

Raw SQL through `pg` keeps transactions and PostgreSQL full-text search
explicit. Shared Zod contracts type the client boundaries; database constraints
enforce relationships. A second ORM layer would not simplify these queries.

The rich editor loads lazily, in its own chunk with the Markdown editor and
CodeMirror language support. The application shell is the larger chunk (about
760 kB, 220 kB gzipped, measured December 2026): before minification it is about
a third `react-dom`, a sixth Phosphor icons, whose components each carry all six
weights although the app uses two, and a ninth Zod, with application code about
a sixth. That is the price of those dependencies; shrinking it would mean
another icon set or `zod/mini`, which nothing currently justifies. Static assets
are cached for offline operation. Mermaid loads only when a note contains a
diagram, but its chunks are precached with the other static assets so diagrams
render offline; this adds several megabytes to the first offline download. A
bounded 250 MiB ZIP workflow is appropriate for small self-hosted workspaces;
use server backups for larger datasets.

MDXEditor writes `&#x20;` or `&#x9;` to keep a space typed at the start or end
of a line. Markdown drops those spaces anyway, so `editor-markdown.ts` removes
the entities from every visual edit before it reaches the draft store, skipping
fenced code. Notes that already contain them are not rewritten until the next
visual edit; they render as spaces.

MDXEditor 4.6.2 renders table controls and checklists without accessible names:
the add-row and add-column buttons have no label, table cells are unnamed
`contenteditable` regions, and a checklist is a `ul` whose items have
`role="checkbox"`. Until an upstream release fixes this, `visual-editor.tsx`
watches the editor with a `MutationObserver` and adds localized names ("Add
row", "Add column", "Row 2, column 3") and `role="group"` on checklists. The
names depend on MDXEditor's class names and markup, so an upgrade must rerun the
end-to-end axe check on a table and a checklist; the minor `aria-allowed-role`
and `empty-table-header` findings remain.

Attachments and note links are inserted at the cursor. Markdown mode splices the
textarea value at its selection; a file dropped on the textarea goes where
`caretPositionFromPoint` puts it. Visual mode remembers the last DOM selection
inside the editor, because Lexical drops its selection when focus moves to a
dialog or the file picker, restores it, and calls MDXEditor's `insertMarkdown`;
for a typed `[[` the restored range is widened over the two brackets so the link
replaces them. When the editor has not been focused yet, the content is appended
as before. A batch of files is inserted once every upload has finished, and not
at all if the user has opened another note meanwhile; the attachment then shows
as unused.

Images that share a Markdown paragraph render as one row in the visual editor;
images separated by a blank line stack. Attaching several images at once places
them in one paragraph. This is plain Markdown, so other renderers show them
inline side by side when they fit. There is no custom gallery syntax.

Images linked by URL load directly from their host rather than through a server
proxy. A proxy would hide the viewer's address but make the server fetch
arbitrary URLs. Remote images are not cached for offline use and disappear if
their host removes them; upload a copy to keep one.

PDF export uses the browser's print dialog rather than a PDF library, which
keeps text selectable and vector diagrams sharp at no bundle cost; the user
picks Save as PDF. Word export embeds remote images only when their host allows
cross-origin reads and leaves the others out, and converts WebP and AVIF to PNG
because Word cannot show them. Diagrams in Word are SVG with a PNG fallback,
drawn with SVG text labels so they can be rasterised.

The note list (`useNoteList` in `src/features/notes/use-note-list.ts`) refreshes
every 20 seconds in the background. Only a change of view, filter or search
shows the loading state or clears the list on failure, so background refreshes
never replace visible content.

Bugsink reporting is optional for the server, the backup worker and the browser.
All three send stacks but strip messages, because note content or credentials
can surface in exception text; the browser also drops page addresses and
breadcrumbs. Without a message, Bugsink tells browser errors of one type apart
by their innermost stack frame, so an issue can reopen as a new one after a
release. Errors that the app catches and shows, such as a failed save, are not
sent, and an ad blocker can stop browser reports. Browser stacks are readable
only when the build uploads source maps, which needs a Bugsink token.

Google Keep Takeout archives are read as one JSON document per note beside its
attachment files. Keep colours, note ordering and sharing data have no
QuickSlate equivalent and are dropped; everything else becomes an ordinary note.

Attachment references are retained across revisions and shared note copies, so
removing an image from a note does not delete its file. The note's attachment
list marks files its current text no longer uses and offers permanent deletion.
The server refuses while any note's current text, including notes in Trash,
still refers to the file; earlier revisions that showed it lose it, which the
confirmation states. Metadata is deleted in a transaction, then the file is
unlinked while the backup lock is held in shared mode, so a backup never copies
a half-deleted upload. Permanently deleting a note or clearing Trash removes, in
the same way, the files no remaining note links to, and the idempotency records
that hold copies of the deleted notes. Files orphaned by earlier releases stay
on disk until removed by hand. There is no automatic Trash cleanup.

## Design direction

Initial pass: quiet neutral surfaces, restrained green state indicators, native
system sans-serif type, compact support panels, and one dominant editor. Density
is concentrated in navigation and the formatting toolbar. Mobile shows either
the note list or the editor, with a 44px touch target policy and a capture
action in the bottom navigation. Motion is feedback only: presses, hovers, and
overlays opening or closing. Icons come from Phosphor and sit next to a text
label in menus, commands, settings tabs, dialog actions and toasts, where they
are `aria-hidden`; they are 16px in menus and buttons and 20px in the sidebar,
and take the text colour so both themes work. A control is icon only when its
meaning is universal (close, more, back) or the width is too small; it then has
an `aria-label` and a tooltip. The bulk toolbar shows short labels from 769px up
and icons only on phones.

In the note list only rows inserted after it first loaded, such as a new note or
an Undo, perform an entrance; switching views never replays the list. Durations
and curves are tokens on `:root`: `--duration-press` (120ms) for feedback,
`--duration-ui` (200ms) for menus, popovers and tooltips, `--duration-surface`
(240ms) for dialogs and the drawer, with exits at about 70% (`--duration-exit`,
`--duration-surface-exit`). Entries use `--ease-out` and exits accelerate with
`--ease-in`. Tooltips wait 400ms on hover, appear at once on keyboard focus, and
skip the delay when the pointer moves to a neighbouring control within 300ms.
Switching the list layout morphs each row to its new place with a view
transition; browsers without view transitions switch at once. Toasts fade out
before they unmount. While the visual editor chunk loads, a skeleton of the
toolbar and three lines appears after 150ms, so fast loads don't flash.
Everything uses native CSS transitions, `@starting-style` and transforms or
opacity, so no animation library is needed, and all of it is disabled for
reduced motion. Font sizes come from six `rem` tokens on `:root`, `--text-xs`
(12px) to `--text-2xl` (28px); 12px is the floor for any text. The root keeps
the browser's default size so the scale follows the user's font setting, and
`body` sets the 14px base. The sync status uses `--warning` when offline and
`--danger` on errors, so its state is not carried by the text alone.

The MDXEditor stylesheet is imported into the lowest `vendor` cascade layer so
the application's semantic tokens override it in both themes. The editor also
receives MDXEditor's `dark-theme` class, which reaches its portalled popups.
MDXEditor hard-codes a light CodeMirror theme whose injected styles are
unlayered, so code blocks use Lezer's class highlighter with `--code-*` tokens
in unlayered rules at the end of the stylesheet; theme changes then apply
without recreating editors. A CodeMirror view plugin places the copy button in
MDXEditor's code block toolbar. Global shortcuts and their default keys are
defined once in `src/features/workspace/shortcuts.ts`. Users can rebind every
shortcut except Alt 1…9 in Settings or the shortcuts dialog; overrides live in
the browser-local `shortcuts` preference as key strings such as `Ctrl Shift K`,
and `ShortcutContext` gives the resolved bindings to the key listener, the
command palette and every hint. Chords a browser reserves (Ctrl N, Ctrl T, Ctrl
W, Ctrl Shift P/A/D and a few more) never reach a page and are refused, as are
keys that would break typing or focus movement (Enter, Tab, arrows without Ctrl
or Alt). A binding already used by another shortcut is refused with its name.
Ctrl Alt is AltGr on many layouts, so the defaults avoid it. Keys without Ctrl
or Alt are ignored while typing. Letter and digit chords match `event.code`, so
they work on any layout; Shift is not recorded when it only selects a
punctuation character, so `?` is stored as `?`. The listener runs in the capture
phase so MDXEditor's own Ctrl K link shortcut never sees the key. Hints show `⌘`
and `⌥` on Apple platforms and are hidden on touch-only devices.

Dialogs use the native modal `<dialog>`. React's `autoFocus` runs before
`showModal()` and cannot focus anything inside a closed dialog, so the initial
focus target inside a dialog is marked with `data-autofocus` instead; without
one the browser focuses the first focusable control. Every way of dismissing a
dialog (Escape, the Close button, a click outside, and controls marked
`data-dialog-close` such as Cancel) closes the native dialog first. The browser
then returns focus to the opener at once, the exit transition plays, and only
then does `onClose` unmount it. Keeping the closing dialog visible relies on
transitioning `overlay` and `display`, so browsers without `overlay` close it
without the exit transition. A dialog unmounted directly by its parent, for
example after saving, disappears without the exit transition and returns focus
to the element focused when it rendered, if focus would otherwise be lost.

Dropdowns use Radix Select, already present through MDXEditor, so their menus
follow the theme tokens in every browser; native select popups cannot be styled
consistently. The menu renders inside the open modal dialog to stay in the top
layer. Folder choices are listed depth-first and indented like the sidebar.
MDXEditor's block type and code language menus share the same styles. Language
options show round flags from `circle-flags`, bundled locally.

The logo in `public/icon.svg` is a white Q paired with a mint S that tapers into
a handwritten stroke, on the dark text colour. The app shows the same file in
the sidebar, sign-in and loading screens. The PNG app icons are full-bleed
renders of it with the mark inside the maskable safe zone.

Taste's product UI principles govern the implementation. Marketing-page
requirements such as hero imagery, AIDA sections, and display typography are
inapplicable to this editing application. The interface has no sample notes or
fabricated activity in a new workspace.

Motion uses only the duration and easing tokens and native CSS. Entries animate
with `@starting-style`: tree and tag rows, tabs, settings panels and the list
skeleton fade and slide in by a few pixels, so expanding a folder reveals its
rows rather than snapping them in. The tree is a flat ARIA tree, so collapsing
unmounts rows at once; animating the exit would need a wrapper per branch and
would break the flat `aria-level` structure. The tag section and `<details>`
grow from zero height through `interpolate-size: allow-keywords` and
`::details-content`, which only Chromium supports today; elsewhere they open
instantly. Everything sits inside `prefers-reduced-motion: no-preference`, and
the reduce rule removes transitions and animations, which leaves spinners and
skeletons static but still visible.

Button labels follow one rule. Primary and destructive actions, navigation, menu
items and buttons inside settings use an icon and text. Dialog footers (Cancel,
Save, confirmations) and inline links such as Load more and Retry are text only.
Compact repeated controls (row "…" actions, close, pin, toolbar formatting, list
layout and sort, section `+` buttons) are icon only and always carry an
`aria-label`, which the tooltip shows on hover and focus. Hover states share one
row height (34px on desktop, 44px on touch), the `--hover` token, and never
replace the `--selected` background of the active row.

Loading feedback waits 150ms before it shows, so fast responses do not flash.
Predictable layouts (the editor and the note list) use pulsing skeleton blocks
with a visually hidden status; actions inside a button (Save, Import, Change
password, Load more) swap their icon for a spinner and set `aria-busy`; panels
that fetch on open (backups, sessions, history) show a spinner with text.
