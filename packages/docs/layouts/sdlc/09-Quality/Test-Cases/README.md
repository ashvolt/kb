# Test cases

Automated and manual tests, what each verifies, and test ideas that follow from the knowledge base.

```kbx
table: TestCase
columns: [title, attrs.kind, attrs.automation, edges.verifies]
empty: "_No tests recorded: run `kbx discover --plugin journeys` to read e2e tests._"
```

## Coverage

```kbx
coverage: { type: Feature, rel: verifies }
```

## Test ideas

```kbx
testideas: true
```
