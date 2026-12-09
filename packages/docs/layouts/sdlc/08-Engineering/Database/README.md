# Database

Databases, tables and columns, and which APIs read and write them. Connection settings are listed by environment variable name only.

## Databases

```kbx
table: { type: Integration, where: { attrs.kind: database } }
columns: [title, attrs.engine, attrs.client, attrs.env]
empty: "_No database found in the code._"
```

## Entity relationships

```kbx
diagram: er
```

## Data dictionary

```kbx
dictionary: Entity
level: 3
```
