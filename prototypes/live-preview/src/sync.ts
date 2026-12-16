import { Annotation, Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

// Marks a change that was forwarded from the other view, so it is not sent back
// and doc-changing filters (table alignment) don't run on it a second time.
export const syncAnnotation = Annotation.define<boolean>();

// Pattern from https://codemirror.net/examples/split/: each view applies its
// own transactions and forwards document changes to the other view.
export function syncDispatch(trs: readonly Transaction[], view: EditorView, other: () => EditorView) {
  view.update(trs);
  for (const tr of trs) {
    if (tr.changes.empty || tr.annotation(syncAnnotation)) continue;
    const annotations: Annotation<unknown>[] = [syncAnnotation.of(true)];
    const userEvent = tr.annotation(Transaction.userEvent);
    if (userEvent) annotations.push(Transaction.userEvent.of(userEvent));
    other().dispatch({ changes: tr.changes, annotations });
  }
  if (import.meta.env.DEV && !view.state.doc.eq(other().state.doc)) {
    console.error("Views out of sync", { view: view.state.doc.toString(), other: other().state.doc.toString() });
  }
}
