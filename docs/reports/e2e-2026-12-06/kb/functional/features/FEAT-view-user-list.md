---
id: FEAT-view-user-list
type: Feature
title: View user list
status: proposed
confidence: 0.6
origin: discovery.features
tags:
  - inferred
edges:
  part_of:
    - MOD-users
updated: '2026-12-06'
---

# View user list

## Summary
<!-- kbx:auto:summary -->
Admins can view a list of all users.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [GET /api/users](../../api/API-get-api-users.md)
- Page [Users Page](../../ux/pages/PAGE-admin-users.md)

Evidence: `/admin/users`, `GET /api/users`
<!-- /kbx:auto:inferred -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
