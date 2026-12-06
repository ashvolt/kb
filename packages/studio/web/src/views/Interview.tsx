import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type InterviewQuestion, type InterviewState } from "../api";
import { useKb } from "../store";
import { NodeLink } from "../ui";

const SECTIONS: Record<InterviewQuestion["section"], string> = {
  product: "Product",
  people: "People",
  capabilities: "Capabilities",
  features: "Features",
  quality: "Quality",
  context: "Context",
};

/**
 * The guided interview: one question at a time about what the KB is still missing.
 * Answers go to the same transcript as `kbx interview` and become proposed pages.
 */
export function Interview() {
  const { meta, refresh } = useKb();
  const [state, setState] = useState<InterviewState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [added, setAdded] = useState<{ question: string; ids: string[] } | null>(null);

  const load = useCallback(async () => {
    try {
      setState(await api.interview());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const questions = state?.questions ?? [];
  const current = useMemo(
    () => questions.find((q) => q.key === key) ?? questions.find((q) => !skipped.has(q.key)) ?? questions[0],
    [questions, key, skipped],
  );

  if (!meta) return null;
  if (!meta.interview) return <p className="empty">The interview is available when the studio is started with <code>kbx studio</code>.</p>;

  const submit = async (q: InterviewQuestion, text: string) => {
    try {
      const r = await api.answer(q.key, text);
      setAdded({ question: q.text, ids: r.created });
      setKey(null);
      await Promise.all([load(), refresh()]);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="page interview">
      <h1>Interview</h1>
      <p className="hint">
        Questions about what the knowledge base is still missing. Each line of an answer becomes a <b>proposed</b> page that waits in the review
        queue. The same questions are asked by <code>kbx interview</code>; answers are kept in <code>kb/_assets/interview/answers.md</code>.
      </p>
      {error && <div className="banner error">{error}</div>}
      {added && (
        <div className="banner ok">
          {added.ids.length ? (
            <>
              Added:{" "}
              {added.ids.map((id, i) => (
                <span key={id}>
                  {i > 0 && ", "}
                  <NodeLink id={id} />
                </span>
              ))}
            </>
          ) : (
            <>Saved “{added.question}”.</>
          )}
        </div>
      )}
      {state && (
        <p className="muted small">
          {state.answered} answered · {questions.length} open
        </p>
      )}
      {state && !current && <p className="empty">Nothing left to ask. New features (from intake, the code or Figma) bring new questions.</p>}
      {current && (
        <QuestionCard
          key={current.key}
          q={current}
          onAnswer={(text) => submit(current, text)}
          onSkip={() => {
            setSkipped((s) => new Set([...s, current.key]));
            setKey(questions.find((q) => q.key !== current.key && !skipped.has(q.key))?.key ?? null);
          }}
        />
      )}
      {questions.length > 1 && (
        <>
          <h3>Open questions</h3>
          {(Object.keys(SECTIONS) as InterviewQuestion["section"][]).map((s) => {
            const qs = questions.filter((q) => q.section === s);
            if (!qs.length) return null;
            return (
              <div key={s} className="iv-section">
                <h4>{SECTIONS[s]}</h4>
                <ul>
                  {qs.map((q) => (
                    <li key={q.key}>
                      <a
                        href="#"
                        className={q.key === current?.key ? "active" : skipped.has(q.key) ? "muted" : ""}
                        onClick={(e) => {
                          e.preventDefault();
                          setKey(q.key);
                        }}
                      >
                        {q.text}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}

function QuestionCard({ q, onAnswer, onSkip }: { q: InterviewQuestion; onAnswer: (text: string) => Promise<void>; onSkip: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const toggle = (name: string) => setText(lines.includes(name) ? lines.filter((l) => l !== name).join("\n") : [...lines, name].join("\n"));
  const send = async (t: string) => {
    setBusy(true);
    try {
      await onAnswer(t);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="iv-card"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) send(text);
      }}
    >
      <span className="pill">{SECTIONS[q.section]}</span>
      <h2>{q.text}</h2>
      <p className="muted">{q.help}</p>
      {!!q.choices?.length && (
        <div className="iv-choices">
          {q.choices.map((c) => (
            <button type="button" key={c} className={lines.includes(c) ? "chip on" : "chip"} onClick={() => toggle(c)}>
              {c}
            </button>
          ))}
        </div>
      )}
      <textarea
        ref={ref}
        rows={q.list ? 6 : 3}
        value={text}
        placeholder={q.list ? "One per line" : ""}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && text.trim()) {
            e.preventDefault();
            send(text);
          }
        }}
      />
      <div className="row">
        <button className="primary" disabled={busy || !text.trim()}>
          Save answer
        </button>
        {q.optional && (
          <button type="button" disabled={busy} onClick={() => send("")}>
            Nothing to add
          </button>
        )}
        <button type="button" disabled={busy} onClick={onSkip}>
          Skip for now
        </button>
        <span className="muted small">Ctrl+Enter saves</span>
      </div>
    </form>
  );
}
