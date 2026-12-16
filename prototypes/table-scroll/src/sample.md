# Sample document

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

## Another wide table

| Column 1 | Column 2 | Column 3 | Column 4 | Column 5 | Column 6 | Column 7 | Column 8 | Column 9 | Column 10 | Column 11 | Column 12 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| one | two | three | four | five | six | seven | eight | nine | ten | eleven | twelve |
| eins | zwei | drei | vier | fünf | sechs | sieben | acht | neun | zehn | elf | zwölf |

The end. One more paragraph so there is text below the last table, which matters for clicking and moving the cursor in and out of a table with the arrow keys.
