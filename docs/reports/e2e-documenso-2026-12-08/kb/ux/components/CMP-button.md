---
id: CMP-button
type: Component
title: Button
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  implements:
    - FEAT-navigate-to-home
evidence:
  code:
    - packages/ui/components/button/Button.tsx#L5-L50
updated: '2026-12-07'
---

# Button

## Summary
<!-- kbx:auto:summary -->
The Button component is used throughout various pages and components in the application, such as billing plans, PDF signing, and settings. It supports both link and button behaviors, with customizable styles based on the `color` prop. The component is disabled when the `disabled` or `loading` prop is true, and it includes an optional icon that can be displayed before the text. Notably, the component does not include explicit validation or permission checks.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- Used by: [BillingPlans](CMP-billing-plans.md), [PDFSigner](CMP-pdfsigner.md), [SignatureDialog](CMP-signature-dialog.md), [ForgotPassword](CMP-forgot-password.md), [Login](CMP-login.md), [ResetPassword](CMP-reset-password.md), [Setttings](CMP-setttings.md), [Signup](CMP-signup.md), [Custom404](CMP-custom404.md), [Custom500](CMP-custom500.md), [DocumentsPage](CMP-documents-page.md), [DocumentsDetailPage](CMP-documents-detail-page.md), [RecipientsPage](CMP-recipients-page.md), [Signed](CMP-signed.md), [Dialog](CMP-dialog.md)

**Evidence**

- `packages/ui/components/button/Button.tsx#L5-L50`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `packages/ui/components/button/Button.tsx#L5-L50` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
