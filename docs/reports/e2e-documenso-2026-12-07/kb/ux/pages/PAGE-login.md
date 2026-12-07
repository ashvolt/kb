---
id: PAGE-login
type: Page
title: Login Page
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ux
attrs:
  component: LoginPage
  framework: nextjs-pages
  rawRoute: /login
  route: /login
edges:
  part_of:
    - MOD-login
  renders:
    - CMP-login-page
evidence:
  code:
    - apps/web/pages/login.tsx#L1-L35
updated: '2026-12-07'
---

# Login Page

## Summary
<!-- kbx:auto:summary -->
The Login Page (`/login`) allows users to authenticate and access the application. It checks for an existing user session using a token. If a user is logged in, they are redirected to the dashboard. Otherwise, the page displays a login form that allows signup if enabled by the environment variable `NEXT_PUBLIC_ALLOW_SIGNUP`. The page does not have any visible validation or permission checks beyond this.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Route:** `/login`
- **Component:** `LoginPage`

**Relationships**

- Renders: [LoginPage](../components/CMP-login-page.md)
- Part of: [Login](../../business/modules/MOD-login.md)

```mermaid
flowchart LR
  PAGE_login[["Login Page"]]
  CMP_login_page["LoginPage"]
  CMP_login["Login"]
  CMP_button["Button"]
  CMP_logo["Logo"]
  PAGE_login -->|renders| CMP_login_page
  CMP_login_page -->|renders| CMP_login
  CMP_login -->|renders| CMP_button
  CMP_login -->|renders| CMP_logo
```

**Evidence**

- `apps/web/pages/login.tsx#L1-L35`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/login.tsx#L1-L35` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
