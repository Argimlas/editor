import { defaultKeymap, history, historyKeymap, redo, undo } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { OPEN_FILE_EVENT, sourceLinkClick } from "./links";
import { livePreview } from "./livePreview";
import { sampleText } from "./samples";
import { lockScroll } from "./scrollLock";
import { syncDispatch } from "./sync";
import { tableAlign } from "./tableAlign";
import { tableScroll } from "./tableScroll";
import { focusCellAt, isInTable, tableWidget } from "./tableWidget";
import "./style.css";

type Mode = "source" | "split" | "preview";

const panes = document.querySelector<HTMLElement>("#panes")!;
const lockBox = document.querySelector<HTMLInputElement>("#lock-scroll")!;
const modeButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-mode]")];

const markdownBase = [markdown({ base: markdownLanguage }), EditorView.lineWrapping, tableAlign];

// The source view owns the one undo history; the preview view forwards its
// undo keys there. Same bindings as historyKeymap.
const previewHistoryKeymap = keymap.of([
  { key: "Mod-z", run: () => undo(sourceView), preventDefault: true },
  { key: "Mod-y", mac: "Mod-Shift-z", run: () => redo(sourceView), preventDefault: true },
  { linux: "Ctrl-Shift-z", run: () => redo(sourceView), preventDefault: true },
]);

// No drawSelection(): its cursor and selection layer sits above the whole
// editor and would not follow or be clipped by a scrolled table line.
function sourceState(doc: string) {
  return EditorState.create({
    doc,
    extensions: [
      history(),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      markdownBase,
      syntaxHighlighting(defaultHighlightStyle),
      tableScroll,
      sourceLinkClick,
    ],
  });
}

function previewState(doc: string) {
  return EditorState.create({
    doc,
    extensions: [
      previewHistoryKeymap,
      keymap.of(defaultKeymap),
      markdownBase,
      livePreview,
      tableWidget({ undo: () => undo(sourceView), redo: () => redo(sourceView) }),
    ],
  });
}

const sample = sampleText("sample.md")!;

const sourceView: EditorView = new EditorView({
  parent: document.querySelector("#source")!,
  state: sourceState(sample),
  dispatchTransactions: (trs, view) => syncDispatch(trs, view, () => previewView),
});

const previewView: EditorView = new EditorView({
  parent: document.querySelector("#preview")!,
  state: previewState(sample),
  dispatchTransactions: (trs, view) => syncDispatch(trs, view, () => sourceView),
});

// A relative .md link was clicked. setState is no transaction, so nothing is
// forwarded; both views get the new file and a fresh history.
window.addEventListener(OPEN_FILE_EVENT, (event) => {
  const path = (event as CustomEvent<string>).detail;
  const text = sampleText(path);
  if (text == null) {
    console.warn("File not found:", path);
    return;
  }
  sourceView.setState(sourceState(text));
  previewView.setState(previewState(text));
});

// The view the user last worked in, for Ctrl+E in split mode.
let active = sourceView;
for (const view of [sourceView, previewView]) {
  view.dom.addEventListener("focusin", () => (active = view));
}

const syncScroll = lockScroll(sourceView, previewView, () => lockBox.checked);
lockBox.addEventListener("change", syncScroll);

function setMode(mode: Mode) {
  panes.dataset.mode = mode;
  for (const button of modeButtons) button.setAttribute("aria-pressed", String(button.dataset.mode == mode));
  // A view that was hidden has stale measurements.
  sourceView.requestMeasure();
  previewView.requestMeasure();
  requestAnimationFrame(syncScroll);
}

// Ctrl+E: from source to preview and back, keeping the cursor in place.
// From split it goes to the single view of the other side.
function toggleMode() {
  const mode = panes.dataset.mode as Mode;
  const from = mode == "source" ? sourceView : mode == "preview" ? previewView : active;
  const to = from == sourceView ? previewView : sourceView;
  setMode(to == sourceView ? "source" : "preview");
  to.dispatch({ selection: from.state.selection, scrollIntoView: true });
  to.focus();
  // Cursor in a table: open that cell once the preview has drawn it.
  const head = from.state.selection.main.head;
  if (to == previewView && isInTable(to.state, head)) {
    to.requestMeasure({ read: () => null, write: () => focusCellAt(to, head) });
  }
}

for (const button of modeButtons) {
  button.addEventListener("click", () => {
    setMode(button.dataset.mode as Mode);
    active.focus();
  });
}

document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() == "e") {
    event.preventDefault();
    toggleMode();
  }
});

setMode("split");
