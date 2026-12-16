import { cursorLineEnd, cursorLineStart, selectLineEnd, selectLineStart } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { EditorState, Prec, Range, StateField } from "@codemirror/state";
import {
  Command,
  Decoration,
  DecorationSet,
  EditorView,
  keymap,
  ViewPlugin,
  ViewUpdate,
  WidgetType,
} from "@codemirror/view";

const TABLE_ATTR = "data-table";
const CURSOR_MARGIN = 24;
const PAD_VAR = "--table-pad";

class ScrollbarWidget extends WidgetType {
  constructor(readonly table: number) {
    super();
  }

  eq(other: ScrollbarWidget) {
    return other.table == this.table;
  }

  toDOM() {
    const bar = document.createElement("div");
    bar.className = "cm-table-scrollbar";
    bar.setAttribute(TABLE_ATTR, String(this.table));
    bar.appendChild(document.createElement("div"));
    return bar;
  }

  ignoreEvent() {
    return true;
  }
}

function buildDecorations(state: EditorState): DecorationSet {
  const decos: Range<Decoration>[] = [];
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name != "Table") return;
      const line = Decoration.line({
        class: "cm-table-line",
        attributes: { [TABLE_ATTR]: String(node.from) },
      });
      const first = state.doc.lineAt(node.from);
      // The Table node may or may not include the trailing newline.
      const last = state.doc.lineAt(Math.max(node.from, node.to - 1));
      for (let n = first.number; n <= last.number; n++) {
        decos.push(line.range(state.doc.line(n).from));
      }
      const bar = Decoration.widget({
        widget: new ScrollbarWidget(node.from),
        block: true,
        side: 1,
      });
      decos.push(bar.range(last.to));
      return false;
    },
  });
  return Decoration.set(decos, true);
}

// Block widgets must come from a state field, not from a view plugin.
const tableDecorations = StateField.define<DecorationSet>({
  create: buildDecorations,
  update(decos, tr) {
    const treeChanged = syntaxTree(tr.state) != syntaxTree(tr.startState);
    return tr.docChanged || treeChanged ? buildDecorations(tr.state) : decos;
  },
  provide: (field) => EditorView.decorations.from(field),
});

function groupOf(el: Element): string | null {
  return el.getAttribute(TABLE_ATTR);
}

const scrollSync = ViewPlugin.fromClass(
  class {
    // Horizontal scroll offset per table, keyed by the table's start position.
    offsets = new Map<number, number>();
    followCursor = false;

    constructor(readonly view: EditorView) {
      view.contentDOM.addEventListener("scroll", this.onScroll, true);
      view.contentDOM.addEventListener("wheel", this.onWheel, { passive: false });
      this.schedule();
    }

    destroy() {
      this.view.contentDOM.removeEventListener("scroll", this.onScroll, true);
      this.view.contentDOM.removeEventListener("wheel", this.onWheel);
    }

    // WebKit derives the wheel step from the scroller's size, and a single
    // table line is tiny, so Shift+wheel would crawl. Scroll by the event's delta instead.
    onWheel = (event: WheelEvent) => {
      if (!event.shiftKey) return;
      const el = (event.target as Element).closest<HTMLElement>(`[${TABLE_ATTR}]`);
      const delta = event.deltaX || event.deltaY;
      if (!el || !delta) return;
      const unit = event.deltaMode == WheelEvent.DOM_DELTA_LINE ? 40 : event.deltaMode == WheelEvent.DOM_DELTA_PAGE ? el.clientWidth : 1;
      event.preventDefault();
      el.scrollLeft += delta * unit;
    };

    update(update: ViewUpdate) {
      if (update.docChanged) {
        const mapped = new Map<number, number>();
        for (const [pos, offset] of this.offsets) {
          mapped.set(update.changes.mapPos(pos), offset);
        }
        this.offsets = mapped;
      }
      if (update.selectionSet || update.docChanged) this.followCursor = true;
      if (update.docChanged || update.viewportChanged || update.geometryChanged || update.selectionSet) {
        this.schedule();
      }
    }

    onScroll = (event: Event) => {
      const target = event.target as HTMLElement;
      const group = groupOf(target);
      if (group == null) return;
      this.offsets.set(Number(group), target.scrollLeft);
      this.applyOffset(group, target.scrollLeft);
    };

    applyOffset(group: string, offset: number) {
      for (const el of this.view.contentDOM.querySelectorAll<HTMLElement>(`[${TABLE_ATTR}="${group}"]`)) {
        if (Math.abs(el.scrollLeft - offset) > 0.5) el.scrollLeft = offset;
      }
    }

    schedule() {
      this.view.requestMeasure({
        key: this,
        read: (view) => this.measure(view),
        write: (m) => this.write(m),
      });
    }

    measure(view: EditorView) {
      // Text width of each line, and the widest line per table. Not scrollWidth:
      // it never drops below clientWidth, so short lines would be measured too wide.
      const range = document.createRange();
      const lines = [...view.contentDOM.querySelectorAll<HTMLElement>(".cm-table-line")].map((el) => {
        range.selectNodeContents(el);
        const width = range.getBoundingClientRect().right - el.getBoundingClientRect().left + el.scrollLeft;
        return { el, group: groupOf(el)!, width };
      });
      const widest = new Map<string, number>();
      for (const { group, width } of lines) widest.set(group, Math.max(widest.get(group) ?? 0, width));
      const first = lines[0]?.el;
      const clientWidth = first ? first.clientWidth - parseFloat(getComputedStyle(first).paddingRight) : 0;

      let cursorTarget: { group: string; offset: number } | null = null;
      if (this.followCursor) {
        this.followCursor = false;
        cursorTarget = this.measureCursor(view);
      }
      return { lines, widest, clientWidth, cursorTarget };
    }

    measureCursor(view: EditorView) {
      const head = view.state.selection.main.head;
      const { node } = view.domAtPos(head);
      const el = node instanceof Element ? node : node.parentElement;
      const line = el?.closest<HTMLElement>(".cm-table-line");
      const caret = view.coordsAtPos(head);
      if (!line || !caret) return null;

      const box = line.getBoundingClientRect();
      let offset = line.scrollLeft;
      if (caret.left < box.left + CURSOR_MARGIN) {
        offset -= box.left + CURSOR_MARGIN - caret.left;
      } else if (caret.right > box.right - CURSOR_MARGIN) {
        offset += caret.right - (box.right - CURSOR_MARGIN);
      }
      return { group: groupOf(line)!, offset: Math.max(0, offset) };
    }

    write({ lines, widest, clientWidth, cursorTarget }: ReturnType<typeof this.measure>) {
      // Pad shorter lines so every line of a table can scroll as far as the widest.
      for (const { el, group, width } of lines) {
        el.style.setProperty(PAD_VAR, `${widest.get(group)! - width}px`);
      }
      for (const bar of this.view.contentDOM.querySelectorAll<HTMLElement>(".cm-table-scrollbar")) {
        const extra = (widest.get(groupOf(bar)!) ?? 0) - clientWidth;
        bar.classList.toggle("cm-table-scrollbar-hidden", extra <= 0);
        (bar.firstElementChild as HTMLElement).style.width = `${bar.clientWidth + extra}px`;
      }
      if (cursorTarget) this.offsets.set(Number(cursorTarget.group), cursorTarget.offset);
      for (const [pos, offset] of this.offsets) this.applyOffset(String(pos), offset);
    }
  },
);

const theme = EditorView.baseTheme({
  // Flex items default to min-width: auto, so the widest unwrapped table
  // line would stretch the whole content and stop prose from wrapping.
  ".cm-content": { minWidth: "0" },
  ".cm-table-line": {
    whiteSpace: "pre",
    overflowX: "auto",
    paddingRight: `${CURSOR_MARGIN}px`,
    scrollbarWidth: "none",
  },
  ".cm-table-line::-webkit-scrollbar": { display: "none" },
  ".cm-table-line::after": {
    content: '""',
    display: "inline-block",
    width: `var(${PAD_VAR}, 0px)`,
  },
  // Fixed height: overlay scrollbars (GTK, Chromium) take no space of their own.
  ".cm-table-scrollbar": {
    overflowX: "auto",
    height: "12px",
    background: "#0000000d",
  },
  ".cm-table-scrollbar > div": { height: "1px" },
  ".cm-table-scrollbar-hidden": { visibility: "hidden", height: "0" },
});

function inTable(state: EditorState) {
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(state.selection.main.head, -1); node; node = node.parent) {
    if (node.name == "Table") return true;
  }
  return false;
}

function onlyInTable(command: Command): Command {
  return (view) => inTable(view.state) && command(view);
}

// With line wrapping on, Home/End stop at the visible edge of a line.
// Inside a table they should go to the real start and end of the row.
const tableKeymap = Prec.high(
  keymap.of([
    { key: "Home", run: onlyInTable(cursorLineStart), shift: onlyInTable(selectLineStart) },
    { key: "End", run: onlyInTable(cursorLineEnd), shift: onlyInTable(selectLineEnd) },
  ]),
);

export const tableScroll = [tableDecorations, scrollSync, tableKeymap, theme];
