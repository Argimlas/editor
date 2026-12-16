import { syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

export const OPEN_FILE_EVENT = "open-file";

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const WEB = /^(https?|mailto):/i;

// Target of a Link, Autolink or bare URL node, or null for reference links.
export function hrefOf(state: EditorState, node: SyntaxNode): string | null {
  const url = node.name == "URL" ? node : node.getChild("URL");
  if (!url) return null;
  // `[a](<path with spaces.md>)`: the angle brackets belong to the syntax.
  const text = state.doc.sliceString(url.from, url.to).trim().replace(/^<(.*)>$/, "$1");
  // GFM turns "www.example.com" into a link without a scheme.
  return node.name == "URL" && /^www\./i.test(text) ? `https://${text}` : text;
}

// The innermost link around `pos`.
export function linkAt(state: EditorState, pos: number): string | null {
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent) {
    if (node.name == "Link" || node.name == "Autolink") return hrefOf(state, node);
    if (node.name == "URL" && node.parent?.name != "Link" && node.parent?.name != "Image") return hrefOf(state, node);
  }
  return null;
}

// Only web and mail links leave the app, other schemes (javascript:, file:,
// data:, …) are ignored, so an untrusted file can't run code via a link.
export function openLink(href: string) {
  if (WEB.test(href)) {
    window.open(href, "_blank", "noopener,noreferrer");
  } else if (!SCHEME.test(href) && /\.md$/i.test(href.split(/[?#]/)[0])) {
    window.dispatchEvent(new CustomEvent(OPEN_FILE_EVENT, { detail: href }));
  } else {
    console.warn("Link not opened:", href);
  }
}

// Source view: Ctrl+click (Cmd+click on macOS) opens a link, a plain click places the cursor.
export const sourceLinkClick = EditorView.domEventHandlers({
  mousedown(event, view) {
    if (event.button != 0 || !(event.ctrlKey || event.metaKey)) return false;
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
    const href = pos == null ? null : linkAt(view.state, pos);
    if (!href) return false;
    event.preventDefault();
    openLink(href);
    return true;
  },
});
