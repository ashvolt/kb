---
id: FEAT-edit-document-recipients
type: Feature
title: Edit document recipients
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

# Edit document recipients

## Summary
<!-- kbx:auto:summary -->
Enables users to manage and select recipients for a document.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Component [RecipientSelector](../../ux/components/CMP-recipient-selector.md)

Evidence: `RecipientSelector`, `RecipientsPage`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=827640871da3c7c9 out=0fc425486524d7cc -->
- **Actor:** User
- **Goal:** Manage and select recipients for a document
- **Preconditions:** none shown in the code
- **Trigger:** The user opens the document in the PDFEditor

**Main flow**

1. Click on the RecipientSelector component in the PDFEditor
2. A dropdown menu appears, listing available recipients
3. Select a recipient from the dropdown menu
4. The selected recipient's name and email are displayed
5. Click outside the RecipientSelector component to apply the selection

**Outcome:** The document's recipient list is updated with the selected recipient

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
