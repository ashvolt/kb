# DevOps: Acme Shop

## Environments
| Environment | URL | Purpose | Data |
|---|---|---|---|
| test | test.shop.local | automated tests | generated |
| production | shop.example | customers | real |

## Pipeline
Build → unit tests → e2e on test → manual approval → production.

## Configuration
DATABASE_URL, SESSION_SECRET (kept in the deployment platform's secret store).
