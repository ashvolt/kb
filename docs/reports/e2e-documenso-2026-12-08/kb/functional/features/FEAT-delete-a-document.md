---
id: FEAT-delete-a-document
type: Feature
title: Delete a document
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

# Delete a document

## Summary
<!-- kbx:auto:summary -->
Permanently remove a document from the system.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [DELETE /api/documents/:param](../../api/API-delete-api-documents-by-id.md)
- Endpoint [DELETE /api/documents/:param/fields/:param](../../api/API-delete-api-documents-by-id-fields-by-id.md)
- Endpoint [DELETE /api/documents/:param/recipients/:param](../../api/API-delete-api-documents-by-id-recipients-by-id.md)

Evidence: `DELETE /api/documents/:param`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=68e24701c13cf527 out=c32e4b986779aaa3 -->
- **Actor:** User
- **Goal:** Permanently remove a document from the system
- **Preconditions:** The user has a valid token; The user has permission to delete documents
- **Trigger:** The user wants to delete a specific document

**Main flow**

1. Make a DELETE request to the API endpoint /api/documents/[id]
2. The system verifies the user's token and permissions
3. The system deletes the document and all associated fields and recipients
4. The system returns a 200 status code

**Alternative and error flows**

- If the user does not have permission, the system returns a 400 status code

**Outcome:** The document is permanently removed from the system

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
