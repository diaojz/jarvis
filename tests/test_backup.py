"""自动备份：真的解开核对过才算数，出任何错都不动旧备份，并且看得见。"""
import errno, json, os, time
from datetime import datetime, timedelta
from pathlib import Path
import pytest
from server import backup, config, ingest, pack, store

PW = "correct-horse"


@pytest.fixture
def folder(tmp_path_factory):
    return tmp_path_factory.mktemp("copies")


@pytest.fixture
def on(client, vault, folder):
    ingest.add_note(vault.id, "第一段")
    assert client.put("/api/backup", json={"dir": str(folder), "password": PW}).status_code == 200
    settle()
    return vault


def settle():
    end = time.time() + 10
    while backup._busy and time.time() < end:
        time.sleep(0.02)
    assert not backup._busy


def files(folder):
    return {p.name: p.read_bytes() for p in folder.iterdir()}


def again(v, text):
    ingest.add_note(v.id, text)
    time.sleep(1.05)                                                  # 文件名精确到秒
    backup.run([v.id])


def test_off_until_asked_for(client, vault):
    assert client.get("/api/backup").json()["on"] is False and backup.due() == []
    assert client.post("/api/backup/run").status_code == 409


def test_backs_up_and_opens_with_the_password(client, on, folder):
    s = client.get("/api/backup").json()
    assert s["error"] == "" and s["people"][0]["copies"] == 1 and s["people"][0]["at"]
    v = store.vault(pack.restore(next(folder.iterdir()), PW)["id"])
    assert v.search("第一段")[0][0]["text"] == "第一段"


def test_password_is_kept_nowhere(client, on):
    f = config.DATA / "backup.json"
    assert PW not in f.read_text() and f.stat().st_mode & 0o077 == 0
    key = json.loads(f.read_text())["key"]
    for path in ("/api/backup", "/api/system"):
        assert key not in client.get(path).text and PW not in client.get(path).text


def test_nothing_new_makes_no_second_copy_but_a_spoiled_one_is_replaced(on, folder):
    backup.run([on.id])
    assert len(files(folder)) == 1
    f = next(folder.iterdir())
    f.write_bytes(f.read_bytes()[:-1] + b"x")
    time.sleep(1.05)
    backup.run([on.id])
    assert len(files(folder)) == 2 and pack.restore(max(folder.iterdir()), PW)


@pytest.mark.parametrize("fault", ["full", "dies", "spoiled", "noroom", "unplugged", "broken"])
def test_a_fault_leaves_the_old_copies_and_is_seen(client, on, folder, monkeypatch, fault):
    old, write = files(folder), pack.write
    def full(d, dest, *a):
        dest.write_bytes(b"half")
        raise OSError(errno.ENOSPC, "No space left on device")
    def spoiled(d, dest, *a):
        write(d, dest, *a)
        b = dest.read_bytes()
        dest.write_bytes(b[:-1] + bytes([b[-1] ^ 1]))
    if fault == "full": monkeypatch.setattr(pack, "write", full)
    if fault == "spoiled": monkeypatch.setattr(pack, "write", spoiled)
    if fault == "noroom": monkeypatch.setattr(backup, "SPARE", 2**62)
    if fault == "unplugged": folder.rename(folder.with_name("away"))
    if fault == "broken": monkeypatch.setattr(pack, "snapshot", lambda v, d: (d / "memory.db").write_bytes(b"SQLite format 3\0" + b"x" * 5000))
    if fault == "dies":                                               # 断电：什么收尾都来不及做
        monkeypatch.setattr(pack, "write", full)
        monkeypatch.setattr(Path, "unlink", lambda *a, **k: None)
    again(on, "第二段")
    if fault == "unplugged":
        assert not folder.exists()
        folder.with_name("away").rename(folder)
    now = files(folder)
    assert {k: b for k, b in now.items() if k in old} == old
    assert [k for k in now if k.endswith(".jarvis")] == list(old)
    s = client.get("/api/backup").json()
    assert "自动备份失败" in s["error"] and s["people"][0]["copies"] == 1
    assert on.id not in backup.due()                                  # 一小时后才重试，不连着重来


def test_recovers_after_a_fault(client, on, folder, monkeypatch):
    with monkeypatch.context() as m:
        m.setattr(pack, "write", lambda *a: (_ for _ in ()).throw(OSError("x")))
        again(on, "第二段")
    (folder / f"测试人物-{on.id}-20200101-000000.part").write_bytes(b"half")
    again(on, "第三段")
    assert client.get("/api/backup").json()["error"] == ""
    assert not list(folder.glob("*.part")) and len(files(folder)) == 2


def test_what_is_kept(folder):
    pid, t = "abcdef123456", datetime(2026, 12, 26, 9)
    for i in range(400):
        (folder / f"a-{pid}-{t - timedelta(days=i):%Y%m%d-%H%M%S}.jarvis").touch()
    (folder / "照片.jpg").touch(); (folder / "b-ffffff123456-20200101-000000.jarvis").touch()
    fs = backup.copies(folder, pid)
    left = [f for f in fs if f not in backup.spare(fs)]
    assert len(fs) == 400 and left[:7] == fs[:7] and 12 <= len(left) <= 17
    assert min(backup._stamp(f) for f in left).startswith("202607")
    assert backup.spare(left) == []


def test_due_once_a_day(on, monkeypatch):
    monkeypatch.setattr(backup.evolve, "idle", lambda: True)
    assert backup.due() == []
    backup._note(on.id, at=time.time() - 90000, tried=time.time() - 90000)
    assert backup.due() == [on.id]


def test_refuses_bad_plans(client, vault, folder):
    put = lambda **k: client.put("/api/backup", json=k).status_code
    inside = config.DATA / "x"
    inside.mkdir()
    assert put(dir=str(folder), password="short") == put(dir=str(folder)) == put(dir=str(inside), password=PW) == put(dir=str(folder / "no"), password=PW) == 400
    assert not (config.DATA / "backup.json").exists()


def test_switching_off_keeps_the_copies(client, on, folder):
    assert client.delete("/api/backup").json()["on"] is False
    assert len(files(folder)) == 1 and not (config.DATA / "backup.json").exists()


def test_new_settings_during_a_backup_get_their_own_copy(client, on, tmp_path_factory, monkeypatch):
    import threading
    write, began, gate = pack.write, threading.Event(), threading.Event()
    def slow(*a):
        began.set(); gate.wait(10)
        write(*a)
    monkeypatch.setattr(pack, "write", slow)
    ingest.add_note(on.id, "第二段")
    client.post("/api/backup/run"); assert began.wait(10)
    new = tmp_path_factory.mktemp("new")
    assert client.put("/api/backup", json={"dir": str(new), "password": "another-horse"}).status_code == 200
    gate.set()
    end = time.time() + 10
    while not list(new.glob("*.jarvis")) and time.time() < end:
        time.sleep(0.02)
    settle()
    f, = new.iterdir()
    assert pack.restore(f, "another-horse")
    s = client.get("/api/backup").json()["people"][0]
    assert s["copies"] == 1 and s["at"] and backup.load()["people"][on.id]["file"] == f.name
