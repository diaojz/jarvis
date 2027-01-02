"""From an empty data directory to an answer with its source, through the real server and the real search model:

    .venv/bin/python scripts/smoke.py --rounds 20

Every step has to hold in every round. The language model is a stand-in on this machine that writes down all it is sent: so the run
costs nothing, needs no network, and shows exactly what would have left for the cloud. Your own data/ is never opened."""
import argparse, json, os, shutil, signal, socket, sqlite3, subprocess, sys, tempfile, threading, time, urllib.error, urllib.request, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SECRET, CHILD = "保险柜密码写在蓝色笔记本第七页", "林小满"
PHONE = "13800001111"
os.environ["NO_PROXY"] = os.environ["no_proxy"] = "*"
web = urllib.request.build_opener(urllib.request.ProxyHandler({})).open


class Model(BaseHTTPRequestHandler):
    """An OpenAI-compatible service and an Ollama in one. `sent` keeps what each of them was given."""
    sent = {"cloud": [], "local": []}

    def log_message(self, *_): pass

    def do_GET(self):
        self.reply(json.dumps({"models": [{"name": "stand-in"}]}).encode(), "application/json")

    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"])).decode()
        local = self.path.startswith("/api/")
        self.sent["local" if local else "cloud"].append(json.dumps(json.loads(body), ensure_ascii=False))
        text = ["缝了四针", "[1", "]，还去过月球[", "99]。"]           # the last reference is made up on purpose
        if local:
            self.reply("".join(json.dumps({"message": {"content": t}}) + "\n" for t in text).encode(), "application/x-ndjson")
        else:
            self.reply(("".join("data: " + json.dumps({"choices": [{"delta": {"content": t}}]}) + "\n\n" for t in text) + "data: [DONE]\n\n").encode(), "text/event-stream")

    def reply(self, b, kind):
        self.send_response(200); self.send_header("Content-Type", kind); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)


def free():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Jarvis:
    def __init__(self, data):
        self.data, self.port = data, free()
        self.log = open(data / "server.log", "ab")
        self.p = subprocess.Popen([sys.executable, "-m", "server.app"], cwd=ROOT, stdout=self.log, stderr=self.log,
                                  env=os.environ | {"JARVIS_DATA": str(data), "JARVIS_PORT": str(self.port)})
        for _ in range(300):
            try:
                self.call("/api/system"); return
            except OSError:
                time.sleep(0.1)
        raise AssertionError("30 秒没有启动")

    def raw(self, path, body=None, method=None, kind="application/json"):
        r = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", body, {"Content-Type": kind} if body is not None else {}, method=method)
        try:
            return web(r, timeout=120).read()
        except urllib.error.HTTPError as e:
            raise AssertionError(f"{path} 返回 {e.code}：{e.read().decode(errors='replace')[:300]}") from e

    def call(self, path, body=None, method=None):
        return json.loads(self.raw(path, json.dumps(body).encode() if body is not None else None, method))

    def form(self, path, files, **fields):
        b = uuid.uuid4().hex
        out = b"".join(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items())
        for key, name, data in files:
            out += f'--{b}\r\nContent-Disposition: form-data; name="{key}"; filename="{name}"\r\n\r\n'.encode() + data + b"\r\n"
        return json.loads(self.raw(path, out + f"--{b}--\r\n".encode(), kind="multipart/form-data; boundary=" + b))

    def wait(self, pid):
        for _ in range(3600):                                     # generous: a busy machine is slow, only a hang is a failure
            js = self.call(f"/api/p/{pid}/jobs")
            if all(j["state"] not in ("queued", "running") for j in js):
                return js
            time.sleep(0.05)
        raise AssertionError("导入 3 分钟没有结束")

    def say(self, pid, text):
        """(events by name, the whole answer)"""
        got = {}
        for block in self.raw(f"/api/p/{pid}/chat", json.dumps({"text": text}).encode()).decode().split("\n\n"):
            if block.startswith("event: "):
                ev, data = block[7:].split("\ndata: ", 1)
                got.setdefault(ev, []).append(json.loads(data))
        return got, "".join(t if isinstance(t, str) else t.get("text", "") for t in got.get("token", []))

    def kill(self, how=signal.SIGKILL):
        self.p.send_signal(how); self.p.wait(); self.log.close()


def rows(data, pid):
    """Everything that makes up the memory, read past the server."""
    db = sqlite3.connect(data / "vaults" / pid / "memory.db")
    try:
        return [sorted(map(repr, db.execute(q))) for q in ("SELECT kind,ts,people,text FROM chunks", "SELECT conv,sender,ts,text FROM messages",
                                                          "SELECT sha,title,kind,source,chunks,coalesce(json_extract(meta,'$.tier'),'') FROM docs")]
    finally:
        db.close()


def check(ok, what):
    if not ok:
        raise AssertionError(what)


def round_(steps, model_port):
    data = Path(tempfile.mkdtemp(prefix="jarvis-smoke-"))
    j = None
    for log in Model.sent.values():
        log.clear()

    def step(name, fn):
        t = time.perf_counter()
        out = fn()
        steps.setdefault(name, []).append(time.perf_counter() - t)
        return out
    try:
        j = step("启动", lambda: Jarvis(data))
        pid = j.call("/api/personas", {"name": "阿北", "aliases": []})["id"]
        diary = "2022-05-02\n一个人去了大理。在洱海边骑车摔了一跤，左膝盖缝了四针。\n\n和周屿吃了顿火锅，花了 286 块。".encode()
        chat = "\n".join(json.dumps({"conversation": "家里", "sender": who, "is_self": me, "created_at": f"2026-03-{d:02d} 20:00:00", "text": t}, ensure_ascii=False)
                         for d, who, me, t in [(1, CHILD, False, f"我换号码了，新号码是 {PHONE}"), (2, None, True, "记下了，周末去看你"), (3, CHILD, False, "带上那把旧吉他")]).encode()

        def imports():
            j.form(f"/api/p/{pid}/files", [("files", "日记.txt", diary), ("files", "聊天.jsonl", chat)])
            j.form(f"/api/p/{pid}/files", [("files", "保险柜.txt", SECRET.encode())], private="true")
            check([x["state"] for x in j.wait(pid)].count("done") == 3, "三个文件没有都导入成功")
        step("导入", imports)

        def twice():
            before = rows(data, pid)
            j.form(f"/api/p/{pid}/files", [("files", "换个名字.txt", diary)])
            check(any(x["state"] == "skipped" for x in j.wait(pid)) and rows(data, pid) == before, "重复导入没有被跳过")
        step("去重", twice)

        def search():
            hits = j.call(f"/api/p/{pid}/search?q=" + urllib.request.quote("在洱海骑车摔伤"))["hits"]
            check(hits and "缝了四针" in hits[0]["text"], "没有搜到原话")
            return hits[0]
        hit = step("搜索", search)

        def nothing_to_answer_with():
            j.call("/api/settings", {"provider": "ollama", "local_url": f"http://127.0.0.1:{free()}"}, "PATCH")
            got, text = j.say(pid, "我在大理怎么了")
            check(got.get("error") and not text, "没有模型时应该说明原因")
            check(got["recall"][0]["hits"], "没有模型时也要给出搜到的原话")
        step("没接模型时的提示", nothing_to_answer_with)
        # 127.1 is this machine too, but JARVIS cannot know that: it treats it like any address on the internet. Written past the API,
        # which rightly refuses a cloud address without https.
        f = data / "settings.json"
        f.write_text(json.dumps(json.loads(f.read_text()) | {"provider": "openai", "base_url": f"http://127.1:{model_port}/v1", "api_key": "sk-smoke", "model": "stand-in",
                                                             "local_url": f"http://127.0.0.1:{model_port}", "local_model": "stand-in"}))

        def answer():
            got, text = j.say(pid, "我在大理骑车摔伤缝了几针？")
            check("缝了四针[1]" in text and "99" not in text, f"引用不对：{text}")
            first = got["recall"][0]["hits"][0]
            full = j.call(f"/api/p/{pid}/chunk/{first['id']}")
            check(full["text"] in diary.decode() or "缝了四针" in full["text"], "引用打不开原文")
            check(j.raw(f"/api/p/{pid}/docs/{full['doc']}/file") == diary, "下载的原件和导入的不一样")
        step("回答并点回原文", answer)

        def names():
            j.say(pid, f"{CHILD}的新号码是多少？")
            out = "".join(Model.sent["cloud"])
            check("旧吉他" in out and "人物" in out, "这一步没有真的发给云端，测不出隐名")
            check(CHILD not in out and PHONE not in out, "人名或手机号发到了云端")
        step("发云端前隐名", names)

        def private():
            n = len(Model.sent["local"])
            got, _ = j.say(pid, "保险柜密码写在哪？")
            check(got["recall"][0]["private"] and len(Model.sent["local"]) > n and SECRET in "".join(Model.sent["local"]), "没有交给本机模型")
            j.say(pid, "我在大理骑车摔伤缝了几针？")
            check("蓝色笔记本" not in "".join(Model.sent["cloud"]), "「只留本机」的内容发到了云端")
        step("只留本机", private)

        def backup():
            for name, path, password in (("x.jarvis", "export", "correct horse"), ("x.zip", "archive", "")):
                if password:
                    blob = j.raw(f"/api/p/{pid}/export", json.dumps({"password": password}).encode())
                    check(SECRET.encode() not in blob, "加密包里能看到原文")
                else:
                    blob = j.raw("/api/archive/" + j.call(f"/api/p/{pid}/archive", method="POST")["key"])
                new = j.form("/api/personas/restore", [("file", name, blob)], password=password)["id"]
                check(new != pid and rows(data, new) == rows(data, pid), f"{name} 恢复后和原来不一样")
                check(j.call(f"/api/p/{new}/search?q=" + urllib.request.quote("在洱海骑车摔伤"))["hits"][0]["text"] == hit["text"], "恢复后搜不到")
        step("备份与恢复", backup)

        def undo():
            doc = next(d["id"] for d in j.call(f"/api/p/{pid}/docs") if d["title"] == "日记.txt")
            j.call(f"/api/p/{pid}/docs/{doc}", method="DELETE")
            check("缝了四针" not in str(rows(data, pid)) and not any("缝了四针" in h["text"] for h in j.call(f"/api/p/{pid}/search?q=" + urllib.request.quote("缝了四针"))["hits"]), "删掉的内容还搜得到")
        step("撤回", undo)

        def crash():
            nonlocal j
            n = 1500
            big = "\n".join(json.dumps({"conversation": "群", "sender": f"人{i % 7}", "created_at": f"2026-01-{i % 28 + 1:02d} 10:00:00", "text": f"第 {i} 句，" + "说点什么。" * 12}, ensure_ascii=False) for i in range(n))
            j.form(f"/api/p/{pid}/files", [("files", "大文件.jsonl", big.encode())])
            for _ in range(400):                                  # until it is really half done
                if (c := len(rows(data, pid)[0])) > 200 or len(rows(data, pid)[1]) >= n:
                    break
                time.sleep(0.01)
            done = not any(x["state"] == "running" for x in j.call(f"/api/p/{pid}/jobs"))
            j.kill()
            j = Jarvis(data)
            j.wait(pid)
            r = rows(data, pid)
            check(sum("第 " in x for x in r[1]) == n, f"中断后消息数不对：{len(r[1])}")
            check(sum("大文件" in x for x in r[2]) == 1 and all(any(f"第 {i} 句" in t for t in r[0]) for i in range(0, n, 97)), "中断后没有补全")
            return done, c
        done, _ = step("强行中断后续上", crash)
        return not done
    finally:
        if j and j.p.poll() is None:
            j.kill(signal.SIGTERM)
        if sys.exc_info()[0]:
            print((data / "server.log").read_text()[-1500:])
        shutil.rmtree(data, ignore_errors=True)


def main():
    a = argparse.ArgumentParser(); a.add_argument("--rounds", type=int, default=20); a.add_argument("--json")
    o = a.parse_args()
    http = ThreadingHTTPServer(("127.0.0.1", 0), Model)
    threading.Thread(target=http.serve_forever, daemon=True).start()
    steps, cut, t0 = {}, 0, time.time()
    for i in range(1, o.rounds + 1):
        try:
            cut += round_(steps, http.server_port)
        except (AssertionError, OSError, KeyError, IndexError) as e:
            sys.exit(f"✗ 第 {i} 遍失败：{type(e).__name__}: {e}")
        print(f"✓ 第 {i}/{o.rounds} 遍", flush=True)
    print(f"\n{o.rounds} 遍全部通过，用时 {time.time() - t0:.0f} 秒；其中 {cut} 遍确实断在导入中途")
    for k, v in steps.items():
        print(f"  {k}：中位 {sorted(v)[len(v) // 2]:.2f} 秒，最慢 {max(v):.2f} 秒")
    if o.json:
        Path(o.json).write_text(json.dumps({"rounds": o.rounds, "cut": cut, "steps": steps}, ensure_ascii=False))


if __name__ == "__main__":
    main()
