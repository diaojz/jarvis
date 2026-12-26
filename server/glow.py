"""Why the planet shines where it does. Every light on it is one memory; this says how bright the topics are and what for.
Only facts that can be counted, no model is asked. The order of `topics` is the order of the clusters on the map."""
import json, time
from collections import Counter
from datetime import datetime

from . import atlas, future
from .grow import cited

SHARE = {"count": 0.30, "recent": 0.25, "recall": 0.20, "insight": 0.15, "bond": 0.10}   # what a topic's light is made of
BECAUSE = {"count": "记忆多", "recent": "最近还有新的", "recall": "常被想起", "insight": "有你点亮的领悟", "bond": "和别的记忆连得多"}
TIES = 400


def _day(ts): return f"{datetime.fromtimestamp(ts):%Y-%m-%d}"


def recalls(v) -> Counter:
    """In how many answers every memory was really quoted, by all three voices. What somebody said in distress is left out."""
    n, asked = Counter(), {}
    for r in v.db.execute("SELECT role,mode,text,sources FROM dialog ORDER BY id"):
        if r["role"] == "user":
            asked[r["mode"]] = r["text"]
        elif not future.DANGER.search(asked.get(r["mode"], "")):
            n.update(cited(r["text"], json.loads(r["sources"] or "[]")))
    for r in v.db.execute("SELECT text,meta FROM fog_turns WHERE role='assistant'"):
        if not (m := json.loads(r["meta"])).get("danger"):
            n.update(cited(r["text"], m.get("sources", [])))
    return n


def of(v) -> dict:
    a, now = atlas.build(v), time.time()
    where, when = {p[0]: p[5] for p in a["points"]}, {p[0]: p[6] for p in a["points"]}
    n = recalls(v)
    n = {i: c for i, c in n.items() if i in where}
    ties = [r for r in v.db.execute("SELECT a,b,why FROM bonds ORDER BY ts DESC,id DESC") if r["a"] in where and r["b"] in where]
    seen = [{"fog": r["fog"], "text": r["text"], "ts": r["ts"], "ids": [s["id"] for s in json.loads(r["sources"]) if s["id"] in where]}
            for r in v.db.execute("SELECT fog,text,sources,ts FROM fog_lights ORDER BY ts DESC,id DESC")]
    size = Counter(where.values())
    topics = []
    for c in range(len(a["clusters"])):
        ids = [i for i in where if where[i] == c]
        last = max((i for i in ids if when[i] is not None), key=lambda i: (when[i], i), default=None)
        most = max((i for i in ids if i in n), key=lambda i: (n[i], i), default=None)
        tied = {(r["a"], r["b"]): r for r in ties if c in (where[r["a"]], where[r["b"]])}
        lit = [s for s in seen if any(where[i] == c for i in s["ids"])]
        times, tie = sum(n.get(i, 0) for i in ids), next(iter(tied.values()), None)
        part = {"count": (size[c] / max(size.values())) ** 0.5, "recent": 0.5 ** (max(0, now - when[last]) / 86400 / 180) if last else 0,
                "recall": times / (times + 4), "insight": len(lit) / (len(lit) + 1), "bond": len(tied) / (len(tied) + 4)}
        topics.append({"count": size[c], "last": {"id": last, "ts": when[last]} if last else None, "recalls": times, "most": {"id": most, "n": n[most]} if most else None,
                       "bonds": len(tied), "bond": dict(tie) if tie else None,
                       "insights": [{k: s[k] for k in ("fog", "text", "ts")} | {"ids": [i for i in s["ids"] if where[i] == c]} for s in lit[:3]], "lit": len(lit),
                       "light": round(sum(SHARE[k] * x for k, x in part.items()), 3), "part": part})
    rank = sorted(range(len(topics)), key=lambda c: -topics[c]["light"])
    for r, c in enumerate(rank):
        t = topics[c]
        t["why"] = _why(t, r + 1, len(topics), t.pop("part"))
    return {"base": a.get("base"), "total": a["total"], "shown": len(where), "topics": topics, "recalled": n,
            "lit": sorted({i for s in seen for i in s["ids"]}), "bonds": list(dict.fromkeys((r["a"], r["b"]) for r in ties))[:TIES]}


def _why(t, rank, of_, part) -> str:
    """One or two sentences, and nothing in them that is not counted above."""
    facts = [f"这里有 {t['count']} 段记忆" + (f"，最近一段在 {_day(t['last']['ts'])}" if t["last"] else "，都没有写明时间")]
    more = [s for ok, s in ((t["recalls"], f"在回答里被引用过 {t['recalls']} 次"), (t["bonds"], f"有 {t['bonds']} 条光脉"), (t["lit"], f"你点亮过的领悟有 {t['lit']} 句来自这里")) if ok]
    best = sorted(part, key=lambda k: -SHARE[k] * part[k])[:2]
    place = f"{of_} 个主题里它亮度排第 {rank}" if of_ > 1 else "目前只有这一个主题"
    return "，".join([facts[0], *more]) + f"。{place}，主要因为{'、'.join(BECAUSE[k] for k in best if part[k] > 0)}。"
