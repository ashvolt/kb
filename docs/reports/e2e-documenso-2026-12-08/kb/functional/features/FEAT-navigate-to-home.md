---
id: FEAT-navigate-to-home
type: Feature
title: Navigate to Home
status: proposed
confidence: 0.6
origin: discovery.features
tags:
  - inferred
edges:
  part_of:
    - MOD-404
updated: '2026-12-07'
---

# Navigate to Home

## Summary
<!-- kbx:auto:summary -->
Redirects the user to the home page from the 404 error page.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Component [Button](../../ux/components/CMP-button.md)
- Component [Custom404](../../ux/components/CMP-custom404.md)
- Page [Custom404](../../ux/pages/PAGE-404.md)

Evidence: `<Button color="secondary" href="/" icon={ArrowSmallLeftIcon} className="text-brown text-base font-semibold leading-7">Back to home</Button>`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=647c37769acb0095 out=6a0a0bebf4ab2d59 -->
- **Actor:** User
- **Goal:** Navigate back to the home page from the 404 error page
- **Preconditions:** none shown in the code
- **Trigger:** The user is on the 404 error page

**Main flow**

1. Click the 'Back to home' button on the Custom404 page
2. The application redirects to the home page

**Outcome:** The user is successfully redirected to the home page from the 404 error page

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
