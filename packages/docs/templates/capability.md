---
each: Capability
out: capabilities/{id}/index.md
current: true
---
# {{self.title}}

<!-- One page per capability, always the same seven parts. Built from the KB: correct content there, not in this file.
     The numbers come from the KB and the reports; the claims in part 2 were checked against the code by kbx understand. -->

Status: {{self.status}}. Its documents: {{self.docs}}

## 1. Overview

```kbx
block: summary
empty: "_Not summarised yet (kbx book)._"
```

**Features**

```kbx
list: { type: Feature, within: this }
empty: "_No feature belongs to this capability yet._"
```

## 2. Workflows

**How it works in the code** (each claim names the file and lines it rests on)

```kbx
understood: this
empty: "_Not read in the code yet: kbx understand (after the capability is approved)._"
```

**Workflows people or tests took**

```kbx
workflows: this
empty: "_No workflow recorded or tested yet: kbx watch \"<workflow>\"._"
```

**The journey** (its features in the order people go through them)

```kbx
journey: this
empty: ""
```

**At a glance**

```kbx
sipoc: this
empty: ""
```

**The life of its business objects** (their states, and who moves them)

```kbx
diagram: lifecycle
within: this
empty: ""
```

**Business process of each feature**

```kbx
process: this
empty: "_No process yet: no feature of this capability has a screen in the KB._"
```

```kbx
diagram: screenflow
within: this
empty: "_No screen flow yet._"
```

```kbx
diagram: sequence
within: this
empty: "_No sequence yet._"
```

## 3. Requirements

```kbx
list: { type: [Requirement, BusinessRule, AcceptanceCriteria], within: this }
empty: "_No requirement or rule written for this capability yet (kbx ask)._"
```

The full set, with objectives, KPIs, scope and risks, is in the capability's BRD.

## 4. Design

```kbx
table: { type: Endpoint, within: this }
columns: [title, status, summary]
empty: "_No API belongs to this capability._"
```

```kbx
diagram: er
within: this
empty: "_No data entity belongs to this capability._"
```

```kbx
diagram: states
within: this
empty: "_No states found._"
```

## 5. Proof

```kbx
proof: this
empty: "_No feature belongs to this capability yet._"
```

## 6. Health

```kbx
health: this
empty: "_No speed or technical debt report yet (kbx sla, kbx debt)._"
```

## 7. Gaps

```kbx
gaps: this
empty: "_Nothing open._"
```
