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

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=f8ecc285bab06748 out=4d1418bf009e80d3 -->
- **Actor:** User
- **Goal:** Reset my password using a token received via email
- **Preconditions:** none shown in the code
- **Trigger:** User receives a password reset token via email

**Main flow**

1. Navigate to the password reset page using the token received in the email
2. Enter a new password in the form provided on the page
3. Confirm the new password by re-entering it
4. Click the 'Submit' button to send the new password
5. Wait for a confirmation email or message indicating the password has been reset

**Alternative and error flows**

- If the token is invalid or expired, an error message will be displayed
- If the new password is the same as the old password, an error message will be displayed
- If the API returns a 500 status code, an error message will be displayed

**Outcome:** The user's password is successfully reset and they can log in with the new password

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
