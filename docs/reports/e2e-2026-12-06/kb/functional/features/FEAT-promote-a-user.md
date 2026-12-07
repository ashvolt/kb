---
id: FEAT-promote-a-user
type: Feature
title: Promote a user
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

# Promote a user

## Summary
<!-- kbx:auto:summary -->
Allow administrators to change a user's role to manager.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [PATCH /api/users/:param](../../api/API-patch-api-users-by-id.md)
- Component [UsersPage](../../ux/components/CMP-users-page.md)

Evidence: `promote`, `role: "manager"`
<!-- /kbx:auto:inferred -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
