---
id: CMP-settings-page
type: Component
title: SettingsPage
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ui
attrs:
  isPage: true
evidence:
  code:
    - apps/web/pages/settings/index.tsx#L6-L8
updated: '2026-12-07'
---

# SettingsPage

## Summary
<!-- kbx:auto:summary -->
SettingsPage is a component used in various settings-related pages such as account settings, general settings, password settings, and profile settings. It simply renders the `Settings` component without additional logic or customization.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- Used by: [Settings › Account](../pages/PAGE-settings-account.md), [Settings](../pages/PAGE-settings.md), [Settings › Password](../pages/PAGE-settings-password.md), [Settings › Profile](../pages/PAGE-settings-profile.md)

**Evidence**

- `apps/web/pages/settings/index.tsx#L6-L8`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/settings/index.tsx#L6-L8` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
