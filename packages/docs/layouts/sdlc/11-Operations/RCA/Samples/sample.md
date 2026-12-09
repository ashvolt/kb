# RCA: orders not saved, 12 March

## Summary
For 40 minutes new orders failed with "server error"; 63 customers affected.

## Root cause
A migration added a required column without a default; the API did not send it.

## Actions
| Action | Owner | Due | Status |
|---|---|---|---|
| Add a default to the column | API team | 14 Mar | done |
| `kbx verify` thread check in CI (flags INSERTs missing required columns) | QA | 20 Mar | open |
