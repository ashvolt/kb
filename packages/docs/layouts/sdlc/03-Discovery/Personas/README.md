# Personas

Who uses {{product.title}}: personas described by people, and roles seen in the code, the running app and the tests.

```kbx
table: Persona
columns: [title, summary, edges.performs]
empty: "_No personas described yet._"
```

## Roles

```kbx
table: Role
columns: [title, summary, edges.performs, in.guarded_by]
empty: "_No roles found._"
```
