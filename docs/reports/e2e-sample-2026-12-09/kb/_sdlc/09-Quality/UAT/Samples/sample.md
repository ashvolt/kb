# UAT: online ordering

## Scope and approach
Two sales staff and one warehouse lead place and cancel orders on the test environment.

## Cases
| # | Case | Steps | Expected | Result |
|---|---|---|---|---|
| 1 | Place an order | New order → email, quantity 2 → Create | order shown, status "new" | pass |
| 2 | Cancel a shipped order | open shipped order → Cancel | refused with a message | pass |
