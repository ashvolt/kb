# Benchmark: discovery to spec with local models

Runs the discovery steps that use a model on real code and documents, and scores the results against answer keys written by hand. It answers one question: **which local model gives the best spec on this machine, and where does each one fail?**

```bash
pnpm build
ollama serve                                   # models are called on localhost only
node bench/run.mjs --models qwen2.5:7b,llama3.2:3b
node bench/run.mjs --models qwen2.5:14b --stages features   # one stage, results are merged
node bench/run.mjs --models qwen2.5:14b --timeout 20        # give up on a model call after 20 minutes
node bench/run.mjs --report                    # rebuild the report from saved results
```

Models run at temperature 0 (the kbx default), so a rerun gives the same answers and the same score.

## Results on a laptop CPU (i7-1165G7, 16 GB, no GPU), 2026-12-06

| # | Model | Overall | Intake | Features | Summaries | Critic | Time |
|---|---|---|---|---|---|---|---|
| 1 | qwen2.5:14b | 95% | 92% | 100% | 98% | 85% | 25 min |
| 2 | qwen2.5:7b | 88% | 76% | 83% | 99% | 90% | 13 min |
| 3 | qwen2.5:3b | 70% | 27% | 94% | 99% | 50% | 7 min |
| 4 | llama3.2:3b | 69% | 82% | 43% | 98% | 50% | 16 min |
| 5 | llama3.2:1b | 20% | 0% | 0% | 79% | 5% | 10 min |

qwen3:4b was not ranked: the installed build always reasons before it answers, and one call took 43 minutes on this CPU. Full tables and every miss: `results/report.md`.

Output: `bench/results/results.json` (every number) and `bench/results/report.md` (ranking, tables, every miss). Working copies of each run's KB stay in the work folder (`--work`, default the system temp folder), so any score can be inspected page by page.

## What is measured

| Stage | Input | Answer key | Score |
|---|---|---|---|
| static | sample app; RealWorld in Express, FastAPI, Spring (pinned commits) | `gold/shop.json`, `gold/realworld.json` | endpoint F1 (no model) |
| intake | sample app BRD and meeting transcript | `gold/shop.json` (`intake`) | F1: items found with the right type, and proposals that belong |
| features | sample app; RealWorld Express | feature groups by endpoint | F1: feature groups hit, and proposals grounded in real endpoints or screens |
| summaries | 6 endpoints per corpus | rules over the code | share of checks passed: roles and login named, nothing invented, no `:param`, sensible length |
| critique | 5 true and 10 wrong summaries | `gold/critique.json` | average of true ones passed and wrong ones caught |

Overall score: 25% intake, 25% features, 20% summaries, 20% critic, 10% reliability (stages without errors or failed calls).

No model judges another model here: every score is computed from the answer keys and the code.

## Answer keys

The keys are judgments. Two people could group RealWorld's features differently, so feature groups are fine-grained and matched by endpoint overlap: a broad "Manage comments" hits the add, list and delete groups at once. When a model finds something real that a key lacks, fix the key and say why in its `note`.

## Privacy

Models are called through the local Ollama only. The public test repositories are cloned from GitHub once, at pinned commits. Nothing from your own projects is used or sent anywhere.
