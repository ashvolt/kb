---
id: FEAT-promote-a-user-to-manager
type: Feature
title: Promote a user to manager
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

# Promote a user to manager

## Summary
<!-- kbx:auto:summary -->
Allows administrators to change a user's role to manager.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [PATCH /api/users/:param](../../api/API-patch-api-users-by-id.md)
- Component [UsersPage](../../ux/components/CMP-users-page.md)

Evidence: `promote`, `role: "manager"`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=0 out=b341a5aa573c3025 -->
_No use case yet: the model's last answer was refused (names "Promote to Manager", which is not in the facts (invented screen element?)). Run `kbx discover --enrich` again, or write it here._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
