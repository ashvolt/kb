# Stakeholders

People and groups with an interest in {{product.title}}, and the roles that use it.

```kbx
table: Stakeholder
columns: [title, summary, in.owned_by]
empty: "_No stakeholders recorded: add them with `kbx interview` or by hand._"
```

## Roles in the system

```kbx
table: Role
columns: [title, summary, in.guarded_by, edges.performs]
empty: "_No roles found._"
```
