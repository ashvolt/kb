---
id: FEAT-sign-document
type: Feature
title: Sign document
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

# Sign document

## Summary
<!-- kbx:auto:summary -->
Provides a way to sign a document using a signature field.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Component [PDFEditor](../../ux/components/CMP-pdfeditor.md)
- Component [PDFSigner](../../ux/components/CMP-pdfsigner.md)

Evidence: `PDFSigner`, `PDFEditor`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=3fc05e46189174d2 out=f2b93834227a686d -->
- **Actor:** User
- **Goal:** Sign a document using the signature field
- **Preconditions:** The document has signature fields
- **Trigger:** The User opens the document for signing

**Main flow**

1. Open the document in the PDFEditor component
2. The PDFEditor displays the document with editable fields
3. Click on the signature field
4. The PDFSigner component opens a signature dialog
5. Enter the signature in the dialog
6. Click 'Sign' to apply the signature to the document

**Alternative and error flows**

- If no signature fields are found, the PDFSigner informs the user to look for a signature line

**Outcome:** The document is signed with the user's signature

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
