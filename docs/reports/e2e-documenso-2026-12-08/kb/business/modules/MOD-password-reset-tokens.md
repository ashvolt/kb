---
id: MOD-password-reset-tokens
type: Module
title: Password Reset Tokens
status: draft
confidence: 0.5
origin: discovery.static
attrs:
  resource: password-reset-tokens
edges:
  part_of:
    - PRD-documenso-monorepo
updated: '2026-12-07'
---

# Password Reset Tokens

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Part of: [Documenso Monorepo](../products/PRD-documenso-monorepo.md)
- Used by: [PasswordResetToken](../../data/entities/ENT-password-reset-token.md)

```mermaid
flowchart LR
  MOD_password_reset_tokens{{"Password Reset Tokens"}}
  ENT_password_reset_token[("PasswordResetToken")]
  ENT_password_reset_token -.->|part of| MOD_password_reset_tokens
```

**Evidence**
<!-- /kbx:auto:details -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
