#!/usr/bin/env node
// Entry point. Install the warning filter, then load the CLI dynamically:
// node:sqlite emits its ExperimentalWarning at module-link time, before any static import body runs.
import "./quiet.js";
await import("./main.js");
