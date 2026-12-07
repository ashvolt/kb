---
id: FEAT-request-password-reset
type: Feature
title: Request password reset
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

# Request password reset

## Summary
<!-- kbx:auto:summary -->
Allows users to request a password reset link via email.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [POST /api/auth/forgot-password](../../api/API-post-api-auth-forgot-password.md)
- Component [ForgotPassword](../../ux/components/CMP-forgot-password.md)
- Page [Forgot Password Page](../../ux/pages/PAGE-forgot-password.md)

Evidence: `forgot-password`, `POST /api/auth/forgot-password`, `forgot-password`
<!-- /kbx:auto:inferred -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
