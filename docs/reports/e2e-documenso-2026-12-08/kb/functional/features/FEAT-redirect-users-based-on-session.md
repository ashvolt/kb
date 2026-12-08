---
id: FEAT-redirect-users-based-on-session
type: Feature
title: Redirect users based on session
status: proposed
confidence: 0.6
origin: discovery.features
tags:
  - inferred
updated: '2026-12-07'
---

# Redirect users based on session

## Summary
<!-- kbx:auto:summary -->
Redirects users to the login page if they are not authenticated, otherwise redirects to the dashboard.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Page [Redirect Page](../../ux/pages/PAGE-home.md)

Evidence: `/login`, `/dashboard`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=500879f114538767 out=619fb8fea134af62 -->
- **Actor:** User
- **Goal:** Be directed to the appropriate page based on authentication status
- **Preconditions:** none shown in the code
- **Trigger:** A user attempts to access the application

**Main flow**

1. The user navigates to the application's homepage (`/`)
2. The Redirect Page checks if the user is authenticated
3. If the user is not authenticated, they are redirected to the login page
4. If the user is authenticated but does not have a session, they are also redirected to the login page
5. If the user is authenticated and has a session, they are redirected to the dashboard

**Outcome:** The user is redirected to either the login page or the dashboard based on their authentication status

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
