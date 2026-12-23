"""Repeat the four-ticket support exercise locally with only Python 3.10+."""
from collections import Counter
from contextlib import ExitStack
from hashlib import sha256
from itertools import combinations
import json
from pathlib import Path
import platform
from statistics import median
from time import perf_counter_ns
from unittest.mock import patch

import compare_tickets as pairwise
import review_queue as queue

DOCS = Path(__file__).resolve().parent / "docs"
FILES = tuple(DOCS / f"sn{case}.json" for case in ("46-ticket", "120-ticket", "46-browser", "3-ticket"))


def all_pairs():
    comparisons = []
    for (i, a), (j, b) in combinations(enumerate(FILES, start=1), 2):
        r = pairwise.compare_tickets(pairwise._read(a), pairwise._read(b))
        comparisons.append(([i, j], r["status"]))
    return comparisons


def batch():
    return queue.review(FILES)


def run():
    def reject(*args, **kwargs):
        raise RuntimeError("This exercise uses recorded responses only")
    with ExitStack() as guard:
        for name in ["socket.getaddrinfo", "socket.socket.connect", "socket.socket.connect_ex"]:
            guard.enter_context(patch(name, new=reject))
        with patch.object(pairwise, "_index", wraps=pairwise._index) as p:
            baseline = all_pairs()
        with patch.object(queue, "_index", wraps=queue._index) as b:
            report = batch()
        repeated = [ids for ids, outcome in baseline if outcome == "same_change"]
        if (repeated != report["suggestions"] or repeated != [[1, 3]]
                or p.call_count != 12 or b.call_count != 4
                or report["checked_pairs"] != 1
                or Counter(s for _, s in baseline) != {"same_change": 1, "different_scope": 5}):
            raise ValueError("Recordings or decisions changed. Inspect each ticket.")
        timings = {"all_pairs": [], "queue": []}
        methods = [("all_pairs", all_pairs), ("queue", batch)]
        for i in range(10):
            for name, operation in (methods if i % 2 == 0 else methods[::-1]):
                start = perf_counter_ns()
                result = operation()
                elapsed = perf_counter_ns() - start
                if result != (baseline if name == "all_pairs" else report):
                    raise ValueError("Replay result changed during timing")
                timings[name].append(round(elapsed / 1e6, 3))
        return {
            "format": "subnet-checkpoint/queue-exercise-1",
            "python": platform.python_version(),
            "files": [{"file": p.name, "sha256": sha256(p.read_bytes()).hexdigest()} for p in FILES],
            "baseline": {"pairs": baseline, "replays": p.call_count},
            "queue": {"suggestions": report["suggestions"], "checked_pairs": report["checked_pairs"],
                      "replays": b.call_count},
            "elapsed_ms": timings,
            "median_ms": {name: round(median(runs), 3) for name, runs in timings.items()},
            "scope": "In-process file reads and computation on four saved tickets. No live RPC, network authentication, human timing or adoption measurement."
        }


if __name__ == "__main__":
    print(json.dumps(run(), indent=2))
