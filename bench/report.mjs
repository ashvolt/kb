// Builds bench/results/report.md from results.json: a ranking of the models, then each stage in detail.
import { writeFile } from "node:fs/promises";
import path from "node:path";

/** How much each stage counts in the overall score. Reliability = share of stages that ran without an error. */
export const WEIGHTS = { intake: 0.25, features: 0.25, summaries: 0.2, critique: 0.2, reliability: 0.1 };

export function rank(results) {
  const excluded = new Set(results.filter((r) => r.stage === "excluded").map((r) => r.model));
  const models = [...new Set(results.filter((r) => r.model !== "(none)" && !excluded.has(r.model)).map((r) => r.model))];
  const rows = models.map((model) => {
    const mine = results.filter((r) => r.model === model);
    const avg = (stage) => {
      const xs = mine.filter((r) => r.stage === stage);
      if (!xs.length) return undefined;
      return xs.reduce((s, r) => s + (r.error ? 0 : (r.metrics?.score ?? 0)), 0) / xs.length;
    };
    const parts = { intake: avg("intake"), features: avg("features"), summaries: avg("summaries"), critique: avg("critique") };
    const reliability = mine.length ? mine.filter((r) => !r.error && !r.failedCalls).length / mine.length : 0;
    const scored = Object.entries(parts).filter(([, v]) => v !== undefined);
    const wsum = scored.reduce((s, [k]) => s + WEIGHTS[k], 0) + WEIGHTS.reliability;
    const overall = (scored.reduce((s, [k, v]) => s + WEIGHTS[k] * v, 0) + WEIGHTS.reliability * reliability) / wsum;
    const seconds = mine.reduce((s, r) => s + (r.seconds ?? 0), 0);
    return { model, ...parts, reliability, overall, seconds, complete: scored.length === 4 };
  });
  return rows.sort((a, b) => b.overall - a.overall);
}

export async function writeReport(dir, results) {
  const pct = (x) => (x === undefined ? "—" : `${Math.round(x * 100)}%`);
  const mins = (s) => (s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);
  const L = [];
  L.push("# kbx benchmark: discovery to spec with local models", "");
  L.push(`Generated ${new Date().toISOString().slice(0, 16).replace("T", " ")} from \`results.json\`. Rebuild with \`node bench/run.mjs --report\`.`, "");
  L.push("Every score is checked against an answer key in `bench/gold/` (written by hand from the sources and the public RealWorld API spec), not judged by a model. 100% is perfect.", "");

  const ranked = rank(results);
  if (ranked.length) {
    L.push("## Ranking", "");
    L.push(`Overall = ${Object.entries(WEIGHTS).map(([k, w]) => `${Math.round(w * 100)}% ${k}`).join(" + ")}. Time is the total for all stages on this machine.`, "");
    L.push("| # | Model | Overall | Intake (documents) | Features (code) | Summaries | Critic | Reliability | Time |", "|---|---|---|---|---|---|---|---|---|");
    ranked.forEach((r, i) => L.push(`| ${i + 1} | ${r.model}${r.complete ? "" : " (partial)"} | **${pct(r.overall)}** | ${pct(r.intake)} | ${pct(r.features)} | ${pct(r.summaries)} | ${pct(r.critique)} | ${pct(r.reliability)} | ${mins(r.seconds)} |`));
    L.push("");
  }
  const out = results.filter((r) => r.stage === "excluded");
  if (out.length) {
    L.push("Not ranked:", "", ...out.map((r) => `- **${r.model}**: ${r.note}`), "");
  }

  const stat =results.filter((r) => r.stage === "static");
  if (stat.length) {
    L.push("## Static scan (no model)", "", "Endpoints found in the code, against the answer key.", "");
    L.push("| Corpus | Score | Recall | Precision | Missed | Extra | Time |", "|---|---|---|---|---|---|---|");
    for (const r of stat) L.push(`| ${r.corpus} | ${pct(r.metrics.score)} | ${pct(r.metrics.recall)} | ${pct(r.metrics.precision)} | ${r.metrics.missed.join(", ") || "none"} | ${r.metrics.extra.join(", ") || "none"} | ${mins(r.seconds)} |`);
    L.push("");
  }

  const table = (stage, title, intro, cols) => {
    const rows = results.filter((r) => r.stage === stage);
    if (!rows.length) return;
    L.push(`## ${title}`, "", intro, "");
    L.push(`| Model | Corpus | Score | ${cols.map((c) => c[0]).join(" | ")} | Calls | Time |`, `|---|---|---|${cols.map(() => "---").join("|")}|---|---|`);
    for (const r of rows.sort((a, b) => a.corpus.localeCompare(b.corpus) || (b.metrics?.score ?? 0) - (a.metrics?.score ?? 0)))
      L.push(r.error ? `| ${r.model} | ${r.corpus} | error | ${cols.map(() => "").join(" | ")} | ${r.calls ?? ""} | ${mins(r.seconds)} |` : `| ${r.model} | ${r.corpus} | **${pct(r.metrics.score)}** | ${cols.map((c) => c[1](r.metrics)).join(" | ")} | ${r.calls ?? ""} | ${mins(r.seconds)} |`);
    for (const r of rows.filter((x) => x.error)) L.push("", `- ${r.model} / ${r.corpus}: \`${r.error}\``);
    L.push("");
  };
  table("intake", "Intake: documents and meeting notes to spec", "Business requirements and a meeting transcript become features, requirements, rules, NFRs and people. Recall: answer-key items found with the right type. Precision: proposals that are in the key (or a grouping such as a capability).", [
    ["Recall", (m) => pct(m.recall)],
    ["Precision", (m) => pct(m.precision)],
    ["Proposed", (m) => m.proposed],
    ["Rejected", (m) => m.rejected],
    ["Open question kept", (m) => (m.questionKept ? "yes" : "no")],
  ]);
  table("features", "Features: code to features", "Pages, components and endpoints grouped into user-facing features. Recall: answer-key features hit. Precision: proposals grounded in real endpoints or screens (half credit when one feature mixes unrelated areas).", [
    ["Recall", (m) => pct(m.recall)],
    ["Precision", (m) => pct(m.precision)],
    ["Endpoints covered", (m) => pct(m.endpointCoverage)],
    ["Proposed", (m) => m.proposed],
    ["Rejected", (m) => m.rejected],
  ]);
  table("summaries", "Summaries: plain-language descriptions of endpoints", "Key facts from the answer key (`summaryFacts`, weighted 3x), plus rules over the code: roles and login named when the code requires them; no invented roles, permissions or status codes; no guessing words (likely, probably); no preamble, links or `:param`; sensible length.", [
    ["Key facts", (m) => pct(m.factRecall)],
    ["Nodes", (m) => m.nodes],
    ["Failed", (m) => m.failed],
  ]);
  table("critique", "Critic: finding wrong summaries", "Planted summaries (`bench/gold/critique.json`): 5 true ones and 10 with one planted error each. Score = average of good ones passed and bad ones caught.", [
    ["Good passed", (m) => pct(m.goodPassed)],
    ["Bad caught", (m) => pct(m.badCaught)],
    ["No verdict", (m) => m.noVerdict],
  ]);

  L.push("## Details", "");
  for (const r of results.filter((x) => x.stage !== "static" && x.metrics)) {
    L.push(`### ${r.model} · ${r.corpus} · ${r.stage}`, "");
    const m = r.metrics;
    if (r.stage === "intake") {
      L.push(`Missed: ${m.missed.join(", ") || "none"}`, "", `Not in the key: ${m.unexpected.join("; ") || "none"}`, "");
      if (m.decisionAsRequirement.length) L.push(`Open decision turned into a requirement: ${m.decisionAsRequirement.join("; ")}`, "");
      L.push("<details><summary>All proposals</summary>", "", ...m.items.map((x) => `- ${x}`), "", "</details>", "");
    } else if (r.stage === "features") {
      L.push(`Missed: ${m.missedGroups.join(", ") || "none"}`, "", ...m.features.map((x) => `- ${x}`), "");
    } else if (r.stage === "summaries") {
      for (const p of m.perNode) {
        const why = [...(p.missedFacts ?? []).map((f) => `missed fact "${f}"`), ...p.failed];
        L.push(`- **${p.id}** ${pct(p.score)}${why.length ? ` (${why.join(", ")})` : ""}: ${p.summary.replace(/\s+/g, " ").slice(0, 400)}`);
      }
      L.push("");
    } else if (r.stage === "critique") {
      L.push("| Endpoint | Planted error | Expected | Critic said |", "|---|---|---|---|");
      for (const o of m.outcomes) L.push(`| ${o.node} | ${o.variant} | ${o.expected} | ${o.correct ? "✅" : "❌"} ${o.got} |`);
      L.push("");
    }
  }
  await writeFile(path.join(dir, "report.md"), L.join("\n"));
}
