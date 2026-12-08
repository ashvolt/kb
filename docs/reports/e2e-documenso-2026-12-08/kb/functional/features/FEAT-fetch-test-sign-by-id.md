---
id: FEAT-fetch-test-sign-by-id
type: Feature
title: Fetch test sign by ID
status: proposed
confidence: 0.6
origin: discovery.features
tags:
  - inferred
edges:
  part_of:
    - MOD-test-sign
updated: '2026-12-07'
---

# Fetch test sign by ID

## Summary
<!-- kbx:auto:summary -->
Retrieve a specific test sign by its unique identifier.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [GET /api/test-sign/:param](../../api/API-get-api-test-sign-by-id.md)

Evidence: `GET /api/test-sign/:param`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=175be0c4f89415ca out=e2289f7bfba219fd -->
- **Actor:** User
- **Goal:** Retrieve a specific test sign by its unique identifier
- **Preconditions:** none shown in the code
- **Trigger:** The user needs a specific test sign by its ID

**Main flow**

1. Send a GET request to the API endpoint `/api/test-sign/[id]`
2. Provide the unique identifier of the test sign in the URL path
3. The API fetches the document using the `getDocument` function
4. The API adds a digital signature to the document
5. The API returns the signed PDF to the user with appropriate headers

**Outcome:** The user receives the signed test sign document with the correct digital signature

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
