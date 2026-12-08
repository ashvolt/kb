---
id: FEAT-sign-a-document
type: Feature
title: Sign a document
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

# Sign a document

## Summary
<!-- kbx:auto:summary -->
Mark a document as signed.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [POST /api/documents/:param/sign](../../api/API-post-api-documents-by-id-sign.md)
- Component [SignPage](../../ux/components/CMP-sign-page.md)
- Page [Sign Page](../../ux/pages/PAGE-documents-detail-sign.md)

Evidence: `POST /api/documents/:param/sign`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=886005c319b7c00b out=e17b6a92c6a73d1a -->
- **Actor:** User
- **Goal:** Sign a document
- **Preconditions:** none shown in the code
- **Trigger:** The user receives a signing link for a document

**Main flow**

1. Navigate to the Sign Page at /documents/[id]/sign
2. Review the document displayed in the PDFSigner component
3. Enter any required signatures and fields
4. Click the 'Sign' button to submit the signed document
5. If the signing link is valid, the system processes the signatures and updates the document
6. If the signing link is expired, the system displays a message and provides a link to create an account

**Alternative and error flows**

- If the user is not authenticated, the system returns a 401 status code
- If the document does not exist, the system returns a 404 status code

**Outcome:** The document is marked as signed and the user is redirected to a confirmation page or the document details page

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
