# C4: context and containers

The system in its context (outside systems) and its containers (services, modules).

## Context and containers

```kbx
diagram: modules
```

## Services

```kbx
table: Service
columns: [title, summary, edges.calls, edges.deployed_to]
empty: "_No services recorded._"
```

## Outside systems

```kbx
table: Integration
columns: [title, attrs.kind, summary]
empty: "_None found._"
```
