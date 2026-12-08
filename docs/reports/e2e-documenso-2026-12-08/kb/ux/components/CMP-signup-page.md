---
id: CMP-signup-page
type: Component
title: SignupPage
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: true
edges:
  implements:
    - FEAT-sign-up-for-an-account
  renders:
    - CMP-signup
evidence:
  code:
    - apps/web/pages/signup.tsx#L6-L15
updated: '2026-12-07'
---

# SignupPage

## Summary
<!-- kbx:auto:summary -->
The SignupPage component renders the Signup component, which in turn renders a Button. This component is used to display the signup page and sets the page title to "Signup | Documenso". The component accepts a `source` prop, though its usage is not shown in the provided code.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Signup](CMP-signup.md)
- Used by: [Signup Page](../pages/PAGE-signup.md)

```mermaid
flowchart LR
  CMP_signup_page["SignupPage"]
  CMP_signup["Signup"]
  CMP_button["Button"]
  CMP_signup_page -->|renders| CMP_signup
  CMP_signup -->|renders| CMP_button
```

**Evidence**

- `apps/web/pages/signup.tsx#L6-L15`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The SignupPage component does not render a Button.
- ✅ **code**: `apps/web/pages/signup.tsx#L6-L15` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
