import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import sample from "./sample.md?raw";
import { tableAlign } from "./tableAlign";
import { tableScroll } from "./tableScroll";
import "./style.css";

// No drawSelection(): its cursor and selection layer sits above the whole
// editor and would not follow or be clipped by a scrolled table line.
new EditorView({
  parent: document.querySelector("#editor")!,
  state: EditorState.create({
    doc: sample,
    extensions: [
      history(),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      markdown({ base: markdownLanguage }),
      syntaxHighlighting(defaultHighlightStyle),
      EditorView.lineWrapping,
      tableScroll,
      tableAlign,
    ],
  }),
});
