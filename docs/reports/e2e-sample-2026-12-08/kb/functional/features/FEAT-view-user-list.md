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
updated: '2026-12-07'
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

Evidence: `/admin/users`, `ENT-user`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=47602332846214e2 out=754ddf2dc9679d09 -->
- **Actor:** User
- **Goal:** View a list of all users
- **Preconditions:** none shown in the code
- **Trigger:** Admin logs into the system with appropriate permissions

**Main flow**

1. Admin navigates to the Users Page at /admin/users
2. The Users Page fetches user data from the GET /api/users endpoint
3. The Users Page displays a list of all users

**Outcome:** Admin successfully views the list of all users

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
