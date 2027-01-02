"""开源前的可靠性底线：中断不丢、引用不造、数字由代码数、没装的模型不偷偷下载。"""
import json, os, signal, subprocess, sys, textwrap, time
from pathlib import Path
import pytest
from server import brain, config, embed, ingest, media, store

ROOT = Path(__file__).resolve().parents[1]


def _run(v, path, name="长文.txt"):
    j = {"state": "running", "step": "", "kept": 0, "warnings": [], "error": ""}
    ingest.import_file(v, j, path, name)
    return j


# ---- 引用
def test_only_references_that_exist_get_through():
    said = ["你在大理摔过[", "3", "]，缝了四针 [9]。", "也见 [1, 12]、[W1][W3]。数组 a[0] 不存在。"]
    assert "".join(brain.cited(said, 3, 1)) == "你在大理摔过[3]，缝了四针 。也见 [1]、[W1]。数组 a 不存在。"


def test_every_way_of_cutting_the_stream_gives_the_same_text():
    full = "第一句 [2]。第二句[17]，第三句 [1，2]；[未完"
    want = "".join(brain.cited([full], 2))
    for i in range(len(full)):
        for k in range(i, len(full)):
            assert "".join(brain.cited([full[:i], full[i:k], full[k:]], 2)) == want
    assert "[17]" not in want and want.endswith("[未完")


def test_the_name_of_a_prompt_section_is_not_shown():
    full = "苏晚，235 条。[统计结果] 王磊，9 条 [统计]。[统计学]是书名"
    for i in range(len(full)):
        assert "".join(brain.cited([full[:i], full[i:]], 3)) == "苏晚，235 条。 王磊，9 条 。[统计学]是书名"


def test_an_invented_reference_is_not_stored(client, vault, monkeypatch):
    ingest.add_note(vault.id, "我在大理骑车摔了一跤")
    monkeypatch.setattr(brain, "stream", lambda *a, **k: iter(["摔过一跤[1]，", "还去过冰岛[8]。"]))
    r = client.post(f"/api/p/{vault.id}/chat", json={"text": "大理"}).text
    assert "[1]" in r and "[8]" not in r
    assert "[8]" not in vault.db.execute("SELECT text FROM dialog WHERE role='assistant'").fetchone()[0]


# ---- 统计
def _talk(v):
    d = v.add_doc(sha="c", title="t", kind="chat", source="t")
    p = v.add_doc(sha="p", title="t", kind="chat", source="t", meta={"tier": "local"})
    v.add_messages(d, [("a", "刘主管", 1.7e9, "月底交复盘")] * 9 + [("b", "王磊", 1.7e9, "我想报名")] * 5 + [("c", "孙婷", 1.7e9, "课程多少钱")] * 3)
    v.add_messages(p, [("d", "秘密客户", 1.7e9, "别告诉别人")] * 20)


def test_the_order_is_counted_and_only_the_role_is_asked(vault, monkeypatch):
    _talk(vault)
    asked = []
    monkeypatch.setattr(brain, "complete", lambda ms, **k: asked.append((ms, k)) or '{"yes":[3,2,99]}')
    got = brain.most(vault, "哪个客户跟我聊得最多？")
    assert "王磊 5 条、孙婷 3 条" in got and "刘主管" not in got
    assert asked[0][1]["v"] is vault and "秘密客户" not in str(asked) and "秘密客户" not in got
    monkeypatch.setattr(brain, "complete", lambda *a, **k: pytest.fail("不问身份就不该调用模型"))
    assert "刘主管 9 条、王磊 5 条" in brain.most(vault, "谁跟我聊天最多")
    assert "秘密客户 20 条" in brain.most(vault, "谁跟我聊天最多", private=True)
    assert "没有聊天消息" in brain.most(vault, "2019年谁跟我聊天最多")
    assert brain.most(vault, "我最喜欢谁的歌") == ""


def test_the_count_reaches_the_answer(client, vault, monkeypatch):
    _talk(vault)
    got = []
    monkeypatch.setattr(brain, "stream", lambda ms, **k: got.append(ms) or iter(["刘主管。"]))
    client.post(f"/api/p/{vault.id}/chat", json={"text": "谁跟我聊天最多"})
    assert "刘主管 9 条" in got[-1][0]["content"] and "<统计结果>" in got[-1][0]["content"]


# ---- 没装重排模型
def test_without_the_reranker_a_private_memory_near_the_top_keeps_it_here(vault, monkeypatch):
    config.save({"api_key": "sk-test"})
    monkeypatch.setattr(embed, "can_rank", lambda: False)
    monkeypatch.setattr(embed, "rerank", lambda *a: pytest.fail("触发了重排模型下载"))
    ingest.add_note(vault.id, "儿子喜欢贪吃蛇", "家里", meta={"tier": "local"})
    for i in range(20):
        ingest.add_note(vault.id, f"封面配色定了浅蓝，第 {i} 版", "工作")
    hits, private, _ = brain.recall(vault, "儿子喜欢贪吃蛇吗")
    assert private and any(h["private"] for h in hits)
    hits, private, _ = brain.recall(vault, "封面配色定了浅蓝吗")
    assert not private and hits and not any(h["private"] for h in hits)
    assert vault.search("封面配色", k=3, rerank=True)[0]


def test_speech_that_is_not_installed_says_how_to_get_it(monkeypatch):
    monkeypatch.setattr(media, "has_whisper", lambda repo: False)
    with pytest.raises(media.SpeechError, match="setup voice"):
        media._transcribe(None, "x/y", "")


# ---- 中断
def test_half_an_import_is_read_again_instead_of_skipped(vault, tmp_path):
    f = tmp_path / "a.txt"
    f.write_text("\n\n".join(f"第 {i} 段，讲的是第 {i} 件事。" * 12 for i in range(60)))
    _run(vault, f)
    whole = vault.db.execute("SELECT count(*) FROM chunks").fetchone()[0]
    doc = vault.db.execute("SELECT id FROM docs").fetchone()[0]
    for r in vault.db.execute("SELECT id FROM chunks ORDER BY id DESC LIMIT ?", (whole // 2,)).fetchall():
        with vault.tx() as db:
            db.execute("DELETE FROM fts WHERE rowid=?", (r[0],)); db.execute("DELETE FROM chunks WHERE id=?", (r[0],))
        vault.index.remove(r[0])
    ingest._reading(vault, doc, True)
    assert _run(vault, f)["state"] != "skipped"
    assert vault.db.execute("SELECT count(*) FROM chunks").fetchone()[0] == whole == len(vault.index)
    assert _run(vault, f)["state"] == "skipped"
    assert vault.db.execute("SELECT count(*) FROM docs").fetchone()[0] == 1


CRASH = """
    import os, sys, threading, time
    import numpy as np
    from pathlib import Path
    from server import embed, ingest, store
    embed.passages = lambda ts: (time.sleep(float(sys.argv[2])), np.random.default_rng(1).random((len(ts), embed.DIM), np.float32))[1]
    ps = store.personas()
    pid = ps[0]["id"] if ps else store.create("测试")["id"]
    if sys.argv[1] != "-":
        ingest.queue_path(pid, sys.argv[1])
    ingest.start()
    print("go", flush=True)
    while any(j["state"] in ("queued", "running") for j in ingest.jobs.values()):
        time.sleep(0.02)
    v = store.vault(pid)
    print(*(v.db.execute(q).fetchone()[0] for q in ("SELECT count(*) FROM chunks", "SELECT count(*) FROM messages", "SELECT count(*) FROM docs", "SELECT count(*) FROM docs WHERE json_extract(meta,'$.reading')=1")), flush=True)
"""


def _process(data, *args):
    return subprocess.Popen([sys.executable, "-c", textwrap.dedent(CRASH), *args], cwd=ROOT, stdout=subprocess.PIPE, text=True,
                            env=os.environ | {"JARVIS_DATA": str(data)})


@pytest.mark.parametrize("wait", [0.1, 0.5, 0.9])
def test_killed_in_the_middle_it_finishes_by_itself(tmp_path, wait):
    f = tmp_path / "chat.jsonl"
    f.write_text("\n".join(json.dumps({"conversation": "群", "sender": f"人{i % 7}", "created_at": f"2026-01-{i % 28 + 1:02d} 10:00:00", "text": f"第 {i} 句话，" + "说点什么。" * 20}, ensure_ascii=False) for i in range(6000)))
    want = _process(tmp_path / "whole", str(f), "0").communicate(timeout=60)[0].split()[1:]
    assert int(want[0]) > 512 and want[1] == "6000"                          # 至少三批，才打得断
    p = _process(tmp_path / "cut", str(f), "0.4")
    p.stdout.readline(); time.sleep(wait)
    p.send_signal(signal.SIGKILL); p.wait()
    again = _process(tmp_path / "cut", "-", "0").communicate(timeout=60)[0].split()[1:]
    if again[2] == "0":                                                      # 原件还没存完就断了：重新导入即可，不会被误判成已导入
        again = _process(tmp_path / "cut", str(f), "0").communicate(timeout=60)[0].split()[1:]
    assert again == want


def test_an_interrupted_download_goes_on(tmp_path, monkeypatch):
    """The first try dies half way; the second asks only for the rest, and a wrong file is never kept."""
    import hashlib, threading
    from http.server import BaseHTTPRequestHandler, HTTPServer
    import httpx
    from server import tts
    blob, asked = bytes(range(256)) * 400, []

    class H(BaseHTTPRequestHandler):
        def log_message(self, *_): pass

        def do_GET(self):
            r = self.headers.get("Range")
            asked.append(r)
            at = int(r[6:-1]) if r else 0
            self.send_response(206 if r else 200)
            self.send_header("Content-Length", str(len(blob) - at)); self.end_headers()
            self.wfile.write(blob[at:at + 50000] if len(asked) == 1 else blob[at:])      # cut off once

    web = HTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=web.serve_forever, daemon=True).start()
    tmp, url = tmp_path / "m.tmp", f"http://127.0.0.1:{web.server_port}/m"
    with httpx.Client(trust_env=False) as c:
        with pytest.raises(httpx.HTTPError):
            tts._fetch(c, url, tmp, len(blob))
        half = tmp.stat().st_size
        assert 0 < half < len(blob)
        tts._fetch(c, url, tmp, len(blob))
    web.shutdown()
    assert asked == [None, f"bytes={half}-"] and hashlib.sha256(tmp.read_bytes()).digest() == hashlib.sha256(blob).digest()


@pytest.mark.parametrize("text", ["浙A12345", "E12345678", "wxid_abc123", "QQ 12345678", "057188886666", "0571-88886666"])
def test_numbers_that_point_at_somebody_are_hidden(text):
    from server import alias
    a = alias.Alias()
    out = a.hide(f"记一下 {text}，别外传")
    assert text not in out and a.show(out) == f"记一下 {text}，别外传"


@pytest.mark.parametrize("text", ["E1234", "第 0571 号", "2026年1月", "京东订单", "花了 286 块", "3.2 万下载"])
def test_ordinary_text_stays(text):
    from server import alias
    assert alias.Alias().hide(text) == text
