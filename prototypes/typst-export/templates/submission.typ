#import "@preview/cmarker:0.1.10"

#let checkbox(checked) = box(
  stroke: 0.5pt,
  width: 0.7em,
  height: 0.7em,
  inset: 0.15em,
  if checked { box(fill: black, width: 100%, height: 100%) },
)

#let (meta, body) = cmarker.render-with-metadata(
  sys.inputs.markdown,
  metadata-block: "frontmatter-yaml",
  // Raw Typst in a Markdown file is code from an untrusted source.
  raw-typst: false,
  task-list-marker: checkbox,
  // Unknown tags would print their body as text.
  html: (
    script: ("raw-text", (attrs, body) => none),
    style: ("raw-text", (attrs, body) => none),
  ),
  // Image paths must resolve relative to the Markdown file, not cmarker's package.
  scope: (image: (source, ..args) => image(source, ..args)),
)
#let meta = if meta == none { (:) } else { meta }
#let field(key) = meta.at(key, default: none)

#set document(
  title: field("title"),
  author: if field("author") != none { str(field("author")) } else { () },
)
#set page(paper: "a4", margin: 2.5cm, numbering: "1 / 1")
#set text(font: "Libertinus Serif", size: 11pt, lang: meta.at("lang", default: "de"))
#set par(justify: true)
#set heading(numbering: "1.")
#show figure.where(kind: table): set figure.caption(position: top)

#if field("title") != none {
  align(center)[
    #text(17pt, weight: "bold", field("title"))
    #v(0.3em, weak: true)
    #(("author", "group", "date").map(field).filter(v => v != none).map(str).join[ · ])
  ]
  v(1.5em)
}

#body
