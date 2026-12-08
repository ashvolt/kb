---
id: PAGE-settings-account
type: Page
title: Settings › Account
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ux
attrs:
  component: SettingsPage
  framework: nextjs-pages
  rawRoute: /settings/account
  route: /settings/account
edges:
  implements:
    - FEAT-navigate-to-settings
  part_of:
    - MOD-settings
  renders:
    - CMP-settings-page
evidence:
  code:
    - apps/web/pages/settings/account.tsx#L1-L4
updated: '2026-12-07'
---

# Settings › Account

## Summary
<!-- kbx:auto:summary -->
The "Settings › Account" page allows users to manage their account settings. It is accessible via the route `/settings/account` and renders the `SettingsPage` component. This page is part of the broader settings module. The code is a simple import statement, indicating that no custom logic or validation is implemented for this page.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Route:** `/settings/account`
- **Component:** `SettingsPage`

**Relationships**

- Renders: [SettingsPage](../components/CMP-settings-page.md)
- Part of: [Settings](../../business/modules/MOD-settings.md)

```mermaid
flowchart LR
  PAGE_settings_account[["Settings › Account"]]
  CMP_settings_page["SettingsPage"]
  PAGE_settings_account -->|renders| CMP_settings_page
```

**Evidence**

- `apps/web/pages/settings/account.tsx#L1-L4`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The code is a simple import statement, indicating that no custom logic or validation is implemented for this page.
- ✅ **code**: `apps/web/pages/settings/account.tsx#L1-L4` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
