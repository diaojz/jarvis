"""An open copy of a person: a plain zip that any computer can read in thirty years, and from which JARVIS rebuilds everything.
`data/` holds every table as JSON Lines, `files/` and `thumbs/` the originals, `阅读/` the same as pages for people.
Nothing in it is encrypted. A table that nobody told this module about is still exported, but tests/test_archive.py fails until it can come back too."""
import base64, hashlib, itertools, json, re, shutil, sqlite3, time, zipfile
from datetime import datetime
from pathlib import Path
from . import config, embed, fog, pack, store

FORMAT, VERSION = "jarvis-archive", 1
SCHEMA = store.SCHEMA + fog.SCHEMA
FTS = {"fts", "fts_data", "fts_idx", "fts_content", "fts_docsize", "fts_config"}       # the word index, made again from the memories
KIND = {"chat": "聊天", "note": "笔记", "post": "发帖", "voice": "语音", "video": "视频", "image": "照片", "call": "通话", "mail": "邮件", "event": "日程",
        "contact": "联系人", "web": "浏览", "interview": "访谈", "said": "对话", "text": "文本", "file": "文件"}
VOICE = {"jarvis": "JARVIS", "twin": "分身", "future": "2030"}
README = """# {name} 的 JARVIS 开放格式导出

导出时间：{when}

**这个压缩包没有加密，里面包括标了「只留本机」的内容。请放在只有你能打开的地方。**

- `阅读/`：直接用任何文本软件或浏览器打开看。先看 `阅读/资料.md`。
- `files/`：你导入的原件，一个字节都没改。文件名是内容指纹，原来的名字在 `阅读/资料.md` 里。早期导入的文字类资料当时没有保存原件，只有读出来的文字。
- `thumbs/`：照片和视频的小图。
- `data/`：全部数据表，每个文件一张表，每行一条 JSON 记录。二进制内容写成 `{{"$base64": "..."}}`。
- `persona.json`：人物资料。
- `manifest.json`：每张表的条数、每个文件的 SHA-256 指纹，用来检查有没有损坏。

## 恢复

在 JARVIS 里选「从备份恢复」，选这个 zip，不需要密码。恢复出来的是一个新人物，不会覆盖已有的。

## 看之前要知道

- `阅读/对话.md`、`阅读/雾.md`、`阅读/发现.md` 里，写明是 JARVIS、分身或 2030 说的话都是 AI 生成的，不是事实。
- 还没揭晓的预测不会出现在 `阅读/` 里；为了能完整恢复，原文在 `data/seals.jsonl`，不想提前知道就别打开。
"""


def _when(t, form="%Y-%m-%d %H:%M") -> str:
    try:
        return datetime.fromtimestamp(t).strftime(form)
    except (TypeError, ValueError, OverflowError, OSError):
        return "没有时间"


def _q(text) -> str:
    return "\n".join("> " + x for x in str(text or "").splitlines()) + "\n\n"


def _own(x) -> str:
    return " · 只留本机" if x else ""


def _verdict(x) -> str:
    return {None: "还没判断", 0: "你否定了", 1: "你认可了"}[x]


# ---- pages. Each yields (name, pieces of text); the pieces are written as they come, a library may be larger than the memory.
def _docs(db):
    def body():
        yield "# 资料\n\n"
        for r in db.execute("SELECT *,coalesce(json_extract(meta,'$.tier'),'')='local' own FROM docs ORDER BY id"):
            title = re.sub(r"([\[\]\\])", r"\\\1", " ".join((r["title"] or "").split()))
            yield f"- {f'[{title}](../files/{r['file']})' if r['file'] else title} · {KIND.get(r['kind'], r['kind'])} · {r['chunks']} 段 · {_when(r['added'], '%Y-%m-%d')}{_own(r['own'])}\n"
    yield "资料", body()


def _chunks(db):
    rows = db.execute("SELECT c.id,c.kind,c.ts,c.people,c.text,d.title,coalesce(json_extract(d.meta,'$.tier'),'')='local' own "
                      "FROM chunks c JOIN docs d ON d.id=c.doc_id ORDER BY c.ts IS NULL,c.ts,c.id")
    for month, rs in itertools.groupby(rows, lambda r: _when(r["ts"], "%Y-%m")):
        def body(rs=rs, month=month):
            yield f"# {month}\n\n"
            for r in rs:
                who = "、".join(p for p in (r["people"] or "").split("\t") if p)
                yield f"**{_when(r['ts'])}** · {KIND.get(r['kind'], r['kind'])} · {r['title']}{' · ' + who if who else ''}{_own(r['own'])} · 编号 {r['id']}\n\n" + _q(r["text"])
        yield f"记忆/{month}", body()


def _messages(db):
    rows = db.execute("SELECT m.*,d.title FROM messages m JOIN docs d ON d.id=m.doc_id ORDER BY m.doc_id,m.id")
    for doc, rs in itertools.groupby(rows, lambda r: r["doc_id"]):
        def body(rs=rs):
            conv = None
            for r in rs:
                if conv is None:
                    yield f"# {r['title']}\n\n"
                if r["conv"] != conv:
                    conv = r["conv"]
                    yield f"\n## {conv}\n\n"
                yield f"- {_when(r['ts'])} **{r['sender']}**：{' '.join((r['text'] or '').split())}\n"
        yield f"聊天/{doc}", body()


def _dialog(db):
    def body():
        yield "# 对话\n\n"
        for r in db.execute("SELECT * FROM dialog ORDER BY id"):
            yield f"**{_when(r['ts'])} · {'我' if r['role'] == 'user' else VOICE.get(r['mode'], r['mode'])}**{_own(r['private'])}\n\n" + _q(r["text"])
    yield "对话", body()


def _fogs(db):
    def body():
        yield "# 雾：和 2030 的谈话\n\n"
        for f in db.execute("SELECT * FROM fogs ORDER BY id").fetchall():
            yield f"## {f['title']}\n\n{_when(f['opened'])}{_own(f['private'])}\n\n"
            for r in db.execute("SELECT * FROM fog_turns WHERE fog=? ORDER BY id", (f["id"],)):
                yield f"**{_when(r['ts'])} · {'我' if r['role'] == 'user' else '2030'}**\n\n" + _q(r["text"])
            for r in db.execute("SELECT * FROM fog_guesses WHERE fog=? ORDER BY id", (f["id"],)):
                yield f"- AI 的推断（{_verdict(r['agreed'])}）：{r['text']}\n"
            for r in db.execute("SELECT * FROM fog_lights WHERE fog=? ORDER BY id", (f["id"],)):
                yield f"- 我的领悟（{_when(r['ts'])}）：{r['text']}{'；要做的事：' + r['deed'] if r['deed'] else ''}\n"
            yield "\n"
    yield "雾", body()


def _found(db):
    def body():
        yield "# 发现\n\n## AI 的推断\n\n"
        for r in db.execute("SELECT * FROM insights ORDER BY id"):
            yield f"- {_when(r['ts'], '%Y-%m-%d')} · {_verdict(r['agreed'])}{_own(r['private'])}：{r['text']}\n"
        yield "\n## 封存的预测\n\n"
        for r in db.execute("SELECT * FROM seals ORDER BY id"):
            yield f"- {_when(r['ts'], '%Y-%m-%d')}{_own(r['private'])}：{r['choice']}\n"
            if r["opened"]:
                s = json.loads(r["sealed"])
                yield f"  - 预测：{s.get('pick')}（{s.get('why')}）\n  - 实际：{r['actual']}（{ {None: '没有评判', 0: '没猜中', 1: '猜中'}[r['hit']] }）\n"
            else:
                yield f"  - 还没揭晓，指纹 {r['hash']}\n"
    yield "发现", body()


def _bonds(db):
    def body():
        yield "# 光脉：记忆之间的联系\n\n"
        for r in db.execute("SELECT b.*,x.text a_text,y.text b_text FROM bonds b JOIN chunks x ON x.id=b.a JOIN chunks y ON y.id=b.b ORDER BY b.id"):
            yield f"## {r['kind']}\n\n{r['why']}{_own(r['private'])}\n\n" + _q(r["a_text"]) + _q(r["b_text"])
    yield "光脉", body()


def _kv(db):
    def body():
        yield "# 整理结果\n\n"
        for k, x in db.execute("SELECT k,v FROM kv ORDER BY k"):
            yield f"## {'AI 整理的画像' if k == 'portrait' else k}\n\n```json\n{json.dumps(json.loads(x), ensure_ascii=False, indent=2)}\n```\n\n"
    yield "整理结果", body()


# Every table, and the page that shows it. A new one belongs here and its CREATE into SCHEMA above.
TABLES = {"docs": _docs, "chunks": _chunks, "messages": _messages, "dialog": _dialog, "kv": _kv, "bonds": _bonds,
          "insights": _found, "seals": _found, "fogs": _fogs, "fog_turns": _fogs, "fog_guesses": _fogs, "fog_lights": _fogs}


def tables(db) -> list[str]:
    return [r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name") if r[0] not in FTS]


def _plain(x):
    return {"$base64": base64.b64encode(x).decode()} if isinstance(x, bytes) else x


def export(v, dest: Path):
    with pack.room() as d, zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        d = Path(d)
        pack.snapshot(v, d)
        db = sqlite3.connect(d / "memory.db")
        db.row_factory = sqlite3.Row
        try:
            db.executescript(fog.SCHEMA)             # made on first use: somebody who never walked into the fog has none
            rows, known = {}, tables(db)
            z.writestr("README.md", README.format(name=v.persona["name"], when=_when(time.time())))
            z.write(d / "persona.json", "persona.json")
            for t in known:
                rows[t] = 0
                with z.open(f"data/{t}.jsonl", "w", force_zip64=True) as o:
                    for r in db.execute(f'SELECT * FROM "{t}"'):
                        o.write(json.dumps({k: _plain(r[k]) for k in r.keys()}, ensure_ascii=False).encode() + b"\n")
                        rows[t] += 1
            for page in dict.fromkeys(TABLES[t] for t in known if t in TABLES):
                for name, body in page(db):
                    with z.open(f"阅读/{name}.md", "w", force_zip64=True) as o:
                        for s in body:
                            o.write(s.encode())
            files = {n: s for n, s in pack.sums(d).items() if n.split("/")[0] in pack.KEPT}
            for n in files:
                z.write(d / n, n, compress_type=zipfile.ZIP_STORED)
            z.writestr("manifest.json", json.dumps({
                "format": FORMAT, "version": VERSION, "made": time.time(), "tables": rows, "files": files,
                "sequences": dict(db.execute("SELECT name,seq FROM sqlite_sequence").fetchall())}, ensure_ascii=False, indent=2))
        finally:
            db.close()


def _value(x):
    return base64.b64decode(x["$base64"], validate=True) if isinstance(x, dict) else x


def _fill(z, db, t: str, want: int):
    have, n = {r[1] for r in db.execute(f'PRAGMA table_info("{t}")')}, 0
    with z.open(f"data/{t}.jsonl") as f:
        for line in f:
            r = json.loads(line)
            if not r.keys() <= have:                 # names go into the statement, so only those that are really there
                raise ValueError("这个导出文件来自更新的版本，请先更新 JARVIS")
            r = {k: _value(x) for k, x in r.items()}
            if t == "chunks":
                if len(r.get("vec") or b"") != embed.DIM * 2:
                    raise ValueError("导出文件已损坏：记忆的向量不完整")
                db.execute("INSERT INTO fts(rowid,body) VALUES(?,?)", (r["id"], " ".join(store.tokens(r["text"]))))
            db.execute(f'INSERT INTO "{t}"({",".join(chr(34) + k + chr(34) for k in r)}) VALUES({",".join("?" * len(r))})', list(r.values()))
            n += 1
    if n != want:
        raise ValueError(f"导出文件不完整：{t} 应有 {want} 条，实际 {n} 条")


def restore(src: Path) -> dict:
    try:
        with zipfile.ZipFile(src) as z, pack.room() as d:
            return _restore(z, Path(d) / "out")
    except (zipfile.BadZipFile, KeyError, TypeError, AttributeError, UnicodeDecodeError, sqlite3.Error, json.JSONDecodeError) as e:
        raise ValueError(f"这不是完整的 JARVIS 导出文件（{e}）"[:200]) from e


def _restore(z, out: Path) -> dict:
    m = json.loads(z.read("manifest.json"))
    if m["format"] != FORMAT:
        raise ValueError("这不是 JARVIS 导出文件")
    if m["version"] > VERSION or not set(m["tables"]) <= set(TABLES):
        raise ValueError("这个导出文件来自更新的版本，请先更新 JARVIS")
    out.mkdir()
    if sum(i.file_size for i in z.infolist()) > shutil.disk_usage(out).free * 0.9:
        raise ValueError("磁盘空间不够，放不下这份导出")
    for sub in pack.KEPT:
        (out / sub).mkdir()
    for name, sha in m["files"].items():
        sub, _, leaf = name.partition("/")
        if sub not in pack.KEPT or not leaf or leaf.startswith(".") or re.search(r"[/\\\0]", leaf):
            raise ValueError("导出文件里有不合法的文件名")
        h = hashlib.sha256()
        with z.open(name) as f, (out / sub / leaf).open("xb") as o:
            while b := f.read(1 << 20):
                h.update(b)
                o.write(b)
        if h.hexdigest() != sha:
            raise ValueError(f"导出文件已损坏：{name}")
    p = json.loads(z.read("persona.json"))
    if not isinstance(p["name"], str):
        raise ValueError("导出文件里的人物资料不对")
    (out / "persona.json").write_text(json.dumps(p, ensure_ascii=False, indent=2))
    db = sqlite3.connect(out / "memory.db")
    try:
        db.executescript(SCHEMA)
        for t, n in m["tables"].items():
            _fill(z, db, t, n)
        if db.execute("PRAGMA foreign_key_check").fetchone():
            raise ValueError("导出文件已损坏：有记录对不上")
        db.execute("DELETE FROM sqlite_sequence")    # numbers of deleted memories are never given out again, not even here
        db.executemany("INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)", list(m["sequences"].items()))
        db.commit()
    finally:
        db.close()
    return pack.adopt(out)
