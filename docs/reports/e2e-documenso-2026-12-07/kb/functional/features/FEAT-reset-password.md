---
id: FEAT-reset-password
type: Feature
title: Reset password
status: proposed
confidence: 0.6
origin: discovery.features
tags:
  - inferred
edges:
  part_of:
    - MOD-auth
updated: '2026-12-07'
---

# Reset password

## Summary
<!-- kbx:auto:summary -->
Enables users to reset their password using a token received via email.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [POST /api/auth/reset-password](../../api/API-post-api-auth-reset-password.md)
- Component [ResetPassword](../../ux/components/CMP-reset-password.md)
- Page [Reset Password Page](../../ux/pages/PAGE-auth-reset-detail.md)

Evidence: `reset-password`, `POST /api/auth/reset-password`, `reset-password`
<!-- /kbx:auto:inferred -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
