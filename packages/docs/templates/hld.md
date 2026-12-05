# High-Level Design: {{product.title}}

> **Audience:** architects, tech leads, delivery heads. How the system is structured.

## 1. Component view

Functional modules and how they depend on each other. Dotted lines are external integrations.

```kbx
diagram: modules
```

## 2. Modules

```kbx
table: Module
columns: [title, summary, in.part_of]
```

## 3. Services and deployment

```kbx
table: Service
columns: [title, attrs.runtime, edges.deployed_to, summary]
empty: "_No deployable services recorded yet._"
```

## 4. External integrations

```kbx
table: Integration
columns: [title, attrs.protocol, in.calls, summary]
empty: "_No external integrations found._"
```

## 5. Data model

```kbx
diagram: er
empty: "_No data entities found._"
```

## 6. Architecture decisions

```kbx
table: ADR
columns: [title, attrs.state, summary]
empty: "_No ADRs recorded yet._"
```

## 7. Non-functional requirements

```kbx
table: NFR
columns: [title, attrs.metric, attrs.target, status]
empty: "_No NFRs defined yet._"
```
