# Sample document

## Live preview

Markdown marks are hidden except where the cursor is: **bold**, *italic*, ***both***, ~~struck~~ and `inline code`. Nested: **bold with *italic* inside**.

### Lists and tasks

- A bullet
- Another bullet
  - Nested bullet
1. First
2. Second

- [ ] Open task, click the box
- [x] Done task
- [ ] Task with **bold** text

> A quote. The `>` is hidden until the cursor is on this line.
> Second line of the same quote.

### Links

- Relative file: [other file](other.md), and back from there
- Missing file: [missing](missing.md)
- Web: [CodeMirror](https://codemirror.net), autolink <https://typst.app>, bare www.example.com
- Mail: [write a mail](mailto:someone@example.com)
- Must do nothing: [script link](javascript:alert(1))

### Images

Local: ![A small diagram](diagram.svg)

Remote, not loaded: ![Remote logo](https://example.com/logo.png)

Missing: ![Missing picture](nope.png)

```
A fenced code block stays as it is: **not bold**, [not a link](x.md)
```

## Tables

This is a long paragraph of prose. It should wrap at the edge of the editor like any normal text, no matter how wide the tables below are. Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.

## A wide table

| Name | Group | Date | Topic | Status | Notes that are rather long and push the table far beyond the editor width | Reviewer | Score |
|---|---|---|---|---|---|---|---|
| Alice | A1 | 2026-12-01 | Typst templates | done | Needs a second look at the page numbers and the header on the title page | Bob | 9 |
| Bob | B2 | 2026-12-03 | CodeMirror tables | open | Horizontal scrolling of table lines while prose wraps, the topic of this prototype | Carol | 7 |
| Carol | C3 | 2026-12-05 | Syncthing conflicts | open | Detect `.sync-conflict-…` files and offer a diff | Alice | 8 |

Prose between two tables. Again long enough to wrap at least once on a normal laptop screen, so it is easy to see that wrapping still works right next to a table that does not wrap at all.

## An unaligned table

| Left | Right | Center | Notes |
|:--|--:|:-:|---|
| a | 1 | x | plain |
| äöü | 22 | 😀 | umlauts and emoji |
| 漢字 | 333 | | wide characters |
| escaped \| pipe | 4 |
no outer pipes | 5 | y | z
| missing cells |

## A narrow table

| Key | Value |
|---|---|
| a | 1 |
| b | 2 |
| c | **bold**, *italic*, `code` and a [link](other.md) |

## Another wide table

| Column 1 | Column 2 | Column 3 | Column 4 | Column 5 | Column 6 | Column 7 | Column 8 | Column 9 | Column 10 | Column 11 | Column 12 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| one | two | three | four | five | six | seven | eight | nine | ten | eleven | twelve |
| eins | zwei | drei | vier | fünf | sechs | sieben | acht | neun | zehn | elf | zwölf |

The end. One more paragraph so there is text below the last table, which matters for clicking and moving the cursor in and out of a table with the arrow keys.
