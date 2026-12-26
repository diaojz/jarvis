"""开放格式导出：每张表、每个文件都要能完整回来；新加的表忘了登记，这里会失败。"""
import json, re, sqlite3, time, zipfile
from pathlib import Path
import pytest
from server import archive, config, fog, ingest, pack, store


def dump(v):
    db = sqlite3.connect(v.dir / "memory.db")
    ts = [r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'") if r[0] not in archive.FTS]
    return {t: sorted(map(repr, db.execute(f'SELECT * FROM "{t}"'))) for t in ts}


@pytest.fixture
def full(vault, tmp_path):
    """每张表都有内容的人物。"""
    v = fog._v(vault.id)
    j = lambda: {"state": "running", "step": "", "progress": 0, "warnings": [], "kept": 0}
    for name, b in (("日记.md", "周末去看了灯塔".encode()), ("模型.xyz", b"\x00\xff raw"), ("家事.txt", "只在家里说的话".encode())):
        f = tmp_path / name
        f.write_bytes(b)
        ingest.import_file(v, j(), f, name, private=name == "家事.txt")
    v.add_messages(1, [("老朋友", "小满", 1.7e9, "周末见"), ("老朋友", "我", None, "好")])
    gone = ingest.add_note(v.id, "后来删掉的一段")["doc"]
    v.delete_doc(gone)
    (v.dir / "thumbs" / "a.jpg").write_bytes(b"jpg")
    now = time.time()
    with v.tx() as db:
        db.execute("INSERT INTO dialog(role,mode,text,sources,ts,private) VALUES('assistant','twin','你好','[]',?,1)", (now,))
        db.execute("INSERT INTO bonds(a,b,kind,why,src,ts) VALUES(1,2,'联系','都在周末','t',?)", (now,))
        db.execute("INSERT INTO insights(kind,text,sources,ts,agreed) VALUES('view','你喜欢海','[]',?,1)", (now,))
        s = json.dumps({"pick": "谜底是留下", "why": "依据"}, ensure_ascii=False)
        db.execute("INSERT INTO seals(choice,sealed,salt,hash,ts) VALUES('走还是留',?,'s','h',?)", (s, now))
        db.execute("INSERT INTO seals(choice,sealed,salt,hash,ts,actual,opened,hit) VALUES('去不去',?,'s','h',?,'去了',?,1)", (s.replace("留下", "出发"), now, now))
        db.execute("INSERT INTO fogs(title,opened,seen) VALUES('换城市',?,?)", (now, now))
        db.execute("INSERT INTO fog_turns(fog,role,text,ts) VALUES(1,'user','我在犹豫',?)", (now,))
        db.execute("INSERT INTO fog_guesses(fog,turn,text,sources,ts) VALUES(1,1,'你怕后悔','[]',?)", (now,))
        db.execute("INSERT INTO fog_lights(fog,text,deed,sources,ts) VALUES(1,'先试一个月','订票','[]',?)", (now,))
    v.set_kv("portrait", {"summary": "爱看海的人"})
    return v


def test_every_table_is_registered():
    made = {t for f in (config.ROOT / "server").glob("*.py") for t in re.findall(r"CREATE TABLE IF NOT EXISTS (\w+)", f.read_text())}
    assert made == set(archive.TABLES), "新加的表要登记到 archive.TABLES，它的建表语句要进 archive.SCHEMA"
    db = sqlite3.connect(":memory:")
    db.executescript(archive.SCHEMA)
    assert set(archive.tables(db)) == set(archive.TABLES)


def test_everything_comes_back(full, tmp_path, monkeypatch):
    before, files = dump(full), {k: s for k, s in pack.sums(full.dir).items() if k.split("/")[0] in pack.KEPT}
    assert all(before[t] for t in archive.TABLES)
    archive.export(full, tmp_path / "a.zip")
    monkeypatch.setattr(config, "DATA", tmp_path / "new")
    monkeypatch.setattr(config, "VAULTS", tmp_path / "new" / "vaults")
    v = store.vault(archive.restore(tmp_path / "a.zip")["id"])
    assert dump(v) == before
    assert {k: s for k, s in pack.sums(v.dir).items() if k.split("/")[0] in pack.KEPT} == files and len(files) == 4
    assert v.search("灯塔")[0][0]["text"] == "周末去看了灯塔" and v.files("模型")[0]["title"] == "模型.xyz"
    assert len(v.private_docs()) == 1


def test_pages_for_people(full, tmp_path):
    archive.export(full, tmp_path / "a.zip")
    with zipfile.ZipFile(tmp_path / "a.zip") as z:
        pages = {n: z.read(n).decode() for n in z.namelist() if n.endswith(".md")}
        kept = [n for n in z.namelist() if n.endswith(".xyz")]
        assert z.read(kept[0]) == b"\x00\xff raw"
    text = "".join(pages.values())
    for s in ("周末去看了灯塔", "周末见", "你好", "都在周末", "你喜欢海", "我在犹豫", "先试一个月", "爱看海的人", "谜底是出发", f"(../{kept[0]})", "没有加密"):
        assert s in text
    assert "谜底是留下" not in text                                    # 没揭晓的预测不剧透
    assert "家事.txt" in pages["阅读/资料.md"] and "只留本机" in pages["阅读/资料.md"]


def rewrite(src, dest, change):
    with zipfile.ZipFile(src) as a, zipfile.ZipFile(dest, "w") as b:
        for n in a.namelist():
            if (x := change(n, a.read(n))) is not None:
                b.writestr(*(x if isinstance(x, tuple) else (n, x)))


@pytest.mark.parametrize("spoil", ["file", "row", "missing", "newer", "column", "escape", "notzip", "other"])
def test_rejects_a_bad_one_and_leaves_nothing(full, tmp_path, spoil):
    archive.export(full, tmp_path / "a.zip")
    man = lambda b, **kw: json.dumps(json.loads(b) | kw).encode()
    def change(n, b):
        if spoil == "file" and n.startswith("files/"): return b + b"x"
        if spoil == "row" and n == "data/dialog.jsonl": return b""
        if spoil == "missing" and n == "data/chunks.jsonl": return None
        if spoil == "newer" and n == "manifest.json": return man(b, version=99)
        if spoil == "column" and n == "data/kv.jsonl": return b'{"k) VALUES(1);--": 1}\n'
        if spoil == "escape" and n == "manifest.json": return man(b, files={"files/../../../evil": "0"})
        if spoil == "other" and n == "manifest.json": return None
        return b
    bad = tmp_path / "bad.zip"
    rewrite(tmp_path / "a.zip", bad, change)
    if spoil == "notzip":
        bad.write_bytes((tmp_path / "a.zip").read_bytes()[:-50])
    with pytest.raises(ValueError):
        archive.restore(bad)
    assert len(store.personas()) == 1 and not list(config.DATA.glob("snap-*"))


def test_over_http(client, full):
    k = client.post(f"/api/p/{full.id}/archive").json()["key"]
    r = client.get(f"/api/archive/{k}")
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    assert client.get(f"/api/archive/{k}").status_code == 404 and not list(config.DATA.glob("archive-*"))
    p = client.post("/api/personas/restore", files={"file": ("a.zip", r.content)}).json()
    assert client.get(f"/api/p/{p['id']}/stats").json()["chunks"] == 2
