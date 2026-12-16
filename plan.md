# Editor – Plan

Started on 2026-12-08. This file holds the goal, decisions and plan. A `README.md` for the repo comes later.

## Goal
An editor of my own for Markdown, code files, PDF and LaTeX. Open source and public.

Why build my own:
- I'm not happy with today's Markdown PDF export and Markdown preview
- Learning: I want to practise building and shipping one program for all platforms (Linux, Windows, Android)

What sets it apart: simple Markdown editors built with Tauri and CodeMirror already exist (e.g. Sheaf, Kladde). What's new is the combination of:
- **Export via Typst templates** (letter, university submission, …)
- **Academic features:** citations, comments, suggested changes, LaTeX
- **Code files**
- **Android**

In short: "Overleaf for Markdown, offline, powered by Typst".

## Principles
- **Not overloaded:** a clean interface. Features are reached through the command palette (Ctrl+Shift+P) and `/` commands, not through many buttons and menus
- **Plain files, no hidden database:** content, settings and templates are ordinary files. Indexes (search, backlinks) are only a cache and can be rebuilt at any time
- **Clean Markdown:** the file always stays readable and works in other programs too. No syntax of our own; adopt existing conventions instead (CommonMark/GFM, Pandoc Markdown, CriticMarkup)
- **Security from day one:** the app can read and write files, so an untrusted `.md` must never be able to run code. Filter HTML in Markdown, run Mermaid in its secure mode. Typst is sandboxed by itself
- **Ready for translation:** the UI starts in English. All UI strings live in their own file from the start, so more languages can be added later
- **Core and UI kept separate** (see Architecture)

## Decisions
| What | Decision | Why |
|---|---|---|
| Folder name | `editor` | It covers more than Markdown: code, PDF and LaTeX too |
| Language | English everywhere (files, docs, code, comments, commits, issues) | Public open source project, so others can contribute |
| App framework | Tauri 2 | One codebase for Linux, Windows, macOS, Android and iOS. Small apps, because Tauri uses the system's webview |
| Core | Rust | Fast. Typst is written in Rust and can be embedded directly as a library. The same core can later also run as a server |
| UI | TypeScript + CodeMirror 6 | The web has the best ready-made building blocks for editing, Markdown and highlighting. Native Rust UIs (Slint, egui) lack a usable editor text widget, and GPUI (Zed) does not run on Android |
| PDF export | Typst, embedded in the app | Tauri has no PDF printing of its own, and every webview prints differently. With Typst the PDF looks the same everywhere, and neither TeX Live nor Pandoc is needed. Works on Android too |
| Markdown to Typst | Typst package `cmarker` (for now) | Converts CommonMark to Typst, supports tables and figure captions. Custom mappings are possible |
| Export templates | one `.typ` file per template, in a global folder plus per project | Same idea as Quarto and Zettlr. The university template is needed everywhere, a course-specific one only in its project |
| Document data | YAML front matter at the top of the file | Name, group, date, template. The editor also shows it as a form |
| Comments | CriticMarkup in the file (`{==text==}{>>comment<<}`) | Comments survive Syncthing and any edit in another program. The editor shows them as bubbles in the margin. Export leaves them out of the PDF; the file itself stays unchanged |
| Captions | Pandoc syntax: a lone image `![Caption](img.png){#fig:id}` becomes a figure, `: Caption {#tbl:id}` before or after a table is its caption. References as `[@fig:id]` | Same as Pandoc, Quarto and Zettlr, with labels like pandoc-crossref. Reads cleanly, unlike HTML `<figure>`. On GitHub the caption shows as alt text or a plain paragraph. Bare `@fig:id` (pandoc-crossref) can be added later as one more conversion step in the core |
| Links between files | standard Markdown links `[text](file.md)` | Work everywhere (Zed, GitHub, PDF), unlike `[[file]]` |
| Desktop app or web | desktop app on the laptop first | I work almost only on the laptop, and the files are local there. Works offline and needs no service on the server that I'd have to secure |
| Sync | Syncthing, no sync of our own | Already running (`/srv/shared` → laptop), on Android via Syncthing-Fork. A custom sync would be hard (conflicts, deletes, renames) |
| Settings | as a file, like Zed's `settings.json` | Syncthing carries them to every device, and I can read and edit them by hand |
| Open source | yes, public | License still open, see below |

## Architecture
The program follows the **sync model**: every device has its own copy of the files, and Syncthing keeps them in sync. The editor only works on local files.

A **server mode like T3** should be easy to add later. In that mode the core and the files live on the home server, and a browser or phone connects to it. That's why there are two separate parts from the start:

- **Core (Rust):** read, write and list files, notice external changes, Typst export, templates, search, later language servers (LSP) and LaTeX builds. It offers a small, clearly defined interface
- **UI (TypeScript):** talks to the core only through that interface, never directly to Tauri or the file system

| Mode | Core runs | Connection |
|---|---|---|
| Desktop app (now) | inside the app | Tauri commands |
| Server (later) | as a service on the home server | HTTP or WebSocket, only over Tailscale, with login |

Server mode only adds a second kind of connection. Core and UI stay as they are. That's why the core stays in Rust rather than Go; otherwise it would have to be written twice.

Consequences:
- **Mermaid in export:** Typst can't render Mermaid. The UI draws the diagram as SVG and passes it to the export. In server mode the browser has to do this
- **LaTeX and language servers** need external programs (texlab, latexmk, TeX Live). That only works on desktop. On Android it could later work via server mode
- **External changes** (Syncthing, Zed): the core notices them immediately. If there's nothing unsaved, the editor reloads the file. If both sides changed, it shows the differences and lets me decide. It also detects Syncthing conflict files (`.sync-conflict-…`)

## Features

### Stage 1: first version (Linux only, laptop)
- Project folder as a file tree like in Zed. Folders like `.git` and `node_modules` are shown but skipped by search and indexing; `.gitignore` is respected
- Open and save Markdown, autosave
- Pick up external changes live (see Architecture)
- Write in the preview like in Obsidian: everything not under the cursor is shown rendered. This includes clicking task list checkboxes (`- [ ]`) in the preview, which writes `[x]` into the file
- Views: Source, Preview, and Split with source and preview side by side, both editable, scrolling locked together or free. Ctrl+E switches between Source and Preview and keeps the cursor in place
- Images are shown in the preview. Only local files are loaded; remote images show a placeholder, so an untrusted file can't report to a server that it was opened
- Tables
  - In the source view the `|` line up cleanly. They are realigned after every change
  - In the source view tables don't wrap but scroll horizontally. Prose keeps wrapping
  - You can type directly in the rendered table; changes go back into the Markdown
- Links between files: clickable, file names are suggested when typing `](`
- PDF export with one Typst template (university submission: name, group, page numbers), using data from the YAML front matter
- Zoom with Ctrl+Plus/Minus and Ctrl+mouse wheel
- Detect and keep Windows line endings (CRLF)
- The principles above apply from the start: security, UI strings in their own file, settings as a file

### Stage 2: everyday use
- Tabs and split view, restore open tabs after restart
- Quick file search (Ctrl+P), command palette (Ctrl+Shift+P), find and replace across the project
- `/` commands (`/table`, `/image`, …)
- Outline in a sidebar
- Word and character count
- Math `$…$` (preview via KaTeX, export via Typst)
- Mermaid diagrams in preview and export
- Insert images (from the clipboard into a folder)
- Footnotes
- Auto-close brackets, German quotation marks „…“
- Comments with CriticMarkup, shown as bubbles in the margin
- YAML front matter as a form, templates for new files (e.g. "new submission")
- More export templates (letter, …), template folders global and per project
- Numbered headings, table of contents in the export (via the template)
- Citations and bibliography from Zotero (`.bib`)
- Spell checking German/English, local only (Hunspell) or via a LanguageTool on my home server, no third-party service
- Version history in the editor: compare and restore versions
- Code files with syntax highlighting and code editor basics (multiple cursors, folding, line numbers, go to line)
- Dark mode
- Build and ship for Android and Windows (signing, packages)

### Stage 3: later
- Backlinks (which files link here), link preview on hover, update links on rename
- Accept and reject suggested changes (`{++new++}`, `{--gone--}`)
- Comments as margin notes in the PDF, as a template option (for proofreading)
- Language servers (LSP) for code and LaTeX (texlab): autocompletion and diagnostics
- Build LaTeX on save (latexmk), like in Zed
- PDF viewer with jump to the matching place in the source (SyncTeX)
- Live PDF preview next to the text
- Edit CSV as a table, embed other files (CSV as a table, code file as a block)
- Slides from Markdown (via Typst)
- Style check (filler words, readability)
- Bookmarks and favourites
- Vim keys, themes
- More export formats (Word, HTML)
- More UI languages
- Automatic updates (Tauri updater)
- Server mode (see Architecture)

## Non-goals
These are deliberately not planned:
- **Real-time collaboration** (like Google Docs). Possible later via server mode and Yjs (a CRDT with a ready-made CodeMirror binding), but it would be a big rework of the editing layer
- **Annotating and marking up PDFs.** Maybe someday, but it's a large project of its own
- **Git inside the editor.** Zed and the terminal cover that
- **AI inside the editor.** Zed and T3 cover that
- **Third-party plugins.** Templates as files are enough as an extension point
- **Graph view, canvas, daily notes, Pomodoro**
- **Focus and typewriter mode.** Would overload the interface
- **A sync or Markdown syntax of our own** (see Principles)

## Open questions
- **Program name:** Sheaf and Kladde are taken several times over. Ideas (not checked yet): Galley (a printer's proof you comment on and correct), Folio, Satz. Check GitHub, crates.io and domains before deciding. Possibly a website for it
- **License:** recommendation GPL-3.0-or-later, like Zed: modified versions must stay open source too. The alternative, MIT or Apache-2.0, is easier for companies to adopt but allows closed forks. While I'm the only author, the license can still be changed
- **Before publishing:** check this file for private details

## Risks
- **Tables scroll horizontally while prose wraps:** solved, see `prototypes/table-scroll/` (2026-12-10, tested in Chromium and GNOME Web, i.e. WebKitGTK). Every table line scrolls on its own, the offsets are kept in sync, with one shared scrollbar under each table. Needed: `min-width: 0` on the content (else the widest line stops prose from wrapping), short lines padded to the widest, our own Home/End inside tables, our own Shift+wheel (WebKit's wheel step is tiny on a 22px high scroller). Limits: uses the browser's native selection instead of CodeMirror's `drawSelection`, so multiple cursors are not shown (matters for code files in stage 2); the whole document is scanned for tables on every change; height estimates for off-screen table lines assume wrapping
- **Aligning tables in the file:** solved, see `prototypes/table-scroll/src/tableAlign.ts` (2026-12-10, tested in Chromium, GNOME Web and Firefox). Realigns on every user edit, only the table being edited, never on open. The alignment is appended to the same transaction, so one undo reverts typing and alignment together. Only the whitespace and dashes between cell contents change, so the cursor stays put. Respects `:--`, `--:`, `:-:`, adds missing outer pipes and missing cells, keeps `\|`. Emoji and CJK count as two columns. Open: CJK characters are drawn slightly narrower than two columns in the current font, so their `|` are a few pixels off in the editor (the file itself is right). Fix later with an editor font that has CJK glyphs at exactly double width, or by forcing wide characters to `2ch`. IME composition (Android) skips realignment, untested
- **cmarker:** good enough for stage 1, see `prototypes/typst-export/` (2026-12-10). Works: YAML front matter (`render-with-metadata`), footnotes, pipe tables with alignment and `\|`, task lists, code highlighting, smart quotes, references `[@label]` (need numbered headings). Captions only work via HTML `<figure id="…">` with `<figcaption>`, so the core turns Pandoc captions into that before export (`src/captions.rs`, see Decisions). Table captions are set above the table. CriticMarkup is not known to cmarker, so the core strips comments before export (`src/critic.rs`, skips code). Both steps find their places with `pulldown-cmark`. Security: `raw-typst` is on by default and lets a `.md` run Typst code, e.g. `read()` files into the PDF, so our template turns it off. Unknown HTML tags are dropped but their content is printed, so the template drops `<script>` and `<style>` entirely. Open: errors point at the template, not at the Markdown line; inline images are set on a line of their own
- **Which Markdown conventions exactly:** read up on Pandoc extensions and pick
- **Embedding Typst:** solved with `typst-as-lib` 0.18 and Typst 0.15.1, see `prototypes/typst-export/` (2026-12-10). About 60 lines of Rust. `typst`, `typst-layout` and `typst-pdf` are needed as direct dependencies and must stay on the same version as `typst-as-lib` uses. Packages like cmarker are bundled in `packages/preview/…` and resolved locally (`local_package_root`), so export needs no network. Fonts are the ones embedded in Typst (Libertinus Serif, New Computer Modern, DejaVu Sans Mono), system fonts off, so the PDF is the same everywhere. Export of the sample takes 0.11 s. Costs: the stripped binary is 50 MB (about 10 MB of it fonts), a clean release build takes 2.5 min and the build folder 4.6 GB. An own `World` only pays off if we need something `typst-as-lib` lacks
- **Android build:** needs the Android SDK and NDK, several GB on the laptop
- **Write in the preview:** solved, see `prototypes/live-preview/` (2026-12-15, tested in GNOME Web and Firefox, Chromium not yet). Source and preview are two CodeMirror views on one document, changes are forwarded between them (pattern from https://codemirror.net/examples/split/), the source view owns the one undo history. Table alignment skips forwarded changes, else both views would realign and drift apart. Scroll lock maps by document position, not pixels. The preview hides marks with replace decorations that are also atomic ranges: block marks (`#`, `>`, `-`) come back for the cursor's line, inline marks for the element at the cursor, nothing while the view has no focus. Task checkboxes are widgets. Links open with a click in the preview and Ctrl+click in the source, only `http(s)`, `mailto` and relative `.md`. Tables are a block widget from a state field with an HTML table that scrolls horizontally, cells rendered from the syntax tree with `textContent` only. The clicked cell gets a nested CodeMirror editor; its whole text is kept equal to the document's cell (smallest diff) instead of replaying each change, because alignment swallows spaces. A typed `|` becomes `\|`, newlines become spaces. Navigate and edit modes like LibreOffice Calc: arrows jump between cells until you type, click or press F2. Pitfalls found: keys a cell editor doesn't handle at its edges reach the browser, which moves the caret out of the cell into the document, so they must be caught; vertical cursor motion skips block widgets, so entering a table needs its own keys; CodeMirror focuses without scrolling, so the cell is scrolled into view; visible ranges are split around block widgets; page CSS for `.cm-editor` also hits nested editors. Limits: no selection across cells; the whole document is re-parsed for tables on every change; Chromium, Android and IME untested
- **Writing in the preview on a phone:** the Android keyboard (Gboard, autocorrect) sometimes behaves oddly in webviews. Test early
- **Try first (optional):** Quarto with a Typst letter template, to see whether the template approach fits

## Sources
- Tauri 2: https://v2.tauri.app/start/
- Tauri has no print API, Android only via a custom plugin: https://github.com/Hansespinosa2/elef/pull/189, https://github.com/tauri-apps/tauri/issues/12284
- cmarker: https://typst.app/universe/package/cmarker
- Typst as a library: https://github.com/Relacibo/typst-as-lib
- Zettlr export profiles: https://docs.zettlr.com/en/export/custom-templates.html
- Quarto Typst formats: https://quarto.org/docs/output-formats/typst-custom.html
- Slint has no editor text widget: https://github.com/slint-ui/slint/discussions/10563
- Rust GUI comparison: https://gpui-kit.com/docs/comparison/
- Syncthing-Fork for Android: https://f-droid.org/packages/com.github.catfriend1.syncthingfork/
- LaTeX in Zed (texlab, latexmk): https://github.com/rzukic/zed-latex/wiki/Build-Document, https://github.com/latex-lsp/texlab/wiki/Configuration
- CriticMarkup: https://criticmarkup.com
- Zed licenses: https://zed.dev/software-overview
- Feature comparison: https://obsidian.md/help/plugins, https://docs.zettlr.com/en/, https://support.typora.io/, https://docs.overleaf.com/collaborating/track-changes, https://ia.net/writer
- Similar projects: https://github.com/SiliconZero-AI/sheaf, https://github.com/LukasDoubleU/Kladde
