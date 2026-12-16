use std::ops::Range;

use pulldown_cmark::{Event, Parser, Tag};

/// Removes CriticMarkup comments `{>>…<<}` and unwraps highlights `{==…==}`,
/// leaving code spans and code blocks untouched.
pub fn strip_comments(markdown: &str) -> String {
    let code = code_ranges(markdown);
    let in_code = |i: usize| code.iter().any(|r| r.contains(&i));

    let mut out = String::with_capacity(markdown.len());
    let mut copied = 0;
    let mut search = 0;
    while let Some(found) = markdown[search..].find('{') {
        let start = search + found;
        match markup_at(&markdown[start..]) {
            Some((len, kept)) if !in_code(start) => {
                out.push_str(&markdown[copied..start]);
                out.push_str(kept);
                copied = start + len;
                search = copied;
            }
            _ => search = start + 1,
        }
    }
    out.push_str(&markdown[copied..]);
    out
}

/// Length of the markup at the start of `text` and the part of it to keep.
fn markup_at(text: &str) -> Option<(usize, &str)> {
    let (open, close, keep_inner) = if text.starts_with("{>>") {
        ("{>>", "<<}", false)
    } else if text.starts_with("{==") {
        ("{==", "==}", true)
    } else {
        return None;
    };
    let inner_len = text[open.len()..].find(close)?;
    let inner = &text[open.len()..open.len() + inner_len];
    let len = open.len() + inner_len + close.len();
    Some((len, if keep_inner { inner } else { "" }))
}

fn code_ranges(markdown: &str) -> Vec<Range<usize>> {
    Parser::new_ext(markdown, crate::markdown_options())
        .into_offset_iter()
        .filter_map(|(event, range)| match event {
            Event::Code(_) | Event::Start(Tag::CodeBlock(_)) => Some(range),
            _ => None,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::strip_comments;

    #[test]
    fn removes_comment() {
        assert_eq!(strip_comments("a{>>note<<} b"), "a b");
    }

    #[test]
    fn unwraps_highlight_and_drops_its_comment() {
        assert_eq!(strip_comments("x {==über==}{>>why?<<} y"), "x über y");
    }

    #[test]
    fn keeps_inline_code() {
        assert_eq!(strip_comments("`{>>kept<<}` a{>>gone<<}"), "`{>>kept<<}` a");
    }

    #[test]
    fn keeps_fenced_code() {
        let md = "```\n{==x==}{>>kept<<}\n```\n";
        assert_eq!(strip_comments(md), md);
    }

    #[test]
    fn removes_comment_containing_code() {
        assert_eq!(strip_comments("a{>>see `x`<<}"), "a");
    }

    #[test]
    fn leaves_unclosed_markup() {
        assert_eq!(strip_comments("a {>>open"), "a {>>open");
    }
}
