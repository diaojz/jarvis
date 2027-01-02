"""How often the answers are right, with your own model, on a fictional person:

    .venv/bin/python scripts/eval.py --model qwen2.5:7b                       # Ollama on this machine
    .venv/bin/python scripts/eval.py --base-url https://… --model …           # key from JARVIS_EVAL_KEY; costs money
    … --paste        the same model without JARVIS: everything pasted into one prompt

Every mark is given by code, none by a model. Your own data/ is never opened."""
import argparse, json, os, re, sys, tempfile, time
from collections import defaultdict
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
os.environ["JARVIS_DATA"] = tempfile.mkdtemp(prefix="jarvis-eval-")          # before the server is imported
sys.path.insert(0, str(ROOT))
from eval.questions import EXTRA, Q, N                                       # noqa: E402
from server import brain, config, demo, ingest, mock, store                  # noqa: E402


def truth(v, p):
    """{top}: counted here with plain SQL, by another road than the one being tested."""
    db, me = v.db, v.names()

    def top(only=None, year=None):
        n = defaultdict(int)
        for who, ts in db.execute("SELECT sender,ts FROM messages"):
            if who not in me and (not only or who in only) and (not year or datetime.fromtimestamp(ts).year == year):
                n[who] += 1
        return max(n, key=n.get)
    if p == "{top}": return top()
    if p == "{top@2024}": return top(year=2024)
    if p.startswith("{top:"): return top(p[5:-1].split())
    if p == "{not}": return "^.{0,12}(刘主管|小满|苏晚|周屿|爸爸)"
    if p == "{chunks}": return str(db.execute("SELECT count(*) FROM chunks").fetchone()[0])
    if p == "{nov}": return re.search(r"新增咨询 (\d+)", db.execute("SELECT text FROM chunks WHERE text LIKE '%2026年11月销售汇总%'").fetchone()[0])[1]
    return p


def numbers(s):
    return set(re.findall(r"\d+(?:\.\d+)?", re.sub(r"\[\d+\]", "", s)))


def loose(answer, hits):
    """Sentences with a reference whose numbers are in none of the memories they refer to. Dates are written many ways, so the heading counts too."""
    bad = []
    for s in re.split(r"(?<=[。！？\n])", re.sub(r"([。！？])((?:\s*\[\d+\])+)", r"\2\1", answer)):
        ids = [int(x) for x in re.findall(r"\[(\d+)\]", s)]
        if ids and (n := numbers(s)):
            src = " ".join(f"{brain.day(hits[i - 1]['ts'])} {hits[i - 1]['title']} {hits[i - 1]['text']}" for i in ids if i <= len(hits))
            have = numbers(src) | {str(int(x)) for x in re.findall(r"\d+", src)}
            if n - have:
                bad.append((s.strip(), sorted(n - have)))
    return bad


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--model", required=True); a.add_argument("--base-url"); a.add_argument("--paste", action="store_true")
    a.add_argument("--only"); a.add_argument("--json"); a.add_argument("-v", action="store_true")
    o = a.parse_args()
    config.VAULTS.mkdir(parents=True, exist_ok=True)
    config.save({"provider": "openai", "base_url": o.base_url, "model": o.model, "api_key": os.environ.get("JARVIS_EVAL_KEY", "")} if o.base_url
                else {"provider": "ollama", "local_model": o.model})
    config.save({"grow": False})
    v = store.vault(demo.create()["id"])
    mock.fill(v)
    for title, kind, d, text in EXTRA:
        ingest.add_note(v.id, text, title, kind, datetime.fromisoformat(d + "T20:00").timestamp())
    everything = "\n\n".join(f"[{i}] {brain.day(r[0])} · {r[1]}\n{r[2]}" for i, r in enumerate(
        v.db.execute("SELECT c.ts,d.title,c.text FROM chunks c JOIN docs d ON d.id=c.doc_id ORDER BY c.ts"), 1)) if o.paste else ""
    out = []
    for kind, q, evidence, must, never in Q:
        if o.only and o.only != kind:
            continue
        with v.tx() as db:
            db.execute("DELETE FROM dialog")                                # every question on its own
        t0, answer, hits, error = time.time(), "", [], ""
        if o.paste:
            try:
                answer = paste(o, everything, q)
            except Exception as e:
                error = f"{type(e).__name__}: {e}"
        else:
            for ev, data in brain.chat(v, q):
                if ev == "recall": hits = data["hits"]
                elif ev == "token": answer += data
                elif ev == "error": error = data["message"]
        plain = re.sub(r"\s?\[\d+\]", "", answer)
        refs = [int(x) for x in re.findall(r"\[(\d+)\]", answer)]
        r = {"kind": kind, "q": q, "answer": answer, "error": error, "s": round(time.time() - t0, 2),
             "ok": bool(answer) and all(re.search(truth(v, m), plain) for m in must) and not any(re.search(truth(v, m), plain) for m in never)}
        if not o.paste:
            r |= {"found": any(evidence in h["text"] for h in hits) if evidence else None,
                  "cited": any(evidence in hits[i - 1]["text"] for i in refs if i <= len(hits)) if evidence else None,
                  "invalid": sum(not 1 <= i <= len(hits) for i in refs), "loose": loose(answer, hits)}
        out.append(r)
        if o.v or not r["ok"] or r.get("loose"):
            print(("✓" if r["ok"] else "✗"), kind, q, "→", (answer or error).replace("\n", " ")[:170], "| 搜到" if r.get("found") else "", r.get("loose") or "", flush=True)
    share = lambda xs: f"{sum(map(bool, xs))}/{len(xs)}（{sum(map(bool, xs)) / max(1, len(xs)):.0%}）"
    print(f"\n{o.model}{' · 全部资料直接贴进提示词' if o.paste else ' · JARVIS'} · {len(out)} 题")
    for k in dict.fromkeys(r["kind"] for r in out):
        print(f"  {k}：{share([r['ok'] for r in out if r['kind'] == k])}")
    print(f"  合计答对：{share([r['ok'] for r in out])}，每题中位 {sorted(r['s'] for r in out)[len(out) // 2]} 秒")
    if not o.paste:
        e = [r for r in out if r["found"] is not None]
        print(f"  该找的原话搜到了：{share([r['found'] for r in e])}；回答标了那条原话：{share([r['cited'] for r in e])}")
        print(f"  不存在的引用：{sum(r['invalid'] for r in out)} 处；带引用的句子里，数字不在被引原话中：{sum(len(r['loose']) for r in out)} 句")
    if o.json:
        Path(o.json).write_text(json.dumps(out, ensure_ascii=False, indent=1))


def paste(o, everything, q):
    import httpx
    ms = [{"role": "system", "content": f"根据下面的个人资料回答资料主人的问题，第一句直接给答案，资料里没有就说没有记录。现在是 {datetime.now():%Y-%m-%d}。\n\n{everything}"}, {"role": "user", "content": q}]
    if o.base_url:
        r = httpx.post(config.v1(o.base_url) + "/chat/completions", timeout=300, headers={"Authorization": "Bearer " + os.environ.get("JARVIS_EVAL_KEY", "")},
                       json={"model": o.model, "messages": ms})
        r.raise_for_status()
        return r.json()["choices"][0]["message"]["content"]
    r = httpx.post(config.load()["local_url"] + "/api/chat", timeout=600, trust_env=False,
                   json={"model": o.model, "messages": ms, "stream": False, "think": False, "keep_alive": "45m", "options": {"temperature": 0.3, "num_ctx": 65536, "num_predict": 400}})
    r.raise_for_status()
    return r.json()["message"]["content"]


if __name__ == "__main__":
    main()
