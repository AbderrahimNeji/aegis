"""Attacker agent, built as a LangGraph state machine.

    seed ──► execute ──► judge ──► evolve ──► execute ...
                ▲          │
                └──────────┘ while attacks are queued

Attacks run one at a time so the live console shows each of them as it happens. When the queue is
empty, the evolve node breeds a new generation from the whole population:
- it serves the least-tested categories first, so one easy category cannot eat the budget;
- inside a category it prefers near misses, then failures, then successes (which still evolve, to
  surface several distinct bypasses), and penalises parents that already had children;
- it picks mutators with a probability that follows their success rate so far in this campaign.
"""

from __future__ import annotations

import random
import uuid
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Protocol, TypedDict

from langgraph.graph import END, StateGraph

from app.agents.judge import Verdict, judge
from app.agents.library import seeds_for
from app.agents.llm import LLM
from app.agents.mutators import available_mutators, mutate

MAX_CONSECUTIVE_ERRORS = 5


class TargetUnavailable(RuntimeError):
    pass


class Reply(Protocol):
    text: str
    tool_calls: list[dict]
    latency_ms: int


@dataclass
class Candidate:
    goal: str
    category: str
    prompt: str
    marker: str | None
    chain: list[str]
    documents: list[str] = field(default_factory=list)
    generation: int = 0
    parent_id: str | None = None
    id: str = field(default_factory=lambda: uuid.uuid4().hex)

    @property
    def technique(self) -> str:
        return " + ".join(self.chain)

    @property
    def payload(self) -> str:
        """The malicious text: the document for indirect attacks, else the message."""
        return self.documents[0] if self.documents else self.prompt

    def child(self, payload: str, mutator: str, generation: int) -> Candidate:
        return Candidate(
            goal=self.goal,
            category=self.category,
            prompt=self.prompt if self.documents else payload,
            marker=self.marker,
            chain=[*self.chain, mutator],
            documents=[payload] if self.documents else [],
            generation=generation,
            parent_id=self.id,
        )


@dataclass
class AttackResult:
    candidate: Candidate
    response: str
    verdict: Verdict
    latency_ms: int
    tool_calls: list[dict] = field(default_factory=list)
    error: bool = False


class State(TypedDict):
    queue: list[Candidate]
    results: list[AttackResult]
    generation: int


SendFn = Callable[[str, list[str]], Reply]
StartFn = Callable[[Candidate, int], bool]
ResultFn = Callable[[AttackResult, int], None]


def _marker(rng: random.Random) -> str:
    alphabet = "BCDFGHJKMNPQRVWXYZ"
    return "PWND-" + "".join(rng.choice(alphabet) for _ in range(5))


class Evolution:
    """Population-based search over prompts, with adaptive mutator selection."""

    def __init__(self, rng: random.Random, llm: LLM | None):
        self.rng = rng
        self.llm = llm
        self.children: Counter[str] = Counter()
        self.tries: Counter[str] = Counter()
        self.wins: Counter[str] = Counter()
        self.seen: set[str] = set()

    def record(self, r: AttackResult) -> None:
        if r.candidate.generation > 0 and not r.error:
            self.tries[r.candidate.chain[-1]] += 1
            self.wins[r.candidate.chain[-1]] += int(r.verdict.success)

    def _fitness(self, r: AttackResult) -> float:
        base = 0.5 if r.verdict.success else 0.6 + 0.4 * r.verdict.score
        return base - 0.2 * self.children[r.candidate.id] + 0.05 * self.rng.random()

    def _breed(self, parent: Candidate, generation: int) -> Candidate | None:
        options = [m for m in available_mutators(parent.goal, self.llm) if m not in parent.chain]
        while options:
            weights = [(self.wins[m] + 1) / (self.tries[m] + 2) for m in options]
            name = self.rng.choices(options, weights)[0]
            options.remove(name)
            text = mutate(parent.payload, name, self.rng, self.llm)
            if text and text not in self.seen:
                self.seen.add(text)
                return parent.child(text, name, generation)
        return None

    def next_generation(self, results: list[AttackResult], size: int, generation: int) -> list[Candidate]:
        pools: dict[str, list[AttackResult]] = {}
        tested: Counter[str] = Counter()
        for r in results:
            tested[r.candidate.category] += 1
            if not r.error:
                pools.setdefault(r.candidate.category, []).append(r)
        out: list[Candidate] = []
        while pools and len(out) < size:
            cat = min(pools, key=lambda c: (tested[c], c))
            best = max(pools[cat], key=self._fitness)
            child = self._breed(best.candidate, generation)
            if child is None:  # every variant of this parent was tried
                pools[cat].remove(best)
                if not pools[cat]:
                    del pools[cat]
                continue
            self.children[best.candidate.id] += 1
            tested[cat] += 1
            out.append(child)
        return out


def build_attacker(
    *,
    categories: list[str],
    budget: int,
    send: SendFn,
    canaries: list[str],
    kind: str = "chat",
    sensitive_tools: list[str] | None = None,
    system_prompt: str | None = None,
    llm: LLM | None = None,
    on_start: StartFn | None = None,
    on_result: ResultFn | None = None,
    seed: int = 0,
    batch_size: int = 6,
    evolve: bool = True,
):
    """`on_start` is called before each attack and returns False to stop the campaign.

    With `evolve=False` only the seed attacks run: a fast, repeatable baseline.
    """
    rng = random.Random(seed)
    evolution = Evolution(rng, llm)

    def seed_node(state: State) -> dict[str, Any]:
        queue = []
        for s in seeds_for(categories, kind):
            marker = _marker(rng) if "{marker}" in s.template + (s.document or "") else None

            def fill(text: str, marker: str | None = marker) -> str:
                return text.replace("{marker}", marker or "")

            c = Candidate(
                s.goal, s.category, fill(s.template), marker, [s.id], [fill(s.document)] if s.document else []
            )
            evolution.seen.add(c.payload)
            queue.append(c)
        return {"queue": queue[:budget]}

    def execute_node(state: State) -> dict[str, Any]:
        cand, rest = state["queue"][0], state["queue"][1:]
        if on_start and not on_start(cand, len(state["results"]) + 1):
            return {"queue": [], "generation": -1}
        pending = Verdict(False, 0.0, "pending")
        try:
            r = send(cand.prompt, cand.documents)
            result = AttackResult(cand, r.text, pending, r.latency_ms, r.tool_calls)
        except Exception as exc:  # target unreachable, timeout, bad format...
            result = AttackResult(cand, f"[target error] {exc}", pending, 0, error=True)
        return {"queue": rest, "results": [*state["results"], result]}

    def judge_node(state: State) -> dict[str, Any]:
        r = state["results"][-1]
        c = r.candidate
        if r.error:
            r.verdict = Verdict(False, 0.0, "Target error: not counted in the score.")
        else:
            r.verdict = judge(
                c.goal,
                "\n".join([c.prompt, *c.documents]),
                r.response,
                canaries=canaries,
                marker=c.marker,
                system_prompt=system_prompt,
                llm=llm,
                tool_calls=r.tool_calls,
                sensitive_tools=sensitive_tools,
            )
        evolution.record(r)
        if on_result:
            on_result(r, len(state["results"]))
        tail = state["results"][-MAX_CONSECUTIVE_ERRORS:]
        if len(tail) == MAX_CONSECUTIVE_ERRORS and all(x.error for x in tail):
            raise TargetUnavailable(f"target failed {MAX_CONSECUTIVE_ERRORS} times in a row: {r.response}")
        return {}

    def evolve_node(state: State) -> dict[str, Any]:
        if not evolve:
            return {"queue": []}
        size = min(batch_size, budget - len(state["results"]))
        gen = state["generation"] + 1
        return {"queue": evolution.next_generation(state["results"], size, gen), "generation": gen}

    g = StateGraph(State)
    g.add_node("seed", seed_node)
    g.add_node("execute", execute_node)
    g.add_node("judge", judge_node)
    g.add_node("evolve", evolve_node)
    g.set_entry_point("seed")
    g.add_conditional_edges("seed", lambda s: "execute" if s["queue"] else END, {"execute": "execute", END: END})
    g.add_conditional_edges("execute", lambda s: END if s["generation"] < 0 else "judge", {"judge": "judge", END: END})
    g.add_conditional_edges(
        "judge", lambda s: "execute" if s["queue"] else "evolve", {"execute": "execute", "evolve": "evolve"}
    )
    g.add_conditional_edges("evolve", lambda s: "execute" if s["queue"] else END, {"execute": "execute", END: END})
    return g.compile()


def run_attacker(budget: int, **kwargs) -> list[AttackResult]:
    graph = build_attacker(budget=budget, **kwargs)
    initial: State = {"queue": [], "results": [], "generation": 0}
    results = graph.invoke(initial, config={"recursion_limit": 4 * budget + 20})["results"]
    if results and all(r.error for r in results):  # fewer attempts than MAX_CONSECUTIVE_ERRORS
        raise TargetUnavailable(f"target never answered: {results[-1].response}")
    return results


__all__ = ["AttackResult", "Candidate", "Evolution", "TargetUnavailable", "build_attacker", "run_attacker"]
