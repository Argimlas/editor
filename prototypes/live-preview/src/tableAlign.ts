import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { ChangeSpec, EditorState, Text, Transaction } from "@codemirror/state";
import type { SyntaxNode, Tree } from "@lezer/common";
import { syncAnnotation } from "./sync";

export type Align = "left" | "right" | "center" | null;
type Range = [number, number];

const MIN_WIDTH = 3;
const segmenter = new Intl.Segmenter();
const WIDE = /\p{Emoji_Presentation}|\uFE0F|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\uFF01-\uFF60\uFFE0-\uFFE6]/u;

// Columns a string takes in a monospace font: emoji and CJK count as two.
function displayWidth(text: string) {
  let width = 0;
  for (const { segment } of segmenter.segment(text)) width += WIDE.test(segment) ? 2 : 1;
  return width;
}

// Cell contents of one row, trimmed. Whitespace between the cursor and the
// content counts as content, so typing a space at the end of a cell sticks.
export function parseCells(doc: Text, row: SyntaxNode, cursor: number): Range[] {
  const pipes =
    row.name == "TableDelimiter"
      ? [...doc.sliceString(row.from, row.to)].flatMap((ch, i) => (ch == "|" ? [row.from + i] : []))
      : row.getChildren("TableDelimiter").map((pipe) => pipe.from);

  const segments: Range[] = [];
  let start = row.from;
  for (const pipe of pipes) {
    if (pipe > start || start > row.from) segments.push([start, pipe]);
    start = pipe + 1;
  }
  if (doc.sliceString(start, row.to).trim()) segments.push([start, row.to]);

  return segments.map(([from, to]) => {
    const text = doc.sliceString(from, to);
    const hasCursor = cursor >= from && cursor <= to;
    if (!text.trim()) return hasCursor ? [cursor, cursor] : [from, from];
    let contentFrom = from + text.length - text.trimStart().length;
    let contentTo = to - (text.length - text.trimEnd().length);
    if (hasCursor) {
      contentFrom = Math.min(contentFrom, cursor);
      contentTo = Math.max(contentTo, cursor);
    }
    return [contentFrom, contentTo];
  });
}

export function alignOf(cell: string): Align {
  const spec = cell.trim();
  const left = spec.startsWith(":");
  const right = spec.endsWith(":");
  return left && right ? "center" : right ? "right" : left ? "left" : null;
}

function delimiterSpec(width: number, align: Align) {
  if (align == "center") return ":" + "-".repeat(width - 2) + ":";
  if (align == "right") return "-".repeat(width - 1) + ":";
  if (align == "left") return ":" + "-".repeat(width - 1);
  return "-".repeat(width);
}

function padding(free: number, align: Align): [string, string] {
  if (align == "right") return [" ".repeat(free), ""];
  if (align == "center") return [" ".repeat(Math.floor(free / 2)), " ".repeat(Math.ceil(free / 2))];
  return ["", " ".repeat(free)];
}

// Smallest single change that turns `oldText` at `from` into `newText`.
export function minimalChange(from: number, oldText: string, newText: string): ChangeSpec[] {
  if (oldText == newText) return [];
  const max = Math.min(oldText.length, newText.length);
  let start = 0;
  while (start < max && oldText[start] == newText[start]) start++;
  let end = 0;
  while (end < max - start && oldText[oldText.length - 1 - end] == newText[newText.length - 1 - end]) end++;
  return [{ from: from + start, to: from + oldText.length - end, insert: newText.slice(start, newText.length - end) }];
}

function alignTable(doc: Text, table: SyntaxNode, cursor: number): ChangeSpec[] {
  const rows = table.getChildren("TableHeader").concat(table.getChildren("TableDelimiter"), table.getChildren("TableRow"));
  rows.sort((a, b) => a.from - b.from);
  const parsed = rows.map((row) => ({ row, cells: parseCells(doc, row, cursor) }));
  const delimiter = parsed.find(({ row }) => row.name == "TableDelimiter");
  const header = parsed.find(({ row }) => row.name == "TableHeader");
  if (!delimiter || !header) return [];

  const columns = header.cells.length;
  const aligns = delimiter.cells.map(([from, to]) => alignOf(doc.sliceString(from, to)));
  const widths = Array.from({ length: columns }, () => MIN_WIDTH);
  for (const { row, cells } of parsed) {
    if (row == delimiter.row) continue;
    cells.slice(0, columns).forEach(([from, to], i) => {
      widths[i] = Math.max(widths[i], displayWidth(doc.sliceString(from, to)));
    });
  }

  const changes: ChangeSpec[] = [];
  for (const { row, cells } of parsed) {
    if (row == delimiter.row) {
      const text = "| " + widths.map((w, i) => delimiterSpec(w, aligns[i])).join(" | ") + " |";
      changes.push(...minimalChange(row.from, doc.sliceString(row.from, row.to), text));
      continue;
    }
    // New text of the gaps around each cell content. Contents stay untouched.
    const gaps: string[] = [cells.length ? "| " : "|"];
    cells.forEach(([from, to], i) => {
      const free = i < columns ? widths[i] - displayWidth(doc.sliceString(from, to)) : 0;
      const [before, after] = padding(free, aligns[i] ?? null);
      gaps[i] += before;
      gaps.push(after + (i < cells.length - 1 ? " | " : " |"));
    });
    for (let i = cells.length; i < columns; i++) gaps[gaps.length - 1] += " ".repeat(widths[i] + 1) + " |";

    gaps.forEach((gap, i) => {
      const from = i == 0 ? row.from : cells[i - 1][1];
      const to = i == cells.length ? row.to : cells[i][0];
      changes.push(...minimalChange(from, doc.sliceString(from, to), gap));
    });
  }
  return changes;
}

function touchedTables(tr: Transaction, tree: Tree) {
  const tables = new Map<number, SyntaxNode>();
  tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    tree.iterate({
      from: fromB,
      to: toB,
      enter(node) {
        if (node.name != "Table") return;
        tables.set(node.from, node.node);
        return false;
      },
    });
  });
  return [...tables.values()];
}

// Realign the tables a user edit touched, in the same transaction, so a
// single undo step reverts both. Undo/redo, IME composition and changes
// forwarded from the other view (already aligned there) are left alone.
export const tableAlign = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !tr.annotation(Transaction.userEvent) || tr.annotation(syncAnnotation)) return tr;
  if (tr.isUserEvent("undo") || tr.isUserEvent("redo") || tr.isUserEvent("input.type.compose")) return tr;

  const { state } = tr;
  const tree = ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state);
  const cursor = state.selection.main.head;
  const changes = touchedTables(tr, tree).flatMap((table) => alignTable(state.doc, table, cursor));
  return changes.length ? [tr, { changes, sequential: true }] : tr;
});
