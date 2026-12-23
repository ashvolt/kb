---
out: developer/findings.md
current: true
---
# Findings

<!-- D7 of the developer book: every row of the register, with the kind of comparison and the evidence on both sides.
     Rows are found by comparing code with code (what the screen sends against what the server requires, the screen's
     condition against the server's, the button's word against the operation): exact, no model. -->

Decide a row with `kbx findings set <id> --status accepted|fixed|ignored`, or in the studio (Decisions). A decision is asked again when the code under it changes.

```kbx
ground: findings
view: developer
empty: "_No finding._"
```
