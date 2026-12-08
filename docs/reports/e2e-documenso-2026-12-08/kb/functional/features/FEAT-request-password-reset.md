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

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=02cbd966797f9544 out=a6ac3d9f6c5ee797 -->
- **Actor:** User
- **Goal:** Request a password reset link via email
- **Preconditions:** none shown in the code
- **Trigger:** User forgets their password and needs to reset it

**Main flow**

1. Navigate to the '/forgot-password' page
2. Enter their email address in the provided field
3. Click the 'Submit' button
4. Wait for a response from the system

**Alternative and error flows**

- If the email is invalid or no user exists with that email, the system returns a 400 Bad Request status code
- If the request is successful, the system generates a unique token and sends a password reset email, then returns a 200 OK status code

**Outcome:** The user receives an email with a password reset link or an error message if the request was unsuccessful

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
