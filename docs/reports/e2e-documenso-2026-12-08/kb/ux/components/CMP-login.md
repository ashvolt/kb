---
id: CMP-login
type: Component
title: Login
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  renders:
    - CMP-button
    - CMP-logo
evidence:
  code:
    - apps/web/components/login.tsx#L19-L169
updated: '2026-12-07'
---

# Login

## Summary
<!-- kbx:auto:summary -->
The Login component handles user authentication. It renders a logo and a button, and is used on the LoginPage. The component includes fields for email and password, and handles form submission to log in the user. If the login fails, it displays appropriate error messages. The component uses Next.js router to navigate to the specified callback URL upon successful login. Validation is performed on the email and password fields, and the form submission is disabled while the request is in progress.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Button](CMP-button.md), [Logo](CMP-logo.md)
- Used by: [LoginPage](CMP-login-page.md)

```mermaid
flowchart LR
  CMP_login["Login"]
  CMP_button["Button"]
  CMP_logo["Logo"]
  CMP_login -->|renders| CMP_button
  CMP_login -->|renders| CMP_logo
```

**Evidence**

- `apps/web/components/login.tsx#L19-L169`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The component does not disable the form submission while the request is in progress.
- ✅ **code**: `apps/web/components/login.tsx#L19-L169` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
