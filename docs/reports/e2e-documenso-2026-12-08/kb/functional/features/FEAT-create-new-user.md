---
id: FEAT-create-new-user
type: Feature
title: Create new user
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

# Create new user

## Summary
<!-- kbx:auto:summary -->
Enables administrators to create new user accounts.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [POST /api/users](../../api/API-post-api-users.md)

Evidence: `/api/users`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=5c838f5448fa5065 out=2eaf4a22fe1fdb50 -->
- **Actor:** User
- **Goal:** Create a new user account
- **Preconditions:** none shown in the code
- **Trigger:** The administrator wants to add a new user to the system

**Main flow**

1. The administrator sends a POST request to the '/api/users' endpoint
2. The request body includes the 'email' field
3. The system validates the request body
4. If the email is valid, the system creates a new user account
5. The system returns the new user object with a 201 status code

**Outcome:** A new user account is successfully created and added to the system

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
