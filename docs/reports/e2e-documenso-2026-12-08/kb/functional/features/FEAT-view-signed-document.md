---
id: FEAT-view-signed-document
type: Feature
title: View signed document
status: proposed
confidence: 0.45
origin: discovery.features
tags:
  - inferred
edges:
  part_of:
    - MOD-documents
updated: '2026-12-07'
---

# View signed document

## Summary
<!-- kbx:auto:summary -->
Displays a document after it has been signed by all recipients.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Component [Signed](../../ux/components/CMP-signed.md)
- Page [Signed](../../ux/pages/PAGE-documents-detail-signed.md)

Evidence: `<h1 className="text-neon inline align-middle text-base font-medium">It's done!</h1>`, `You signed "..."`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=559cb7364cc789c4 out=5b2f543ba899290e -->
- **Actor:** User
- **Goal:** View and download a signed document
- **Preconditions:** The document has been signed by all recipients
- **Trigger:** The user navigates to the document's signed page

**Main flow**

1. The user is on the document's signed page at /documents/[id]/signed
2. The page displays a check badge icon and the title of the signed document
3. The page shows a message confirming that the document has been signed by all recipients
4. The page provides a button to download the signed document
5. The user clicks the download button

**Outcome:** The user successfully views the signed document and downloads it if desired

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
