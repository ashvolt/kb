---
current: true
each: Service
out: services/{id}/tdd.md
---
# Service TDD: {{self.title}}

<!-- Service TDD: one codebase of the repository - what it is, how it runs and is deployed, what it holds and
     what it connects to. ⚙️ = taken from the KB as it is (found by `kbx discover -p services`).
     Correct content in the KB, not in this file. -->

```kbx
facts: this
```

## 1. Profile

⚙️

```kbx
block: profile
empty: "_No profile yet: run `kbx discover -p services`._"
```

## 2. What it holds

⚙️

```kbx
diagram: modules
within: this
empty: ""
```

```kbx
block: contents
empty: "_Nothing mapped to this service yet._"
```

**Modules with code here**

```kbx
table: { type: Module, within: this }
columns: [title, summary, docs]
empty: "_No modules._"
```

**Screens**

```kbx
table: { type: Page, within: this }
columns: [title, attrs.route, module, edges.implements]
empty: "_No screens._"
```

**APIs**

```kbx
table: { type: Endpoint, within: this }
columns: [title, attrs.auth, module, edges.implements]
empty: "_No APIs._"
```

**Data**

```kbx
table: { type: Entity, within: this }
columns: [title, module, in.writes, in.reads]
empty: "_No data model in this service._"
```

## 3. Connections

⚙️

```kbx
block: connections
empty: "_No connections found._"
```

## 4. Open questions

```kbx
questions: { within: this }
empty: "_No open questions recorded._"
```
