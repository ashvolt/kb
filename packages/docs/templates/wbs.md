# Work Breakdown: {{product.title}}

```kbx
control: Work Breakdown Structure (WBS)
```

## Introduction

**Purpose.** This document breaks {{product.title}} down into its functional areas and the work planned on them: epics, stories, tasks, releases and sprints. It is written for managers, delivery heads and scrum masters.

## 1. Product structure

How the product breaks down into modules and the items inside them.

```kbx
tree: { root: { type: Product }, rel: part_of, depth: 2 }
```

## 2. Delivery plan

```kbx
tree: { root: { type: Epic }, rel: part_of }
empty: "_No epics yet. Approved spec changes are turned into epics, stories and tasks by the planner._"
```

## 3. Work items

```kbx
table: { type: [Epic, Story, Task, Bug] }
columns: [title, type, attrs.state, attrs.estimate, attrs.assignee, edges.scheduled_in]
empty: "_No work items yet._"
```

## 4. Releases and sprints

```kbx
table: { type: [Release, Sprint] }
columns: [title, type, attrs.date, attrs.start, attrs.end, in.scheduled_in]
empty: "_No releases or sprints planned yet._"
```
