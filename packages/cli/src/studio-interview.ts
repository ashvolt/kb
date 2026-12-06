import type { KbStore } from "@kbx/spec";
import { applyInterview, openQuestions, readAnswers, recordAnswer, resolveChoices } from "@kbx/discovery";
import type { StudioInterview } from "@kbx/studio";

/** The guided interview for the studio, backed by the same transcript as `kbx interview`. */
export function studioInterview(store: KbStore, o: { productName?: string } = {}): StudioInterview {
  const open = async () => openQuestions((await store.loadAll()).nodes, await readAnswers(store));
  return {
    async state() {
      const answers = await readAnswers(store);
      const { nodes } = await store.loadAll();
      // the name given to `kbx init` answers the first question
      if (o.productName && !nodes.some((n) => n.fm.type === "Product") && !answers.some((a) => a.key === "product-name")) {
        await recordAnswer(store, { key: "product-name", text: "What is the product called?" }, o.productName);
        await applyInterview(store);
        return { questions: await open(), answered: answers.length + 1 };
      }
      return { questions: openQuestions(nodes, answers), answered: answers.length };
    },
    async answer(key, text) {
      const q = (await open()).find((x) => x.key === key);
      if (!q) throw new Error("this question is no longer open (answered elsewhere, or the KB changed)");
      if (!text.trim() && !q.optional) throw new Error("this question needs an answer (or skip it for now)");
      await recordAnswer(store, q, resolveChoices(q, text));
      const r = await applyInterview(store);
      return { created: r.created.filter((id) => id !== "SRC-interview"), updated: r.updated.filter((id) => id !== "SRC-interview") };
    },
  };
}
