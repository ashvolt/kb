# Security test: release 1.2

## Scope and approach
Automated scan of the API, and a manual test of order access between customers.

## Findings
| Finding | Severity | Owner | Status |
|---|---|---|---|
| Order ids can be guessed | medium | API team | fixed: access checked per order |
