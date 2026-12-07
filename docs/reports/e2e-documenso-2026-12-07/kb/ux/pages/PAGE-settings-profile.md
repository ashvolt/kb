---
id: PAGE-settings-profile
type: Page
title: Settings › Profile
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ux
attrs:
  component: SettingsPage
  framework: nextjs-pages
  rawRoute: /settings/profile
  route: /settings/profile
edges:
  implements:
    - FEAT-navigate-to-settings
  part_of:
    - MOD-settings
  renders:
    - CMP-settings-page
evidence:
  code:
    - apps/web/pages/settings/profile.tsx#L1-L4
updated: '2026-12-07'
---

# Settings › Profile

## Summary
<!-- kbx:auto:summary -->
The "Settings › Profile" page allows users to view and manage their profile settings. This page is accessible via the route `/settings/profile` and is part of the broader settings module. The page is rendered using the `SettingsPage` component and does not include any specific validation, permissions, or side effects.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Route:** `/settings/profile`
- **Component:** `SettingsPage`

**Relationships**

- Renders: [SettingsPage](../components/CMP-settings-page.md)
- Part of: [Settings](../../business/modules/MOD-settings.md)

```mermaid
flowchart LR
  PAGE_settings_profile[["Settings › Profile"]]
  CMP_settings_page["SettingsPage"]
  PAGE_settings_profile -->|renders| CMP_settings_page
```

**Evidence**

- `apps/web/pages/settings/profile.tsx#L1-L4`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The summary does not show that the page implements navigation to settings.
- ✅ **code**: `apps/web/pages/settings/profile.tsx#L1-L4` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
