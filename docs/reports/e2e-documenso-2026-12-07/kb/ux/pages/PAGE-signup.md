---
id: PAGE-signup
type: Page
title: Signup Page
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ux
attrs:
  component: SignupPage
  framework: nextjs-pages
  rawRoute: /signup
  route: /signup
edges:
  implements:
    - FEAT-sign-up-for-an-account
  part_of:
    - MOD-signup
  renders:
    - CMP-signup-page
evidence:
  code:
    - apps/web/pages/signup.tsx#L1-L43
updated: '2026-12-07'
---

# Signup Page

## Summary
<!-- kbx:auto:summary -->
The Signup Page (`/signup`) is used to allow users to sign up for the application. It checks if the `NEXT_PUBLIC_ALLOW_SIGNUP` environment variable is set to "true" and redirects to the login page if it is not. If the user is already logged in, it redirects them to the dashboard. The page renders the `Signup` component and accepts a `source` parameter from the URL query. Notably, the page uses server-side rendering to validate the user's login status before allowing signup.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Route:** `/signup`
- **Component:** `SignupPage`

**Relationships**

- Renders: [SignupPage](../components/CMP-signup-page.md)
- Part of: [Signup](../../business/modules/MOD-signup.md)

```mermaid
flowchart LR
  PAGE_signup[["Signup Page"]]
  CMP_signup_page["SignupPage"]
  CMP_signup["Signup"]
  CMP_button["Button"]
  PAGE_signup -->|renders| CMP_signup_page
  CMP_signup_page -->|renders| CMP_signup
  CMP_signup -->|renders| CMP_button
```

**Evidence**

- `apps/web/pages/signup.tsx#L1-L43`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/signup.tsx#L1-L43` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
