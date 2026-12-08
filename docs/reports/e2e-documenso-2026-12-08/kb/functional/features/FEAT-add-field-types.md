---
id: FEAT-add-field-types
type: Feature
title: Add field types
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

# Add field types

## Summary
<!-- kbx:auto:summary -->
Allows users to select the type of field to add to a document.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Component [FieldTypeSelector](../../ux/components/CMP-field-type-selector.md)

Evidence: `FieldTypeSelector`, `RecipientSelector`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=b1d69a663daa9551 out=bdbc9a7c898a0466 -->
- **Actor:** User
- **Goal:** Add a field type to a document in the PDFEditor
- **Preconditions:** none shown in the code
- **Trigger:** User is editing a document in the PDFEditor

**Main flow**

1. Open the FieldTypeSelector component
2. Select the desired field type (Signature or Date) using the RadioGroup
3. Click on the selected field type to confirm the choice
4. The selected field type is passed to the parent component and the document is updated accordingly

**Outcome:** The document in the PDFEditor now includes the selected field type

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
