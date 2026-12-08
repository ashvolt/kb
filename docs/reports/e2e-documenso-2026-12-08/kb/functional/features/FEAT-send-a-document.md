---
id: FEAT-send-a-document
type: Feature
title: Send a document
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

# Send a document

## Summary
<!-- kbx:auto:summary -->
Initiate the sending process for a document.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [POST /api/documents/:param/send](../../api/API-post-api-documents-by-id-send.md)

Evidence: `POST /api/documents/:param/send`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=423bb558b0b8d286 out=ee56ca5d334fc290 -->
- **Actor:** User
- **Goal:** Send a document to recipients
- **Preconditions:** The user is authenticated and has access to the document
- **Trigger:** The user wants to send a document to recipients

**Main flow**

1. Navigate to the document's details page
2. Click on the 'Send' button
3. Enter the 'resendTo' parameter if needed
4. Submit the request to the API `/api/documents/[id]/send`
5. Wait for the API to process the request and send signing requests to recipients

**Alternative and error flows**

- If the API returns a 400 Bad Request, check the input parameters and try again
- If the API returns a 401 Unauthorized, log in again
- If the API returns a 404 Not Found, check the document ID and try again
- If the API returns a 502 Bad Gateway, contact support

**Outcome:** The document is sent to the recipients, and the user is informed of the number of successful requests

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
