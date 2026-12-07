---
id: CMP-login-page
type: Component
title: LoginPage
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: true
edges:
  renders:
    - CMP-login
evidence:
  code:
    - apps/web/pages/login.tsx#L5-L14
updated: '2026-12-07'
---

# LoginPage

## Summary
<!-- kbx:auto:summary -->
The LoginPage component renders the Login component, which includes a button and a logo. It sets the page title to "Login | Documenso" and allows for optional signup functionality based on the `ALLOW_SIGNUP` prop.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Login](CMP-login.md)
- Used by: [Login Page](../pages/PAGE-login.md)

```mermaid
flowchart LR
  CMP_login_page["LoginPage"]
  CMP_login["Login"]
  CMP_button["Button"]
  CMP_logo["Logo"]
  CMP_login_page -->|renders| CMP_login
  CMP_login -->|renders| CMP_button
  CMP_login -->|renders| CMP_logo
```

**Evidence**

- `apps/web/pages/login.tsx#L5-L14`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The summary does not show that the Login component includes a button and a logo.
- ✅ **code**: `apps/web/pages/login.tsx#L5-L14` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
