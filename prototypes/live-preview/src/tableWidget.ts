import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import {
  Annotation,
  EditorSelection,
  EditorState,
  Facet,
  Prec,
  Range,
  StateField,
  Transaction,
  TransactionSpec,
} from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, keymap, ViewPlugin, ViewUpdate, WidgetType } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { hrefOf, openLink } from "./links";
import { livePreview } from "./livePreview";
import { Align, alignOf, minimalChange, parseCells } from "./tableAlign";

// Rendered cell content: plain text, or a styled span around more content.
type Inline = string | { cls: string; href?: string; children: Inline[] };

interface TableData {
  aligns: Align[];
  header: Inline[][];
  rows: Inline[][][];
}

interface CellConfig {
  undo: () => boolean;
  redo: () => boolean;
}

const ROW_HEIGHT = 30;

// Undo and redo live in another view; the cell editor forwards its keys there.
const cellConfig = Facet.define<CellConfig, CellConfig>({ combine: (values) => values[0] });

// A change the cell editor got from the document, not from the user.
const fromDocument = Annotation.define<boolean>();

// ---------------------------------------------------------------------------
// Reading tables

// Children of `node` inside [from, to], with the text between them.
function renderRange(state: EditorState, node: SyntaxNode, from: number, to: number): Inline[] {
  const out: Inline[] = [];
  let pos = from;
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.to <= from || child.from >= to) continue;
    if (child.from > pos) out.push(state.sliceDoc(pos, child.from));
    out.push(...renderNode(state, child, Math.max(from, child.from), Math.min(to, child.to)));
    pos = Math.min(to, child.to);
  }
  if (pos < to) out.push(state.sliceDoc(pos, to));
  return out;
}

const STYLED: Record<string, string> = {
  Emphasis: "cm-lp-em",
  StrongEmphasis: "cm-lp-strong",
  Strikethrough: "cm-lp-strike",
};

function renderNode(state: EditorState, node: SyntaxNode, from: number, to: number): Inline[] {
  switch (node.name) {
    case "EmphasisMark":
    case "StrikethroughMark":
    case "CodeMark":
    case "LinkMark":
      return [];
    case "Escape":
      return [state.sliceDoc(node.from + 1, node.to)];
    case "InlineCode": {
      const marks = node.getChildren("CodeMark");
      const text = marks.length > 1 ? state.sliceDoc(marks[0].to, marks[marks.length - 1].from) : state.sliceDoc(from, to);
      return [{ cls: "cm-lp-code", children: [text] }];
    }
    case "Link":
    case "Image": {
      const marks = node.getChildren("LinkMark");
      if (marks.length < 2) return [state.sliceDoc(from, to)];
      const children = renderRange(state, node, marks[0].to, marks[1].from);
      if (node.name == "Image") return [{ cls: "cm-lp-image-alt", children }];
      return [{ cls: "cm-lp-link", href: hrefOf(state, node) ?? undefined, children }];
    }
    case "Autolink":
    case "URL": {
      const url = node.name == "URL" ? node : node.getChild("URL");
      const text = url ? state.sliceDoc(url.from, url.to) : state.sliceDoc(from, to);
      return [{ cls: "cm-lp-link", href: hrefOf(state, node) ?? undefined, children: [text] }];
    }
    default: {
      const children = node.firstChild ? renderRange(state, node, from, to) : [state.sliceDoc(from, to)];
      const cls = STYLED[node.name];
      return cls ? [{ cls, children }] : children;
    }
  }
}

// Header first, then the body rows. The delimiter row is not a row of the rendered table.
function rowNodes(table: SyntaxNode) {
  const header = table.getChild("TableHeader");
  return header ? [header, ...table.getChildren("TableRow")] : [];
}

function tableData(state: EditorState, table: SyntaxNode): TableData | null {
  const [header, ...rows] = rowNodes(table);
  const delimiter = table.getChild("TableDelimiter");
  if (!header || !delimiter) return null;
  const cellsOf = (row: SyntaxNode) =>
    parseCells(state.doc, row, -1).map(([from, to]) => renderRange(state, row, from, to));

  const headerCells = cellsOf(header);
  const columns = headerCells.length;
  // Rows are cut or filled up to the header's columns, like GFM does.
  const fit = (cells: Inline[][]) => Array.from({ length: columns }, (_, i) => cells[i] ?? []);
  const specs = parseCells(state.doc, delimiter, -1);
  return {
    aligns: Array.from({ length: columns }, (_, i) => (specs[i] ? alignOf(state.sliceDoc(...specs[i])) : null)),
    header: headerCells,
    rows: rows.map((row) => fit(cellsOf(row))),
  };
}

function tableNodeAt(state: EditorState, tableFrom: number) {
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(tableFrom, 1); node; node = node.parent) {
    if (node.name == "Table") return node;
  }
  return null;
}

// Document range of a cell's trimmed content. `missing` when the row has fewer cells.
function cellRange(state: EditorState, tableFrom: number, row: number, col: number) {
  const table = tableNodeAt(state, tableFrom);
  const rowNode = table && rowNodes(table)[row];
  if (!rowNode) return null;
  const cells = parseCells(state.doc, rowNode, -1);
  if (cells[col]) return { from: cells[col][0], to: cells[col][1], rowNode, missing: 0 };
  return { from: rowNode.to, to: rowNode.to, rowNode, missing: col + 1 - cells.length };
}

// ---------------------------------------------------------------------------
// Rendering

function inlineDOM(content: Inline[]): Node[] {
  return content.map((part) => {
    if (typeof part == "string") return document.createTextNode(part);
    const span = document.createElement("span");
    span.className = part.cls;
    if (part.href) span.dataset.href = part.href;
    span.append(...inlineDOM(part.children));
    return span;
  });
}

// Latest data per rendered table, for redrawing a cell when its editor closes.
const wrapData = new WeakMap<HTMLElement, TableData>();

// Update the table in place. Moving or replacing the cell that holds the
// editor would take the focus away from it, so that cell is left alone.
function patchTable(wrap: HTMLElement, data: TableData, activeCell: HTMLElement | null) {
  wrapData.set(wrap, data);
  const table = wrap.querySelector("table")!;
  const thead = table.tHead!;
  const tbody = table.tBodies[0];
  [data.header, ...data.rows].forEach((cells, r) => {
    const section = r == 0 ? thead : tbody;
    let tr = section.rows[r == 0 ? 0 : r - 1];
    if (!tr) tr = section.appendChild(document.createElement("tr"));
    cells.forEach((cell, c) => {
      let td = tr.cells[c];
      if (!td) td = tr.appendChild(document.createElement(r == 0 ? "th" : "td"));
      td.dataset.row = String(r);
      td.dataset.col = String(c);
      td.style.textAlign = data.aligns[c] ?? "";
      if (td != activeCell) td.replaceChildren(...inlineDOM(cell));
    });
    while (tr.cells.length > cells.length) tr.lastElementChild!.remove();
  });
  while (tbody.rows.length > data.rows.length) tbody.lastElementChild!.remove();
}

class TableWidget extends WidgetType {
  readonly key: string;

  constructor(readonly data: TableData) {
    super();
    this.key = JSON.stringify(data);
  }

  eq(other: TableWidget) {
    return other.key == this.key;
  }

  get estimatedHeight() {
    return (this.data.rows.length + 1) * ROW_HEIGHT;
  }

  toDOM(view: EditorView) {
    const wrap = document.createElement("div");
    wrap.className = "cm-lp-table-wrap";
    const table = wrap.appendChild(document.createElement("table"));
    table.append(document.createElement("thead"), document.createElement("tbody"));
    patchTable(wrap, this.data, null);

    // The editor ignores events inside the widget (see ignoreEvent), so clicks
    // on links and cells are handled here.
    wrap.addEventListener("mousedown", (event) => {
      const manager = view.plugin(cellManager);
      const target = event.target as HTMLElement;
      if (event.button != 0 || !manager) return;
      // A click into the open cell switches it from navigating to editing.
      if (manager.active?.cell.contains(target)) return manager.setEditing(true);
      const link = target.closest<HTMLElement>("[data-href]");
      const cell = target.closest<HTMLElement>("th, td");
      if (link) {
        event.preventDefault();
        openLink(link.dataset.href!);
      } else if (cell) {
        event.preventDefault();
        manager.open(wrap, Number(cell.dataset.row), Number(cell.dataset.col), { x: event.clientX, y: event.clientY }, true);
      }
    });
    return wrap;
  }

  updateDOM(dom: HTMLElement, view: EditorView) {
    const active = view.plugin(cellManager)?.active;
    patchTable(dom, this.data, active?.wrap == dom ? active.cell : null);
    return true;
  }

  ignoreEvent() {
    return true;
  }
}

function buildTables(state: EditorState): DecorationSet {
  const decos: Range<Decoration>[] = [];
  syntaxTree(state).iterate({
    enter(ref) {
      if (ref.name != "Table") return;
      const data = tableData(state, ref.node);
      if (data) {
        const first = state.doc.lineAt(ref.from);
        // The Table node may or may not include the trailing newline.
        const last = state.doc.lineAt(Math.max(ref.from, ref.to - 1));
        decos.push(Decoration.replace({ widget: new TableWidget(data), block: true }).range(first.from, last.to));
      }
      return false;
    },
  });
  return Decoration.set(decos, true);
}

// Block widgets must come from a state field, not from a view plugin.
const tableField = StateField.define<DecorationSet>({
  create: buildTables,
  update(decos, tr) {
    const treeChanged = syntaxTree(tr.state) != syntaxTree(tr.startState);
    return tr.docChanged || treeChanged ? buildTables(tr.state) : decos;
  },
  provide: (field) => [
    EditorView.decorations.from(field),
    EditorView.atomicRanges.of((view) => view.state.field(field)),
  ],
});

function tableAt(state: EditorState, pos: number) {
  let found: { from: number; to: number } | null = null;
  state.field(tableField).between(pos, pos, (from, to) => {
    found = { from, to };
    return false;
  });
  return found as { from: number; to: number } | null;
}

function findWrap(view: EditorView, tableFrom: number) {
  for (const wrap of view.contentDOM.querySelectorAll<HTMLElement>(".cm-lp-table-wrap")) {
    if (view.posAtDOM(wrap) == tableFrom) return wrap;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Cell editor

// Cells are one line, so newlines become spaces, and a typed `|` would end
// the cell, so it is escaped. Leading spaces are dropped like GFM does.
const cellInput = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || tr.annotation(fromDocument)) return tr;
  let fixedAny = false;
  const specs: { from: number; to: number; insert: string }[] = [];
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const text = inserted.toString();
    const fixed = text.replace(/\r?\n/g, " ").replace(/(?<!\\)\|/g, "\\|");
    fixedAny ||= fixed != text;
    specs.push({ from: fromA, to: toA, insert: fixed });
  });

  let first: TransactionSpec = tr;
  let newDoc = tr.newDoc;
  if (fixedAny) {
    const changes = tr.startState.changes(specs);
    const last = specs[specs.length - 1];
    const userEvent = tr.annotation(Transaction.userEvent);
    first = {
      changes,
      selection: EditorSelection.cursor(changes.mapPos(last.to, 1)),
      annotations: userEvent ? Transaction.userEvent.of(userEvent) : [],
    };
    newDoc = changes.apply(tr.startState.doc);
  }
  const lead = /^\s+/.exec(newDoc.sliceString(0, 100));
  if (!lead) return first;
  return [first, { changes: { from: 0, to: lead[0].length }, sequential: true }];
});

const cellTheme = EditorView.theme({
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { overflow: "visible", fontFamily: "inherit", lineHeight: "inherit" },
  ".cm-content": { padding: "0", minHeight: "1lh" },
  ".cm-line": { padding: "0" },
});

interface ActiveCell {
  wrap: HTMLElement;
  cell: HTMLElement;
  row: number;
  col: number;
  tableFrom: number;
  editor: EditorView;
  // Like LibreOffice Calc: a cell reached with the keyboard is navigated,
  // ←/→ go to the next cell. Typing or clicking into it starts editing,
  // then ←/→ move through the text.
  editing: boolean;
}

type Place = { x: number; y: number } | number | "end";

class CellManager {
  active: ActiveCell | null = null;

  constructor(readonly view: EditorView) {}

  update(update: ViewUpdate) {
    const active = this.active;
    if (!active || !update.docChanged) return;
    active.tableFrom = update.changes.mapPos(active.tableFrom, -1);
    const range = cellRange(update.state, active.tableFrom, active.row, active.col);
    if (!range) {
      // Row or table is gone, e.g. deleted in the source view.
      this.close();
      return;
    }
    // A change from elsewhere (source view, undo) reaches the cell editor.
    // Not now: the document view is still in the middle of its update.
    queueMicrotask(() => this.pullFromDocument());
  }

  destroy() {
    this.close();
  }

  pullFromDocument() {
    const active = this.active;
    if (!active) return;
    const range = cellRange(this.view.state, active.tableFrom, active.row, active.col);
    if (!range) return;
    const text = this.view.state.sliceDoc(range.from, range.to);
    const { doc, selection } = active.editor.state;
    if (doc.toString().trim() == text) return;
    active.editor.dispatch({
      changes: { from: 0, to: doc.length, insert: text },
      selection: EditorSelection.cursor(Math.min(selection.main.head, text.length)),
      annotations: fromDocument.of(true),
    });
  }

  // Make the document's cell text equal to the cell editor's. Comparing whole
  // texts instead of replaying each change keeps both sides from drifting
  // apart when the alignment swallows spaces.
  pushToDocument(userEvent: string | undefined) {
    const active = this.active!;
    let range = cellRange(this.view.state, active.tableFrom, active.row, active.col);
    if (range?.missing) {
      // The row is short: add the missing cells first, the alignment fills in the rest.
      const rowText = this.view.state.sliceDoc(range.rowNode.from, range.rowNode.to);
      const insert = (rowText.trimEnd().endsWith("|") ? "" : " |") + "  |".repeat(range.missing);
      this.view.dispatch({ changes: { from: range.rowNode.to, insert }, userEvent: userEvent ?? "input" });
      range = cellRange(this.view.state, active.tableFrom, active.row, active.col);
    }
    if (!range || range.missing) return this.close();

    const { doc, selection } = active.editor.state;
    this.view.dispatch({
      changes: minimalChange(range.from, this.view.state.sliceDoc(range.from, range.to), doc.toString()),
      selection: EditorSelection.cursor(range.from + selection.main.head),
      userEvent: userEvent ?? "input",
    });
  }

  // Keep the document view's cursor at the same place, for Ctrl+E.
  pushSelection() {
    const active = this.active!;
    const range = cellRange(this.view.state, active.tableFrom, active.row, active.col);
    if (!range || range.missing) return;
    const pos = Math.min(range.from + active.editor.state.selection.main.head, range.to);
    this.view.dispatch({ selection: EditorSelection.cursor(pos) });
  }

  open(wrap: HTMLElement, row: number, col: number, place: Place, editing = false) {
    this.close();
    const tableFrom = this.view.posAtDOM(wrap);
    const range = cellRange(this.view.state, tableFrom, row, col);
    const cell = wrap.querySelector<HTMLElement>(`[data-row="${row}"][data-col="${col}"]`);
    if (!range || !cell) return false;

    const text = range.missing ? "" : this.view.state.sliceDoc(range.from, range.to);
    cell.replaceChildren();
    cell.classList.add("cm-lp-cell-active");
    cell.classList.toggle("cm-lp-cell-editing", editing);
    const editor = new EditorView({
      parent: cell,
      state: EditorState.create({
        doc: text,
        extensions: [Prec.highest(this.cellKeymap()), markdown({ base: markdownLanguage }), livePreview, cellInput, cellTheme],
      }),
      dispatchTransactions: (trs, editor) => {
        editor.update(trs);
        if (this.active?.editor != editor) return;
        const edit = trs.find((tr) => tr.docChanged && !tr.annotation(fromDocument));
        if (edit) {
          this.setEditing(true);
          this.pushToDocument(edit.annotation(Transaction.userEvent));
        }
        else if (trs.some((tr) => tr.selection)) this.pushSelection();
      },
    });
    this.active = { wrap, cell, row, col, tableFrom, editor, editing };

    // Losing the focus closes the cell, unless the whole window lost it.
    editor.contentDOM.addEventListener("blur", () => {
      requestAnimationFrame(() => {
        if (this.active?.editor == editor && !editor.hasFocus && document.hasFocus()) this.close();
      });
    });

    editor.focus();
    const pos =
      place == "end"
        ? text.length
        : typeof place == "number"
          ? Math.max(0, Math.min(place, text.length))
          : (editor.posAtCoords(place) ?? text.length);
    editor.dispatch({ selection: EditorSelection.cursor(pos) });
    // CodeMirror focuses without scrolling, so bring the cell into view in the
    // table's own horizontal scroller and in the editor around it.
    cell.scrollIntoView({ block: "nearest", inline: "nearest" });
    return true;
  }

  setEditing(editing: boolean) {
    if (!this.active) return;
    this.active.editing = editing;
    this.active.cell.classList.toggle("cm-lp-cell-editing", editing);
  }

  close() {
    const active = this.active;
    if (!active) return;
    this.active = null;
    active.editor.destroy();
    active.cell.classList.remove("cm-lp-cell-active", "cm-lp-cell-editing");
    const data = wrapData.get(active.wrap);
    const cells = data && [data.header, ...data.rows][active.row];
    active.cell.replaceChildren(...inlineDOM(cells?.[active.col] ?? []));
  }

  // Move to another cell, or out of the table when there is none.
  move(rowDelta: number, colDelta: number) {
    const active = this.active!;
    const data = wrapData.get(active.wrap)!;
    const columns = data.header.length;
    const rows = data.rows.length + 1;
    let row = active.row + rowDelta;
    let col = active.col + colDelta;
    if (col >= columns) [row, col] = [row + 1, 0];
    if (col < 0) [row, col] = [row - 1, columns - 1];
    if (row < 0) return this.leave(false);
    if (row >= rows) return this.leave(true);
    return this.open(active.wrap, row, col, "end");
  }

  // Close the cell and put the document cursor at the end of the line before
  // the table or at the start of the line after it.
  leave(after: boolean) {
    const active = this.active;
    if (!active) return false;
    const table = tableAt(this.view.state, active.tableFrom);
    this.close();
    if (!table) return true;
    const { doc } = this.view.state;
    const pos = after
      ? table.to < doc.length ? doc.lineAt(table.to + 1).from : table.to
      : table.from > 0 ? table.from - 1 : table.from;
    this.view.dispatch({ selection: EditorSelection.cursor(pos), scrollIntoView: true, userEvent: "select" });
    this.view.focus();
    return true;
  }

  cellKeymap() {
    const config = this.view.state.facet(cellConfig);
    const atStart = (editor: EditorView) => editor.state.selection.main.empty && editor.state.selection.main.head == 0;
    const atEnd = (editor: EditorView) =>
      editor.state.selection.main.empty && editor.state.selection.main.head == editor.state.doc.length;
    // Keys the cell editor can't act on at its edges would otherwise reach the
    // browser, which moves the caret out of the cell into the document around it.
    return keymap.of([
      { key: "ArrowLeft", run: (editor) => (!this.active?.editing || atStart(editor)) && this.move(0, -1) },
      { key: "ArrowRight", run: (editor) => (!this.active?.editing || atEnd(editor)) && this.move(0, 1) },
      { key: "F2", run: () => (this.setEditing(true), true) },
      { key: "Backspace", run: atStart },
      { key: "Delete", run: atEnd },
      { key: "Tab", run: () => this.move(0, 1), shift: () => this.move(0, -1) },
      { key: "Enter", run: () => this.move(1, 0) },
      { key: "ArrowDown", run: () => this.move(1, 0) },
      { key: "ArrowUp", run: () => this.move(-1, 0) },
      { key: "Escape", run: () => this.leave(true) },
      { key: "Mod-z", run: () => config.undo(), preventDefault: true },
      { key: "Mod-y", mac: "Mod-Shift-z", run: () => config.redo(), preventDefault: true },
      { linux: "Ctrl-Shift-z", run: () => config.redo(), preventDefault: true },
    ]);
  }
}

const cellManager = ViewPlugin.fromClass(CellManager);

// Open the cell that holds document position `pos`, e.g. after Ctrl+E from the source view.
export function focusCellAt(view: EditorView, pos: number) {
  const table = tableAt(view.state, pos);
  const wrap = table && findWrap(view, table.from);
  const tableNode = table && tableNodeAt(view.state, table.from);
  if (!table || !wrap || !tableNode) return false;
  const rows = rowNodes(tableNode);
  const row = Math.max(0, rows.findIndex((r) => r.from <= pos && pos <= r.to));
  const cells = parseCells(view.state.doc, rows[row], -1);
  let col = 0;
  cells.forEach(([from], i) => {
    if (from <= pos) col = i;
  });
  const offset = cells[col] ? pos - cells[col][0] : 0;
  return view.plugin(cellManager)!.open(wrap, row, col, offset, true);
}

export function isInTable(state: EditorState, pos: number) {
  return tableAt(state, pos) != null;
}

// Arrow keys from the line above or below a table go into its first or last row.
function enterTable(forward: boolean) {
  return (view: EditorView) => {
    const range = view.state.selection.main;
    if (!range.empty) return false;
    // The default move steps over the block widget, so look for a table
    // between the cursor and where it would land.
    const target = view.moveVertically(range, forward);
    const passed: { from: number; to: number }[] = [];
    view.state.field(tableField).between(Math.min(range.head, target.head), Math.max(range.head, target.head), (from, to) => {
      if (forward ? from > range.head : to < range.head) passed.push({ from, to });
    });
    const table = forward ? passed[0] : passed[passed.length - 1];
    const wrap = table && findWrap(view, table.from);
    if (!table || !wrap) return false;
    const data = wrapData.get(wrap)!;
    return view.plugin(cellManager)!.open(wrap, forward ? 0 : data.rows.length, 0, "end");
  };
}

const tableKeymap = Prec.high(
  keymap.of([
    { key: "ArrowDown", run: enterTable(true) },
    { key: "ArrowUp", run: enterTable(false) },
  ]),
);

const tableTheme = EditorView.theme({
  // Flex items default to min-width: auto, so a wide table would stretch the
  // whole content and stop prose from wrapping.
  ".cm-content": { minWidth: "0" },
  ".cm-lp-table-wrap": { overflowX: "auto", padding: "0.25em 6px" },
  ".cm-lp-table-wrap table": { borderCollapse: "collapse", whiteSpace: "nowrap" },
  ".cm-lp-table-wrap th, .cm-lp-table-wrap td": {
    border: "1px solid #ccc",
    padding: "0.2em 0.6em",
    textAlign: "left",
    cursor: "text",
  },
  ".cm-lp-table-wrap th": { background: "#0000000a" },
  // Thin frame while navigating, thick while editing.
  ".cm-lp-table-wrap .cm-lp-cell-active": { outline: "1px solid #6a9fd8", outlineOffset: "-1px" },
  ".cm-lp-table-wrap .cm-lp-cell-editing": { outline: "2px solid #2563a8", outlineOffset: "-2px" },
  ".cm-lp-em": { fontStyle: "italic" },
  ".cm-lp-strong": { fontWeight: "bold" },
  ".cm-lp-strike": { textDecoration: "line-through" },
  ".cm-lp-code": { fontFamily: 'ui-monospace, "DejaVu Sans Mono", monospace', fontSize: "0.9em", background: "#0000000d" },
  ".cm-lp-image-alt": { fontStyle: "italic", color: "#666" },
  ".cm-lp-table-wrap .cm-lp-link": { color: "#2563a8", cursor: "pointer" },
});

export function tableWidget(config: CellConfig) {
  return [cellConfig.of(config), tableField, cellManager, tableKeymap, tableTheme];
}
