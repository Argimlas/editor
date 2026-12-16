import { EditorView } from "@codemirror/view";

// Height inside the document at the top edge of the visible area.
function topHeight(view: EditorView) {
  return view.scrollDOM.getBoundingClientRect().top - view.documentTop;
}

function atBottom(view: EditorView) {
  const { scrollTop, clientHeight, scrollHeight } = view.scrollDOM;
  return scrollTop + clientHeight >= scrollHeight - 1;
}

// Scroll `to` so the document position at the top of `from` is at its top too.
// Positions, not pixels: the two views render the same text at different heights.
function follow(from: EditorView, to: EditorView) {
  if (to.scrollDOM.clientHeight == 0) return; // hidden
  if (atBottom(from)) {
    to.scrollDOM.scrollTop = to.scrollDOM.scrollHeight;
    return;
  }
  const height = topHeight(from);
  const block = from.lineBlockAtHeight(height);
  const fraction = block.height ? (height - block.top) / block.height : 0;
  const target = to.lineBlockAt(block.from);
  to.scrollDOM.scrollTop += target.top + fraction * target.height - topHeight(to);
}

// Only the view the user last touched leads, so the follower's own scroll
// event does not feed back and make both views jitter.
export function lockScroll(a: EditorView, b: EditorView, locked: () => boolean) {
  let leader = a;
  const pairs: [EditorView, EditorView][] = [
    [a, b],
    [b, a],
  ];
  for (const [view, other] of pairs) {
    for (const type of ["wheel", "pointerdown", "keydown", "touchstart", "focusin"]) {
      view.dom.addEventListener(type, () => (leader = view), { passive: true });
    }
    view.scrollDOM.addEventListener("scroll", () => {
      if (locked() && leader == view) follow(view, other);
    });
  }
  // Align the follower right away, e.g. when the lock is switched on.
  return () => {
    if (locked()) follow(leader, leader == a ? b : a);
  };
}
