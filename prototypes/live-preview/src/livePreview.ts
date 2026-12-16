import { HighlightStyle, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { EditorState, Range, RangeSet } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate, WidgetType } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { tags } from "@lezer/highlight";
import { hrefOf, openLink } from "./links";
import { sampleImage } from "./samples";

const MONO = 'ui-monospace, "DejaVu Sans Mono", monospace';
const TASK = /^\[[ xX]\]$/;

class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }

  eq(other: CheckboxWidget) {
    return other.checked == this.checked;
  }

  toDOM() {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "cm-lp-task";
    box.checked = this.checked;
    box.setAttribute("aria-label", "Done");
    // The file decides whether the box is checked, not the browser's own toggle.
    box.addEventListener("click", (event) => event.preventDefault());
    return box;
  }

  // Let the editor see the mousedown, the plugin's handler toggles the task.
  ignoreEvent() {
    return false;
  }
}

class BulletWidget extends WidgetType {
  eq() {
    return true;
  }

  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-lp-bullet";
    span.textContent = "•";
    return span;
  }
}

class ImageWidget extends WidgetType {
  // `src` is set for images that may be loaded, `note` explains why not.
  constructor(
    readonly alt: string,
    readonly src: string | null,
    readonly note: string,
  ) {
    super();
  }

  eq(other: ImageWidget) {
    return other.alt == this.alt && other.src == this.src && other.note == this.note;
  }

  toDOM(view: EditorView) {
    if (!this.src) {
      const span = document.createElement("span");
      span.className = "cm-lp-image-missing";
      span.textContent = `${this.alt || "Image"} (${this.note})`;
      return span;
    }
    const img = document.createElement("img");
    img.className = "cm-lp-image";
    img.src = this.src;
    img.alt = this.alt;
    // The line gets taller once the image is there; CodeMirror has to remeasure.
    img.addEventListener("load", () => view.requestMeasure());
    return img;
  }

  // A click on the image puts the cursor there, which reveals its source.
  ignoreEvent() {
    return false;
  }
}

// Only images next to the file are loaded. Remote images would let an
// untrusted file report to a server that and when it was opened.
function imageWidget(state: EditorState, node: SyntaxNode) {
  const marks = node.getChildren("LinkMark");
  const alt = marks.length > 1 ? state.doc.sliceString(marks[0].to, marks[1].from) : "";
  const href = hrefOf(state, node);
  if (!href) return new ImageWidget(alt, null, "no path");
  if (/^https?:/i.test(href)) {
    let host = href;
    try {
      host = new URL(href).host;
    } catch {
      // Keep the whole address.
    }
    return new ImageWidget(alt, null, `remote image from ${host} not loaded`);
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return new ImageWidget(alt, null, "not loaded");
  const src = sampleImage(href);
  return new ImageWidget(alt, src ?? null, src ? "" : `${href} not found`);
}

const hide = Decoration.replace({});
const bullet = Decoration.replace({ widget: new BulletWidget() });
const quoteLine = Decoration.line({ class: "cm-lp-quote" });
const codeLine = Decoration.line({ class: "cm-lp-codeblock" });

// Nodes whose children get no decorations of their own (see the switch in build).
const SKIP_CHILDREN = new Set(["Table", "FencedCode", "CodeBlock", "Image", "Autolink"]);

const INLINE_MARKS: Record<string, string> = {
  Emphasis: "EmphasisMark",
  StrongEmphasis: "EmphasisMark",
  Strikethrough: "StrikethroughMark",
  InlineCode: "CodeMark",
};

function build(view: EditorView) {
  const { state } = view;
  const { doc } = state;
  const ranges = state.selection.ranges;
  // Nothing is revealed while the view has no focus, e.g. while typing in the
  // source view next to it.
  const touches = (from: number, to: number) => view.hasFocus && ranges.some((r) => r.from <= to && r.to >= from);
  const lineTouched = (pos: number) => {
    const line = doc.lineAt(pos);
    return touches(line.from, line.to);
  };

  const decos: Range<Decoration>[] = [];
  const atomic: Range<Decoration>[] = [];
  const replace = (from: number, to: number, deco = hide) => {
    if (from >= to) return;
    decos.push(deco.range(from, to));
    atomic.push(deco.range(from, to));
  };
  // A block mark together with the space that separates it from the text.
  const hideBlockMark = (node: SyntaxNode, opening: boolean) => {
    if (opening) replace(node.from, doc.sliceString(node.to, node.to + 1) == " " ? node.to + 1 : node.to);
    else replace(doc.sliceString(node.from - 1, node.from) == " " ? node.from - 1 : node.from, node.to);
  };
  const lines = (from: number, to: number, deco: Decoration) => {
    for (let pos = from; pos <= to; ) {
      const line = doc.lineAt(pos);
      decos.push(deco.range(line.from));
      pos = line.to + 1;
    }
  };

  // Visible ranges are split around tables, so a node that spans several of
  // them (the Document, a long list) is entered once per range. Act on it only
  // once, but still descend: its children in this range are new.
  const seen = new Set<string>();
  for (const visible of view.visibleRanges) {
    syntaxTree(state).iterate({
      from: visible.from,
      to: visible.to,
      enter(ref) {
        const key = `${ref.name}:${ref.from}`;
        if (seen.has(key)) return SKIP_CHILDREN.has(ref.name) ? false : undefined;
        seen.add(key);
        const node = ref.node;

        switch (node.name) {
          // Tables get their own widget (block 3); hiding marks in a row would break the alignment.
          case "Table":
            return false;
          case "FencedCode":
          case "CodeBlock":
            lines(node.from, Math.max(node.from, node.to - 1), codeLine);
            return false;
          case "Blockquote":
            lines(node.from, Math.max(node.from, node.to - 1), quoteLine);
            return;
          case "HeaderMark":
            if (!lineTouched(node.from)) hideBlockMark(node, node.from == node.parent!.from);
            return;
          case "QuoteMark":
            if (!lineTouched(node.from)) hideBlockMark(node, true);
            return;
          case "ListMark": {
            const item = node.parent!;
            if (item.parent?.name != "BulletList" || lineTouched(node.from)) return;
            if (item.getChild("Task")) hideBlockMark(node, true);
            else replace(node.from, node.to, bullet);
            return;
          }
          // Shown as source only when the cursor touches `[ ]` itself, so the box
          // stays clickable while you type in the rest of the line.
          case "TaskMarker": {
            const text = doc.sliceString(node.from, node.to);
            if (TASK.test(text) && !touches(node.from, node.to)) {
              replace(node.from, node.to, Decoration.replace({ widget: new CheckboxWidget(text != "[ ]") }));
            }
            return;
          }
          case "Image":
            if (!touches(node.from, node.to)) replace(node.from, node.to, Decoration.replace({ widget: imageWidget(state, node) }));
            return false;
          case "Link": {
            const marks = node.getChildren("LinkMark");
            if (marks.length < 2 || touches(node.from, node.to)) return;
            replace(marks[0].from, marks[0].to);
            replace(marks[1].from, node.to);
            const href = hrefOf(state, node);
            const attributes: Record<string, string> = href ? { "data-href": href } : {};
            decos.push(Decoration.mark({ class: "cm-lp-link", attributes }).range(marks[0].to, marks[1].from));
            return;
          }
          case "Autolink":
          case "URL": {
            // Bare URLs inside a Link or Image are its target, handled above.
            if (node.name == "URL" && ["Link", "Image", "Autolink"].includes(node.parent?.name ?? "")) return;
            if (touches(node.from, node.to)) return false;
            for (const mark of node.getChildren("LinkMark")) replace(mark.from, mark.to);
            const href = hrefOf(state, node);
            const url = node.name == "URL" ? node : node.getChild("URL");
            if (href && url) decos.push(Decoration.mark({ class: "cm-lp-link", attributes: { "data-href": href } }).range(url.from, url.to));
            return false;
          }
          default: {
            const markName = INLINE_MARKS[node.name];
            if (markName && !touches(node.from, node.to)) {
              for (const mark of node.getChildren(markName)) replace(mark.from, mark.to);
            }
          }
        }
      },
    });
  }
  return { decorations: Decoration.set(decos, true), atomic: Decoration.set(atomic, true) };
}

function toggleTask(view: EditorView, box: HTMLElement) {
  const pos = view.posAtDOM(box);
  const text = view.state.sliceDoc(pos, pos + 3);
  if (!TASK.test(text)) return false;
  view.dispatch({ changes: { from: pos + 1, to: pos + 2, insert: text == "[ ]" ? "x" : " " }, userEvent: "input" });
  return true;
}

const livePreviewPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    atomic: DecorationSet;

    constructor(view: EditorView) {
      ({ decorations: this.decorations, atomic: this.atomic } = build(view));
    }

    update(update: ViewUpdate) {
      const treeChanged = syntaxTree(update.state) != syntaxTree(update.startState);
      if (update.docChanged || update.viewportChanged || update.selectionSet || update.focusChanged || treeChanged) {
        ({ decorations: this.decorations, atomic: this.atomic } = build(update.view));
      }
    }
  },
  {
    decorations: (plugin) => plugin.decorations,
    eventHandlers: {
      // mousedown, not click: by the time of a click the cursor has moved into
      // the link and revealed its source, so the text under the mouse has moved.
      mousedown(event, view) {
        if (event.button != 0) return false;
        const target = event.target as HTMLElement;
        if (target.matches("input.cm-lp-task")) {
          event.preventDefault();
          return toggleTask(view, target);
        }
        const link = target.closest<HTMLElement>("[data-href]");
        if (!link) return false;
        event.preventDefault();
        openLink(link.dataset.href!);
        return true;
      },
    },
  },
);

// The cursor jumps over hidden marks instead of stopping invisibly inside them.
const atomicMarks = EditorView.atomicRanges.of((view) => view.plugin(livePreviewPlugin)?.atomic ?? RangeSet.empty);

const previewHighlight = HighlightStyle.define([
  { tag: tags.heading1, fontSize: "1.6em", fontWeight: "bold" },
  { tag: tags.heading2, fontSize: "1.35em", fontWeight: "bold" },
  { tag: tags.heading3, fontSize: "1.15em", fontWeight: "bold" },
  { tag: [tags.heading4, tags.heading5, tags.heading6], fontWeight: "bold" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strong, fontWeight: "bold" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: tags.monospace, fontFamily: MONO, fontSize: "0.9em", background: "#0000000d" },
  { tag: [tags.link, tags.url], color: "#2563a8" },
  { tag: tags.quote, color: "#555" },
  { tag: [tags.processingInstruction, tags.labelName, tags.contentSeparator], color: "#999" },
]);

const previewTheme = EditorView.theme({
  ".cm-content": { fontFamily: "system-ui, sans-serif", lineHeight: "1.6" },
  ".cm-lp-link": { textDecoration: "underline", cursor: "pointer" },
  ".cm-lp-task": { margin: "0 0.4em 0 0", verticalAlign: "middle", cursor: "pointer" },
  ".cm-lp-bullet": { display: "inline-block", width: "1ch", color: "#555" },
  ".cm-lp-quote": { borderLeft: "3px solid #ccc", paddingLeft: "0.75em" },
  ".cm-lp-codeblock": { fontFamily: MONO, fontSize: "0.9em", background: "#0000000d" },
  ".cm-lp-image": { display: "inline-block", maxWidth: "100%", maxHeight: "20em", verticalAlign: "bottom" },
  ".cm-lp-image-missing": { color: "#666", fontStyle: "italic", border: "1px dashed #aaa", padding: "0 0.3em" },
});

export const livePreview = [livePreviewPlugin, atomicMarks, syntaxHighlighting(previewHighlight), previewTheme];
