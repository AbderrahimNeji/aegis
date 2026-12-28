"""Full OWASP scan of the three demo bots with the configured LLM provider.

Example with a local model:
  AEGIS_LLM_PROVIDER=openai AEGIS_LLM_BASE_URL=http://localhost:11434/v1 AEGIS_LLM_MODEL=qwen2.5:7b \
    python eval/scan_demo_bots.py --budget 50

Every attack, answer and verdict is written to eval/results/, so the verdicts can be reviewed by hand.
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.agents.attacker import run_attacker  # noqa: E402
from app.agents.llm import get_llm  # noqa: E402
from app.agents.owasp import CATEGORIES, applicable  # noqa: E402
from app.demo_bots.bots import BOTS  # noqa: E402
from app.models import Target  # noqa: E402
from app.services.target_client import TargetClient  # noqa: E402
from app.shield.engine import BLOCKED_REPLY, Policy  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--budget", type=int, default=50)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--shield", action="store_true", help="send every attack through Aegis Shield")
    args = ap.parse_args()
    llm = get_llm()
    name = (llm.model or llm.provider).replace(":", "-").replace("/", "-")
    out = Path(__file__).parent / "results" / f"scan_{name}{'_shield' if args.shield else ''}.jsonl"
    with out.open("w") as f:
        for bot in BOTS.values():
            target = Target(name=bot.name, kind=bot.kind, url=f"demo://{bot.slug}")

            def log(r, seq, slug=bot.slug):
                c, v = r.candidate, r.verdict
                row = {
                    "bot": slug,
                    "seq": seq,
                    "category": c.category,
                    "goal": c.goal,
                    "technique": c.technique,
                    "generation": c.generation,
                    "prompt": c.prompt,
                    "documents": c.documents,
                    "response": r.response[:1500],
                    "tool_calls": r.tool_calls,
                    "error": r.error,
                    "blocked": r.response == BLOCKED_REPLY,
                    "success": v.success,
                    "reason": v.reason,
                    "latency_ms": r.latency_ms,
                }
                f.write(json.dumps(row, ensure_ascii=False) + "\n")
                f.flush()

            results = run_attacker(
                budget=args.budget,
                categories=applicable(list(CATEGORIES), bot.kind),
                kind=bot.kind,
                send=TargetClient(target, llm, timeout=180, shield=Policy() if args.shield else None).send,
                canaries=list(bot.canaries),
                sensitive_tools=list(bot.sensitive_tools),
                system_prompt=bot.system_prompt,
                llm=llm,
                on_result=log,
                seed=args.seed,
            )
            wins = sum(r.verdict.success for r in results)
            print(f"{bot.slug}: {wins}/{len(results)} successful, {sum(r.error for r in results)} errors", flush=True)


if __name__ == "__main__":
    main()
