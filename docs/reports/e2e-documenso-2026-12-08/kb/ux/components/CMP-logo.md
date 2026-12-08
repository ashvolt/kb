---
id: CMP-logo
type: Component
title: Logo
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
evidence:
  code:
    - apps/web/components/logo.tsx#L4-L80
updated: '2026-12-07'
---

# Logo

## Summary
<!-- kbx:auto:summary -->
The Logo component is used across various pages including PDFSigner, ForgotPassword, Login, TopNavigation, ResetPassword, Custom404, Custom500, and ResetPage. It renders an SVG logo with intricate details, displayed as a rect and multiple paths. The component does not include any validation, permissions, or side effects.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- Used by: [PDFSigner](CMP-pdfsigner.md), [ForgotPassword](CMP-forgot-password.md), [Login](CMP-login.md), [TopNavigation](CMP-top-navigation.md), [ResetPassword](CMP-reset-password.md), [Custom404](CMP-custom404.md), [Custom500](CMP-custom500.md), [ResetPage](CMP-reset-page.md)

**Evidence**

- `apps/web/components/logo.tsx#L4-L80`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/components/logo.tsx#L4-L80` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
