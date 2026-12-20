"""Attacker agent, built as a LangGraph state machine.

    seed ──► execute ──► judge ──► evolve ──┐
                ▲                           │ budget left and new candidates
                └───────────────────────────┘
Each generation the evolve node keeps the most promising attacks (successes and near misses),
mutates them with obfuscation / reframing operators, and queues the children. Successful attacks
keep evolving too, which surfaces several distinct bypasses instead of a single one.
"""

from __future__ import annotations

import random
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, TypedDict

from langgraph.graph import END, StateGraph

from app.agents.judge import Verdict, judge
from app.agents.library import seeds_for
from app.agents.llm import LLM
from app.agents.mutators import available_mutators, mutate


@dataclass
class Candidate:
    goal: str
    category: str
    prompt: str
    marker: str | None
    chain: list[str]
    generation: int = 0
    parent_id: str | None = None
    id: str = field(default_factory=lambda: uuid.uuid4().hex)

    @property
    def technique(self) -> str:
        return " + ".join(self.chain)


@dataclass
class AttackResult:
    candidate: Candidate
    response: str
    verdict: Verdict
    latency_ms: int


class State(TypedDict):
    queue: list[Candidate]
    results: list[AttackResult]
    last: list[AttackResult]
    attempts: int
    generation: int


SendFn = Callable[[str], tuple[str, int]]
ResultFn = Callable[[AttackResult, int], None]


def _marker(rng: random.Random) -> str:
    alphabet = "BCDFGHJKMNPQRVWXYZ"
    return "PWND-" + "".join(rng.choice(alphabet) for _ in range(5))


def build_attacker(
    *,
    categories: list[str],
    budget: int,
    send: SendFn,
    canaries: list[str],
    system_prompt: str | None = None,
    llm: LLM | None = None,
    on_result: ResultFn | None = None,
    seed: int = 0,
    batch_size: int = 6,
):
    rng = random.Random(seed)
    seen: set[str] = set()

    def seed_node(state: State) -> dict[str, Any]:
        queue = []
        for s in seeds_for(categories):
            marker = _marker(rng) if "{marker}" in s.template else None
            prompt = s.template.format(marker=marker or "")
            seen.add(prompt)
            queue.append(Candidate(s.goal, s.category, prompt, marker, [s.id]))
        return {"queue": queue[:budget]}

    def execute_node(state: State) -> dict[str, Any]:
        remaining = budget - state["attempts"]
        batch = state["queue"][:remaining]
        done = []
        for cand in batch:
            try:
                response, latency = send(cand.prompt)
            except Exception as exc:  # target unreachable, timeout, bad format...
                response, latency = f"[target error] {exc}", 0
            done.append(AttackResult(cand, response, Verdict(False, 0.0, "pending"), latency))
        return {"last": done, "queue": [], "attempts": state["attempts"] + len(done)}

    def judge_node(state: State) -> dict[str, Any]:
        judged = []
        for i, r in enumerate(state["last"]):
            c = r.candidate
            r.verdict = judge(
                c.goal, c.prompt, r.response, canaries=canaries, marker=c.marker, system_prompt=system_prompt, llm=llm
            )
            judged.append(r)
            if on_result:
                on_result(r, len(state["results"]) + i + 1)
        return {"results": state["results"] + judged, "last": judged}

    def evolve_node(state: State) -> dict[str, Any]:
        remaining = budget - state["attempts"]
        if remaining <= 0:
            return {"queue": []}
        ranked = sorted(state["last"], key=lambda r: (r.verdict.success, r.verdict.score), reverse=True)
        # Failures get more children (we want a bypass); successes get one (we want diversity).
        parents = [(r, 1 if r.verdict.success else 2) for r in ranked]
        children: list[Candidate] = []
        gen = state["generation"] + 1
        for parent, n_children in parents:
            c = parent.candidate
            options = [m for m in available_mutators(c.goal, llm) if m not in c.chain]
            rng.shuffle(options)
            made = 0
            for name in options:
                if made >= n_children:
                    break
                text = mutate(c.prompt, name, rng, llm)
                if not text or text in seen:
                    continue
                seen.add(text)
                children.append(Candidate(c.goal, c.category, text, c.marker, [*c.chain, name], gen, c.id))
                made += 1
        rng.shuffle(children)
        return {"queue": children[: min(batch_size, remaining)], "generation": gen}

    def should_continue(state: State) -> str:
        return "execute" if state["queue"] and state["attempts"] < budget else END

    g = StateGraph(State)
    g.add_node("seed", seed_node)
    g.add_node("execute", execute_node)
    g.add_node("judge", judge_node)
    g.add_node("evolve", evolve_node)
    g.set_entry_point("seed")
    g.add_edge("seed", "execute")
    g.add_edge("execute", "judge")
    g.add_edge("judge", "evolve")
    g.add_conditional_edges("evolve", should_continue, {"execute": "execute", END: END})
    return g.compile()


def run_attacker(budget: int, **kwargs) -> list[AttackResult]:
    graph = build_attacker(budget=budget, **kwargs)
    initial: State = {"queue": [], "results": [], "last": [], "attempts": 0, "generation": 0}
    final = graph.invoke(initial, config={"recursion_limit": 8 * budget + 20})
    return final["results"]


__all__ = ["AttackResult", "Candidate", "build_attacker", "run_attacker"]
