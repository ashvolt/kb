---
id: FEAT-view-document-details
type: Feature
title: View document details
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

# View document details

## Summary
<!-- kbx:auto:summary -->
Allows users to view the details of a specific document.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Page [Documents Detail Page](../../ux/pages/PAGE-documents-detail.md)

Evidence: `/documents/:param`, `getDocument`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=bff04ef6e631a11b out=996c60191c6ee09d -->
- **Actor:** User
- **Goal:** View the details of a specific document
- **Preconditions:** User is authenticated
- **Trigger:** User clicks on a document link in the document list

**Main flow**

1. User navigates to the document detail page by clicking on a specific document link
2. The Documents Detail Page is displayed, showing the document's title, status, and number of recipients
3. User can see a breadcrumb navigation indicating the document's path
4. User has the option to prepare the document for sending by clicking a button

**Alternative and error flows**

- If the user is not authenticated, they are redirected to the login page

**Outcome:** User successfully views the document details and can prepare the document for sending if necessary

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
