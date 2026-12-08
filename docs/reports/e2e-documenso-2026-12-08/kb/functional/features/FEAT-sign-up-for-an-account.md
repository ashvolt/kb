---
id: FEAT-sign-up-for-an-account
type: Feature
title: Sign up for an account
status: proposed
confidence: 0.6
origin: discovery.features
tags:
  - inferred
edges:
  part_of:
    - MOD-signup
updated: '2026-12-07'
---

# Sign up for an account

## Summary
<!-- kbx:auto:summary -->
Allows users to create a new account by filling out a form.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Component [Signup](../../ux/components/CMP-signup.md)
- Component [SignupPage](../../ux/components/CMP-signup-page.md)
- Page [Signup Page](../../ux/pages/PAGE-signup.md)

Evidence: `Signup`, `signup(props.source, data)`, `/signup`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=5b41f8990f93aa5d out=1a13861d83d764df -->
- **Actor:** User
- **Goal:** Create a new account
- **Preconditions:** The NEXT_PUBLIC_ALLOW_SIGNUP environment variable is set to 'true'
- **Trigger:** The user wants to sign up for the application

**Main flow**

1. Navigate to the signup page by entering the URL /signup in the browser
2. Fill out the signup form with required information such as username, email, and password
3. Click the signup button to submit the form
4. If the form is valid, the user is redirected to the dashboard
5. If the form is invalid, error messages are displayed next to the respective fields

**Alternative and error flows**

- If the user is already logged in, they are redirected to the dashboard

**Outcome:** The user successfully creates a new account or is informed of any validation errors

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
