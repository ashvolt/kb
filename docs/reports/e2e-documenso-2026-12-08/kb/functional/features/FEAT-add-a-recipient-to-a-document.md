---
id: FEAT-add-a-recipient-to-a-document
type: Feature
title: Add a recipient to a document
status: proposed
confidence: 0.6
origin: discovery.features
tags:
  - inferred
edges:
  part_of:
    - MOD-documents
updated: '2026-12-07'
---

# Add a recipient to a document

## Summary
<!-- kbx:auto:summary -->
Add a new recipient to an existing document.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [POST /api/documents/:param/recipients](../../api/API-post-api-documents-by-id-recipients.md)

Evidence: `POST /api/documents/:param/recipients`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=b8256f9a0f4d53ff out=6e30b6108a9d5841 -->
- **Actor:** User
- **Goal:** Add a recipient to a document
- **Preconditions:** User has access to the document
- **Trigger:** User wants to add a new recipient to an existing document

**Main flow**

1. Make a POST request to /api/documents/:param/recipients with the recipient's name and email
2. Provide the documentId in the URL path
3. Include the recipient's name and email in the request body
4. Receive a 200 status code if the recipient is successfully added

**Alternative and error flows**

- Receive a 400 status code if the request body is missing required fields
- Receive a 401 status code if the user does not have access to the document

**Outcome:** The recipient is added to the document

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
