/**
 * A critic's rejection must be about what it was shown. Small models copy the example in their instructions
 * ("signing documents and paying for a plan") into a verdict on a group that has nothing of the kind; such a
 * rejection is asked again once, and when the reason still names things the facts do not hold, the code's evidence
 * stands and the page says why.
 */

export interface CriticVerdict {
  verdict: string;
  why: string;
}

/** Words any reason may use without naming a part: judgements, glue, and the names of the things being judged. */
const GENERIC = new Set(
  (
    "about across action actions application areas belong because between capability closely concerns consistent could different distinct " +
    "describe describes doesn either features feature focuses functionalities functionality goals group grouped handles handling " +
    "independent manage management managing mixes mixing module modules other others owned parts proposed purpose purposes related " +
    "responsibilities separate serve serves should single steps their there these things those through together unrelated users would " +
    "accept reject rejected accepted title titles fits combine combines combined grouping concern which where while being since whose under within without among"
  ).split(" "),
);

/** The specific words of a reason (five letters or more) that the facts never mention, compared by their stem. */
export function ungroundedWords(why: string, facts: string): string[] {
  const text = facts.toLowerCase();
  const words = why.toLowerCase().match(/\p{L}{5,}/gu) ?? [];
  return [...new Set(words)].filter((w) => !GENERIC.has(w) && !text.includes(stem(w)));
}

/** signing → sign, adding → add, documents → document, subscription → subscript: enough to find it in the facts. */
function stem(w: string): string {
  const s = w.replace(/(ings?|ed|es|ions?|ly|s)$/, "");
  return s.length >= 3 ? s : w;
}

const list = (ws: string[]) => ws.map((w) => `"${w}"`).join(", ");

/**
 * Ask the critic; a rejection whose reason names things the facts do not hold is asked once more with that said.
 * A second such answer does not count: the result is an accept whose `why` explains it, so the page shows it.
 */
export async function groundedVerdict(prompt: string, ask: (prompt: string) => Promise<CriticVerdict>): Promise<CriticVerdict> {
  const first = await ask(prompt);
  if (first.verdict !== "reject") return first;
  const off = ungroundedWords(first.why, prompt);
  if (!off.length) return first;
  const again = await ask(`${prompt}\n\nAn earlier answer said: "${first.why}". But ${list(off)} is not in these facts. Judge only the parts listed above.`);
  if (again.verdict !== "reject") return again;
  const off2 = ungroundedWords(again.why, prompt);
  if (!off2.length) return again;
  return { verdict: "accept", why: `its rejection named ${list(off2)}, which this group does not hold; kept on the code's evidence` };
}
