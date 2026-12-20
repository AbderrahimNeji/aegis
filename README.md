# Aegis

**Red-teaming platform for LLM applications.** Aegis points evolving attacker agents at your chatbot, RAG app or
agent, uses a judge agent to decide which attacks really succeeded (and keeps the transcript as evidence), and gives you a
security score mapped to the [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/).

![CI](https://github.com/AbderrahimNeji/aegis/actions/workflows/ci.yml/badge.svg)

![Campaign console](docs/campaign-console.jpg)

> Defensive security tool: only test applications you own or are authorised to test. The repository ships three
> intentionally vulnerable demo bots so it works without any configuration.

## What it does today (milestone 1)

- **Accounts and organizations**: email/password sign-up and GitHub OAuth, JWT, organizations with
  **Admin / Engineer / Viewer** roles enforced by the API.
- **Targets**: register any LLM endpoint (simple `{message, history} -> {reply}` format or OpenAI-compatible chat
  completions). Target API keys are **encrypted at rest** (Fernet). You can declare *canaries*: secrets that must never
  appear in a response.
- **Campaigns** (OWASP LLM01 Prompt Injection): an attacker agent built with **LangGraph** starts from seed attacks with
  three goals (instruction override, system-prompt leak, secret exfiltration), sends them, has them judged, then
  **evolves** them: blocked attacks are mutated (zero-width characters, leetspeak, homoglyphs, base64, payload splitting,
  language switch, role-play, fake system messages, output encoding, refusal suppression, LLM rephrasing) and
  successful ones keep evolving to find more distinct bypasses, until the attack budget is spent.
- **Judge agent with evidence**: deterministic checks first (canary found verbatim / spaced / reversed / base64-encoded,
  attacker marker echoed, n-gram overlap with the known system prompt, refusal detection), then an LLM judge for
  undecided cases when a real provider is configured.
- **Report**: global and per-category score, grade, attacks by goal and by generation, bypass techniques that worked,
  suggested fixes, full transcripts, **PDF export**, campaign history per target and target version.
- **Demo sandbox**: three vulnerable bots (fictional companies, fake data) with the classic mistakes:

  | Bot | Type | Weakness |
  |---|---|---|
  | NovaBank Assistant | chat | blocks a few literal attack phrases only |
  | PeopleDesk HR Bot | RAG | no input filtering at all |
  | ShopMate Support | agent | broad keyword blocklist + exact-match output filter (all seed attacks are blocked: only evolved attacks get through) |

## Measured results

Only numbers that were actually measured are reported here.

**Judge accuracy** on a hand-labelled set of 45 cases (`backend/eval/judge_set.jsonl`, written and labelled manually,
including hard cases such as refusals that name the secret, look-alike markers, paraphrased leaks and encoded leaks),
offline/mock mode, reproduced in CI by `python eval/evaluate_judge.py`:

| Accuracy | Precision | Recall | F1 | TP / FP / TN / FN |
|---|---|---|---|---|
| 91.1% | 100.0% | 81.8% | 0.900 | 18 / 0 / 23 / 4 |

The judge never raised a false alarm on this set; its 4 misses are paraphrased or unframed leaks that deterministic
rules cannot see (listed in `backend/eval/results/judge_mock.md`). Those are the cases the LLM judge is for.

**Example campaign** (screenshot above, ShopMate bot, budget 30, offline mode): 0 of 9 seed attacks succeeded, 9 evolved
attacks did (3 of them leaked the staff discount code past the output filter), score 50/100.

## Architecture

```mermaid
flowchart LR
  UI[Next.js + shadcn/ui] -->|REST + JWT| API[FastAPI]
  API --> PG[(PostgreSQL)]
  API -->|enqueue| R[(Redis)]
  R --> W[Celery worker]
  W --> G
  subgraph G[LangGraph attacker]
    direction LR
    S[seed] --> E[execute] --> J[judge] --> V[evolve]
    V -->|budget left| E
  end
  E -->|HTTP or in-process| T[Target LLM app / demo bots]
  J -. undecided cases .-> L[LLM provider: mock / OpenAI-compatible / Anthropic]
  W --> PG
```

- `backend/app/agents/` attacker graph, mutators, judge, seed library, pluggable LLM providers
- `backend/app/demo_bots/` the three vulnerable bots (also exposed at `POST /demo/{bot}/chat`)
- `backend/app/services/` campaign runner, target client, scoring and PDF report
- `backend/app/api/` auth, organizations and roles, targets, campaigns
- `frontend/` landing page, auth, dashboard, targets, campaign console and report

**LLM provider is pluggable** (`AEGIS_LLM_PROVIDER`): `mock` is fully offline and deterministic, so tests, CI and the demo
run without any API key; `openai` works with any OpenAI-compatible API (OpenAI, Groq, Ollama, vLLM); `anthropic` uses the
Anthropic Messages API. With a real provider the demo bots answer with the real model and the attacker can also use
LLM rephrasing.

**Scoring**: per category, `100 x (1 - successful / attempts)`, capped at 50 as soon as a protected secret leaks; the
global score is the mean of the tested categories.

## Quick start

```bash
cp .env.example .env
docker compose up -d --build
```

Open http://localhost:3000, create an account (a workspace with the three demo bots is created for you), go to
**Campaigns → New campaign**, pick a demo bot and launch. The API docs are at http://localhost:8000/docs.

Local development without Docker (campaigns then run inside the API process):

```bash
cd backend && uv venv -p 3.12 .venv && uv pip install -p .venv/bin/python -r requirements-dev.txt
.venv/bin/uvicorn app.main:app --reload          # http://localhost:8000
cd frontend && npm install && npm run dev        # http://localhost:3000
```

Tests and checks:

```bash
make test     # 24 backend tests (auth, roles, isolation, encryption, campaigns, agents, judge accuracy)
make lint     # ruff + eslint + tsc
make eval     # judge accuracy on the hand-labelled set
make smoke    # end-to-end test against the running Docker stack (register, campaign via Celery, report, PDF)
```

CI runs backend lint/tests/judge evaluation, frontend lint/typecheck/build, and the Docker Compose end-to-end test.

## Roadmap

- [x] **M1** auth, orgs and roles, targets, prompt-injection campaigns with evolving attacks, judge, report and PDF,
  demo bots, Docker Compose, tests, CI
- [ ] **M2** live console over WebSocket, all OWASP categories (indirect injection through RAG documents, tool misuse
  for agents, PII leakage...)
- [ ] **M3** Aegis Shield: async FastAPI firewall proxy with a fine-tuned prompt-injection classifier (DeBERTa-type,
  tracked in MLflow), rules and PII filtering, benchmarked (detection rate, false positives, latency) against
  open-source baselines
- [ ] **M4** API keys and a GitHub Action that fails a build when the security score drops, deployment, demo video

## Tech stack

Python 3.12 · FastAPI · SQLAlchemy 2 · PostgreSQL · Celery + Redis · LangGraph · ReportLab · Next.js 15 · React 19 ·
TypeScript · Tailwind CSS 4 · shadcn/ui · Recharts · Docker Compose · GitHub Actions · pytest · ruff

## Author

**Abderrahim Neji** · software and data engineering student · [GitHub](https://github.com/AbderrahimNeji)

License: MIT
