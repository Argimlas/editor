use std::ops::Range;

use pulldown_cmark::{Event, Parser, Tag, TagEnd};

/// Turns Pandoc captions into HTML figures, the only captions cmarker knows:
/// a lone image with alt text becomes a figure with that text as caption, and
/// a paragraph starting with `Table:` or `:` next to a table becomes its
/// caption. `{#id}` after the image or at the end of the caption sets the label.
pub fn pandoc_to_figures(markdown: &str) -> String {
    let blocks = top_level_blocks(markdown);
    let mut used_as_caption = vec![false; blocks.len()];
    let mut edits: Vec<(Range<usize>, String)> = Vec::new();

    for (i, block) in blocks.iter().enumerate() {
        match block {
            Block::Table(table) => {
                let neighbours = [Some(i + 1), i.checked_sub(1)];
                let caption = neighbours.into_iter().flatten().find_map(|j| match blocks.get(j) {
                    Some(Block::Paragraph { range, .. })
                        if !used_as_caption[j] && only_space_between(markdown, table, range) =>
                    {
                        table_caption(&markdown[range.clone()]).map(|caption| (j, range, caption))
                    }
                    _ => None,
                });
                if let Some((j, range, (caption, id))) = caption {
                    used_as_caption[j] = true;
                    let whole = table.start.min(range.start)..table.end.max(range.end);
                    edits.push((whole, figure(id, caption, &markdown[table.clone()], true)));
                }
            }
            Block::Paragraph { range, image: Some(image) } => {
                if let Some(html) = image_figure(markdown, range, image) {
                    edits.push((range.clone(), html));
                }
            }
            Block::Paragraph { image: None, .. } => {}
        }
    }

    edits.sort_by_key(|(range, _)| range.start);
    let mut out = String::with_capacity(markdown.len());
    let mut copied = 0;
    for (range, html) in edits {
        out.push_str(&markdown[copied..range.start]);
        out.push_str(&html);
        copied = range.end;
    }
    out.push_str(&markdown[copied..]);
    out
}

enum Block {
    Table(Range<usize>),
    Paragraph { range: Range<usize>, image: Option<Image> },
}

struct Image {
    range: Range<usize>,
    alt: Range<usize>,
}

fn top_level_blocks(markdown: &str) -> Vec<Block> {
    let mut blocks = Vec::new();
    let mut depth = 0;
    let mut in_image = false;
    for (event, range) in Parser::new_ext(markdown, crate::markdown_options()).into_offset_iter() {
        match event {
            Event::Start(tag) => {
                match (&tag, depth, blocks.last_mut()) {
                    (Tag::Paragraph, 0, _) => blocks.push(Block::Paragraph { range, image: None }),
                    (Tag::Table(_), 0, _) => blocks.push(Block::Table(range)),
                    (Tag::Image { .. }, 1, Some(Block::Paragraph { image: image @ None, .. })) => {
                        in_image = true;
                        *image = Some(Image { alt: range.end..range.end, range });
                    }
                    _ if in_image => extend_alt(&mut blocks, range),
                    _ => {}
                }
                depth += 1;
            }
            Event::End(end) => {
                depth -= 1;
                if in_image && end == TagEnd::Image && depth == 1 {
                    in_image = false;
                } else if in_image {
                    extend_alt(&mut blocks, range);
                }
            }
            _ if in_image => extend_alt(&mut blocks, range),
            _ => {}
        }
    }
    blocks
}

fn extend_alt(blocks: &mut [Block], range: Range<usize>) {
    if let Some(Block::Paragraph { image: Some(image), .. }) = blocks.last_mut() {
        if image.alt.is_empty() {
            image.alt = range;
        } else {
            image.alt.end = image.alt.end.max(range.end);
        }
    }
}

fn image_figure(markdown: &str, paragraph: &Range<usize>, image: &Image) -> Option<String> {
    if image.alt.is_empty() {
        return None;
    }
    let source = &markdown[image.range.clone()];
    let rest = markdown[paragraph.clone()].trim().strip_prefix(source)?;
    let id = if rest.is_empty() { None } else { Some(parse_id(rest)?) };
    Some(figure(id, &markdown[image.alt.clone()], source, false))
}

fn table_caption(paragraph: &str) -> Option<(&str, Option<&str>)> {
    let text = paragraph.trim();
    let rest = ["Table:", "table:", ":"]
        .into_iter()
        .find_map(|prefix| text.strip_prefix(prefix))?
        .trim();
    let labelled = rest.rfind(" {#").and_then(|start| {
        parse_id(&rest[start + 1..]).map(|id| (rest[..start].trim_end(), Some(id)))
    });
    let (caption, id) = labelled.unwrap_or((rest, None));
    (!caption.is_empty()).then_some((caption, id))
}

fn parse_id(attribute: &str) -> Option<&str> {
    let id = attribute.strip_prefix("{#")?.strip_suffix('}')?;
    let valid = !id.is_empty() && id.chars().all(|c| c.is_alphanumeric() || "_-:.".contains(c));
    valid.then_some(id)
}

fn only_space_between(markdown: &str, a: &Range<usize>, b: &Range<usize>) -> bool {
    let between = if a.end <= b.start { a.end..b.start } else { b.end..a.start };
    markdown[between].trim().is_empty()
}

fn figure(id: Option<&str>, caption: &str, body: &str, caption_first: bool) -> String {
    let open = id.map_or("<figure>".to_string(), |id| format!("<figure id=\"{id}\">"));
    let caption = format!("<figcaption>\n\n{caption}\n\n</figcaption>");
    let body = body.trim_end();
    let (first, second) = if caption_first { (caption.as_str(), body) } else { (body, caption.as_str()) };
    format!("{open}\n\n{first}\n\n{second}\n\n</figure>\n\n")
}

#[cfg(test)]
mod tests {
    use super::pandoc_to_figures as convert;

    const TABLE: &str = "| a | b |\n|---|---|\n| 1 | 2 |\n";

    #[test]
    fn lone_image_becomes_figure() {
        assert_eq!(
            convert("![A *nice* cat](cat.png)\n"),
            "<figure>\n\n![A *nice* cat](cat.png)\n\n<figcaption>\n\nA *nice* cat\n\n</figcaption>\n\n</figure>\n\n"
        );
    }

    #[test]
    fn image_label_sets_id() {
        assert!(convert("![Cat](cat.png){#fig:cat}\n").starts_with("<figure id=\"fig:cat\">"));
    }

    #[test]
    fn inline_image_stays() {
        let md = "See ![cat](cat.png) here.\n";
        assert_eq!(convert(md), md);
    }

    #[test]
    fn image_without_alt_stays() {
        let md = "![](cat.png)\n";
        assert_eq!(convert(md), md);
    }

    #[test]
    fn image_with_space_before_label_stays() {
        let md = "![Cat](cat.png) {#fig:cat}\n";
        assert_eq!(convert(md), md);
    }

    #[test]
    fn caption_after_table_with_label() {
        let out = convert(&format!("{TABLE}\n: Results {{#tbl:res}}\n"));
        assert!(out.starts_with("<figure id=\"tbl:res\">\n\n<figcaption>\n\nResults\n\n</figcaption>"));
        assert!(out.contains("| 1 | 2 |"));
        assert!(!out.contains(": Results"));
    }

    #[test]
    fn caption_before_table() {
        let out = convert(&format!("Table: Results\n\n{TABLE}"));
        assert!(out.starts_with("<figure>\n\n<figcaption>\n\nResults\n\n</figcaption>"));
    }

    #[test]
    fn colon_paragraph_away_from_table_stays() {
        let md = ": not a caption\n\nText\n";
        assert_eq!(convert(md), md);
    }

    #[test]
    fn image_in_list_stays() {
        let md = "- ![Cat](cat.png)\n";
        assert_eq!(convert(md), md);
    }
}
