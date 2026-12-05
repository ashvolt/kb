// Side-effect module, imported first by bin.ts. node:sqlite emits an ExperimentalWarning on Node 22.
process.removeAllListeners("warning");
process.on("warning", (w) => {
  if (w.name !== "ExperimentalWarning") console.warn(w);
});
export {};
