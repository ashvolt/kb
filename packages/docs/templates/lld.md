# Low-Level Design: {{product.title}}

> **Audience:** developers. Every API, entity and component, with the code it comes from.

## 1. API reference

```kbx
table: Endpoint
columns: [title, attrs.framework, attrs.handler, edges.reads, edges.writes, in.calls]
```

## 2. API details

```kbx
sections: Endpoint
include: [summary, details]
```

## 3. Data entities

```kbx
sections: Entity
include: [summary, details]
```

## 4. UI components

```kbx
table: Component
columns: [title, edges.renders, edges.calls, status]
```
