---
id: CMP-signup
type: Component
title: Signup
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  implements:
    - FEAT-sign-up-for-an-account
  renders:
    - CMP-button
evidence:
  code:
    - apps/web/components/signup.tsx#L16-L200
updated: '2026-12-07'
---

# Signup

## Summary
<!-- kbx:auto:summary -->
The Signup component renders a form for creating a new Documenso account. It includes validation for API errors and form inputs, displaying error messages if validation fails. The component uses a form to handle user input and triggers validation on changes.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Button](CMP-button.md)
- Used by: [SignupPage](CMP-signup-page.md)

```mermaid
flowchart LR
  CMP_signup["Signup"]
  CMP_button["Button"]
  CMP_signup -->|renders| CMP_button
```

**Evidence**

- `apps/web/components/signup.tsx#L16-L200`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The component does not trigger validation on changes, only on submission.
- ✅ **code**: `apps/web/components/signup.tsx#L16-L200` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
