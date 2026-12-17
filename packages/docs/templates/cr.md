---
each: CR
out: crs/{id}.md
---
# Change request: {{self.title}}

<!-- Change-request BRD and TDD in one: what the change does to the KB (before → after), the work planned for it
     and how it is tested. Built from the CR page and the pages it changes; folded into the capability BRDs and
     the TDD when the CR is accepted. -->

## 1. Document control

```kbx
table: { type: CR, within: this }
columns: [title, id, status, attrs.state, attrs.requestedBy, attrs.branch, attrs.pr, attrs.acceptedAt]
```

## 2. Why

```kbx
sections: { type: CR, within: this }
include: [summary]
level: 3
```

## 3. What changes (before → after)

```kbx
block: changes
empty: "_No spec changes yet: edit the KB on the CR's branch, then `kbx cr submit`._"
```

**Pages changed**

```kbx
table: { within: this, type: [Capability, Objective, Kpi, Requirement, Feature, UserFlow, BusinessRule, AcceptanceCriteria, Role, Page, Component, Form, Interaction, Endpoint, Entity, Event, Integration, Service, NFR, SecurityControl, QualityGate, Config] }
columns: [title, type, status, summary]
empty: "_None yet._"
```

## 4. Test plan

Acceptance criteria the change adds or touches, and the tests that check them.

```kbx
table: { type: AcceptanceCriteria, within: this }
columns: [title, edges.verifies, in.verifies, status]
empty: "_No acceptance criteria in this change. Add Given / When / Then criteria to the changed features._"
```

```kbx
table: { type: TestCase, within: this }
columns: [title, edges.verifies, status]
empty: "_No test cases changed._"
```

## 5. Planned work

```kbx
table: { type: [Epic, Story, Task], within: this }
columns: [title, type, attrs.state, status]
empty: "_Not planned yet: the planner writes epics, stories and tasks on `kbx cr approve`._"
```

## 6. Risks and decisions

```kbx
table: { type: [Risk, ADR], within: this }
columns: [title, type, summary, status]
empty: "_No risks or decisions recorded for this change._"
```
