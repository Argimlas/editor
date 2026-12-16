---
title: Exercise Sheet 3
author: Jane Doe
group: Group B
date: 2026-12-10
lang: en
---

# Introduction

Plain prose with *emphasis*, **strong**, ~strike~, `inline code` and a [link](https://typst.app). "Smart quotes", „German quotes“, an ellipsis... and a dash -- like this. See [the results section](#results) or [@results].

A footnote follows here.[^note]

[^note]: The footnote text.

## Lists

- Bullet one
- Bullet two
  1. Nested numbered
  2. Second

- [ ] Open task
- [x] Done task

# Results

| Left | Center | Right |
|:-----|:------:|------:|
| a    | b      | 1.5   |
| pipe \| escaped | ü | 10 |

: Pandoc caption *after* the table {#tbl:align}

Table: Pandoc caption before the table

| Key | Value |
|-----|-------|
| x   | 1     |

As shown in [@tbl:align], with an inline ![icon](sample-figure.svg) image that stays inline.

![Pandoc implicit figure with *formatted* caption](sample-figure.svg){#fig:box}

See [@fig:box].

![](sample-figure.svg)

The image above has no alt text, so it has no caption.

## Code

```rust
fn main() {
    println!("hello");
}
```

## CriticMarkup

This is {==highlighted text==}{>>a comment that must not appear<<} in a sentence. A lone comment{>>also hidden<<} here. Inline code keeps it: `{>>kept<<}`.

```markdown
Code blocks keep it too: {==x==}{>>kept<<}
```

## Untrusted content

<script>alert("x")</script>

<style>p { color: red }</style>

<!--raw-typst #text(red)[raw typst must not run] -->

End of document.
