import io, json, zipfile
import pytest
from server import brain, config, store


@pytest.fixture
def pid(client):
    return client.post("/api/personas", json={"name": "小测"}).json()["id"]


@pytest.mark.parametrize("headers", [
    {"host": "evil.example"}, {"origin": "https://evil.example"}, {"origin": "null"},
    {"host": "127.0.0.1.evil.example"}, {"sec-fetch-site": "cross-site"}])
def test_guard_blocks_foreign(client, headers):
    assert client.get("/api/system", headers=headers).status_code == 403


def test_guard_allows_local(client):
    r = client.get("/api/system", headers={"host": "localhost:8787", "origin": "http://127.0.0.1:8787"})
    assert r.status_code == 200 and r.headers["x-frame-options"] == "DENY"


def test_secrets_never_returned(client):
    r = client.patch("/api/settings", json={"api_key": "sk-test-secret"})
    assert r.json()["api_key"] is True
    assert "sk-test-secret" not in r.text + client.get("/api/system").text
    assert config.load()["api_key"] == "sk-test-secret"
    assert (config.DATA / "settings.json").stat().st_mode & 0o777 == 0o600


def test_new_host_drops_old_key(client):
    client.patch("/api/settings", json={"api_key": "sk-test-secret"})
    client.patch("/api/settings", json={"base_url": "https://other.example/v1"})
    assert config.load()["api_key"] == ""


def test_remote_http_refused(client):
    assert client.patch("/api/settings", json={"base_url": "http://other.example/v1"}).status_code == 400
    assert client.patch("/api/settings", json={"base_url": "http://127.0.0.1:1234/v1"}).status_code == 200


def test_llm_falls_back_without_key():
    assert config.llm()["provider"] == "ollama" and config.llm()["fallback"]
    config.save({"api_key": "sk-test-secret"})
    assert config.llm()["provider"] == "openai"


def test_persona_lifecycle(client, pid):
    assert client.patch(f"/api/p/{pid}", json={"aliases": ["阿测"]}).json()["aliases"] == ["阿测"]
    assert client.delete(f"/api/p/{pid}", params={"confirm": "写错了"}).status_code == 400
    assert client.delete(f"/api/p/{pid}", params={"confirm": "小测"}).status_code == 200
    assert client.get(f"/api/p/{pid}/stats").status_code == 404


def test_upload_search_delete(client, pid, wait):
    up = lambda: client.post(f"/api/p/{pid}/files", files={"files": ("note.md", "周末去看了灯塔".encode())})
    assert up().status_code == 200 and wait(pid)[0]["state"] == "done"
    assert client.get(f"/api/p/{pid}/search", params={"q": "灯塔"}).json()["hits"][0]["text"] == "周末去看了灯塔"
    up()
    assert sorted(j["state"] for j in wait(pid)) == ["done", "skipped"]
    doc = client.get(f"/api/p/{pid}/docs").json()[0]["id"]
    assert client.delete(f"/api/p/{pid}/docs/{doc}").status_code == 200
    assert client.get(f"/api/p/{pid}/stats").json()["chunks"] == 0


def test_zip_import(client, pid, wait):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("docs/ok.txt", "压缩包里的正文")
        z.writestr("../../escape.txt", "越界条目")
        z.writestr(".hidden/a.txt", "隐藏目录")
        z.writestr("skip.exe", "x")
    client.post(f"/api/p/{pid}/files", files={"files": ("a.zip", b.getvalue())})
    j = wait(pid)[0]
    assert j["state"] == "done" and j["chunks"] == 1               # 越界和隐藏的条目都被忽略
    assert [(d["title"], d["kind"]) for d in client.get(f"/api/p/{pid}/docs").json()] == [("skip.exe", "file"), ("ok.txt", "note")]


def test_cannot_import_own_data(client, pid):
    assert client.post(f"/api/p/{pid}/path", json={"path": str(config.DATA)}).status_code == 400
    assert client.post(f"/api/p/{pid}/path", json={"path": "/no/such/path"}).status_code == 404


def events(r):
    return [(b.split("\n")[0][7:], json.loads(b.split("\n")[1][6:])) for b in r.text.strip().split("\n\n")]


def test_chat_stream_and_remember(client, pid, monkeypatch):
    seen = []
    monkeypatch.setattr(brain, "stream", lambda messages, **kw: seen.append(messages) or iter(["好的", "，记下了 [1]"]))
    ev = events(client.post(f"/api/p/{pid}/chat", json={"text": "记住：钥匙在蓝色抽屉"}))
    assert [e[0] for e in ev] == ["memory", "recall", "token", "token", "done"]
    assert "钥匙在蓝色抽屉" in seen[0][0]["content"]
    assert [d["role"] for d in client.get(f"/api/p/{pid}/dialog").json()] == ["user", "assistant"]
    assert client.get(f"/api/p/{pid}/dialog", params={"mode": "twin"}).json() == []


def test_chat_reports_model_down(client, pid):
    ev = events(client.post(f"/api/p/{pid}/chat", json={"text": "你好"}))
    assert ev[-1][0] == "error" and "Ollama" in ev[-1][1]["message"]
    assert client.get(f"/api/p/{pid}/dialog").json() == []


def send(client, pid, name, body, **data):
    return client.post(f"/api/p/{pid}/files", files={"files": (name, body)}, data=data)


@pytest.mark.parametrize("name", ["模型.xyz", "没有后缀", "坏的.docx", "空.txt", "坏的.zip"])
def test_any_file_is_kept_as_it_is(client, pid, wait, name):
    body = b"" if name == "空.txt" else b"\x00\x01 not what it says"
    send(client, pid, name, body)
    wait(pid)
    d = client.get(f"/api/p/{pid}/docs").json()[0]
    assert (d["title"], d["kind"], d["chunks"], d["file"]) == (name, "file", 0, 1)
    r = client.get(f"/api/p/{pid}/docs/{d['id']}/file")
    assert r.content == body and r.headers["content-disposition"].startswith("attachment") and r.headers["content-type"] == "application/octet-stream"
    assert client.get(f"/api/p/{pid}/search", params={"q": name.split(".")[0]}).json()["files"][0]["id"] == d["id"]


def test_a_stored_page_never_opens_here(client, pid, wait):
    send(client, pid, "a.html", b"<script>alert(1)</script><p>hello there</p>")
    wait(pid)
    d = client.get(f"/api/p/{pid}/docs").json()[0]["id"]
    assert client.get(f"/api/p/{pid}/media/{d}").status_code == 404


def test_reading_that_failed_is_tried_again(client, pid, wait, monkeypatch):
    from server import parsers
    with monkeypatch.context() as m:
        m.setattr(parsers, "parse", lambda p: 1 / 0)
        send(client, pid, "a.txt", "海边的灯塔".encode(), private="true")
        j = wait(pid)[0]
    assert j["state"] == "failed" and "原件已保存" in j["error"]
    send(client, pid, "a.txt", "海边的灯塔".encode())
    wait(pid)
    ds = client.get(f"/api/p/{pid}/docs").json()
    assert len(ds) == 1 and ds[0]["chunks"] == 1 and ds[0]["private"] == 1       # 只留本机的标记不会因此丢掉


def test_original_is_added_to_what_came_before(client, pid, wait):
    send(client, pid, "a.txt", "海边的灯塔".encode()); wait(pid)
    v = store.vault(pid)
    (v.dir / "files" / v.db.execute("SELECT file FROM docs").fetchone()[0]).unlink()
    with v.tx() as db:
        db.execute("UPDATE docs SET file=NULL")
    send(client, pid, "a.txt", "海边的灯塔".encode()); wait(pid)
    d = client.get(f"/api/p/{pid}/docs").json()
    assert len(d) == 1 and d[0]["chunks"] == 1
    assert client.get(f"/api/p/{pid}/docs/{d[0]['id']}/file").content.decode() == "海边的灯塔"


def test_locked_zip_is_kept_whole(client, pid, wait):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("ok.txt", "压缩包里的正文")
        z.writestr("secret.txt", "锁住的")
    raw = bytearray(b.getvalue())
    i = raw.rindex(b"PK\x01\x02"); raw[i + 8] |= 1                                # 第二个条目标成有密码
    raw[raw.index(b"PK\x03\x04", 10) + 6] |= 1
    send(client, pid, "a.zip", bytes(raw))
    assert wait(pid)[0]["state"] == "done"
    assert {d["title"]: d["chunks"] for d in client.get(f"/api/p/{pid}/docs").json()} == {"ok.txt": 1, "a.zip": 0}


def test_documents_are_found_by_name(client, pid):
    client.post(f"/api/p/{pid}/note", json={"text": "种了一棵树", "title": "春天的计划"})
    client.post(f"/api/p/{pid}/note", json={"text": "下了一场雨", "title": "秋天的记录"})
    assert [d["title"] for d in client.get(f"/api/p/{pid}/docs", params={"q": "春天"}).json()] == ["春天的计划"]
    assert client.get(f"/api/p/{pid}/docs", params={"q": "100%_"}).json() == []


def test_the_same_again_but_private_becomes_private(client, vault, tmp_path):
    from server import grow, ingest
    j = lambda: {"state": "running", "step": "", "progress": 0, "warnings": [], "kept": 0}
    ingest.add_note(vault.id, "手记一段")
    for name, b in (("日记.txt", "去看了灯塔".encode()), ("模型.xyz", b"\x00raw")):
        (tmp_path / name).write_bytes(b)
        ingest.import_file(vault, j(), tmp_path / name, name)
    a, b = [r[0] for r in vault.db.execute("SELECT id FROM chunks ORDER BY id")]
    grow.bond(vault, a, b, kind="said", why="灯塔", src="t", ts=1.0)
    vault.set_kv("portrait", {"summary": "爱看海"})
    for name in ("日记.txt", "模型.xyz"):
        ingest.import_file(vault, k := j(), tmp_path / name, name, private=True)
        assert k["state"] == "done" and "只留本机" in k["step"] and "画像" in k["warnings"][0]
        ingest.import_file(vault, k := j(), tmp_path / name, name)              # 不勾也不会改回去
        assert k["state"] == "skipped"
    assert len(vault.private_docs()) == 2 and vault.db.execute("SELECT private FROM bonds").fetchone()[0] == 1
    ingest.add_note(vault.id, "手记一段", meta={"tier": "local"})
    assert len(vault.private_docs()) == 3
