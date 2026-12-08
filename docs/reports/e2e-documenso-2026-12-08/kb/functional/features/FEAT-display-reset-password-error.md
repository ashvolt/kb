---
id: FEAT-display-reset-password-error
type: Feature
title: Display reset password error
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

# Display reset password error

## Summary
<!-- kbx:auto:summary -->
Show an error message when the provided token is invalid.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Page [Reset Page](../../ux/pages/PAGE-auth-reset.md)

Evidence: `The token you provided is invalid. Please try again.`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=34c137b2f44bb206 out=27f4cd210f9aa2cb -->
- **Actor:** User
- **Goal:** Understand why the password reset process failed
- **Preconditions:** none shown in the code
- **Trigger:** The user attempts to reset their password using an invalid token.

**Main flow**

1. The user navigates to the password reset page at /auth/reset.
2. The system displays the Reset Page.
3. The Reset Page shows an error message indicating that the provided token is invalid.
4. The user is prompted to try again with a valid token.

**Outcome:** The user is informed that the token used for password reset is invalid and is directed to attempt the process again.

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
