# Performance test: order list

## Scope and approach
200 virtual users open the order list for 15 minutes on the test environment.

## Cases
| # | Case | Steps | Expected | Result |
|---|---|---|---|---|
| 1 | Order list under load | 200 users, 15 min | p95 < 800 ms | p95 = 620 ms, pass |
