"""./jarvis doctor: what is here, what is missing, and the command that fixes it. Standard library only and no import of this
project: it has to run before anything is installed, on whatever Python there is. It reads, and changes nothing."""
import json, os, platform, re, shutil, socket, subprocess, sys, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.environ.get("JARVIS_DATA") or os.path.join(ROOT, "data")
PORT = int(os.environ.get("JARVIS_PORT") or 8787)
MAC, ARM = sys.platform == "darwin", platform.machine() in ("arm64", "aarch64")
MARK = {"ok": "✓", "warn": "!", "fail": "✗", "off": "·"}
rows = []


def add(id, level, title, detail="", fix=""):
    """ok; fail: JARVIS does not run without it; warn: something will not work as set up; off: an extra that is not installed."""
    rows.append({"id": id, "level": level, "title": title, "detail": detail, "fix": fix})


def run(*a):
    try:
        return subprocess.run(a, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=20).stdout.decode("utf-8", "replace").strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def here(*p):
    return os.path.exists(os.path.join(ROOT, *p))


def get(url):
    """Only ever asked of this machine, so never through a proxy."""
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(url, timeout=3) as r:
            return json.loads(r.read().decode())
    except Exception:
        return None


def install(name):
    if MAC:
        return "brew install " + name
    return {"uv": "curl -LsSf https://astral.sh/uv/install.sh | sh", "node": "安装 Node.js 22.12 以上：https://nodejs.org/",
            "ffmpeg": "sudo apt install ffmpeg"}.get(name, name)


def system():
    if MAC:
        add("system", "ok", "系统", "macOS %s，%s" % (platform.mac_ver()[0], "Apple 芯片" if ARM else "Intel 芯片（没有实时语音识别和真人声）"))
    elif sys.platform.startswith("linux"):
        add("system", "ok", "系统", "Linux %s：文字导入、检索、问答可用；看图识字、本机语音只有 macOS 有" % platform.machine())
    else:
        add("system", "fail", "系统", platform.system() + " 没有测过，不支持", "改用 macOS 或 Linux")


def tools():
    for name, need in (("uv", True), ("node", True), ("ffmpeg", False)):
        path = shutil.which(name)
        if not path:
            add(name, "fail" if need else "off", name, "没有安装" + ("" if need else "，导入音视频和语音时才需要"), install(name))
            continue
        said = run(path, "-version" if name == "ffmpeg" else "--version")
        v = [int(x) for x in re.findall(r"\d+", said.split("\n")[0])[:2]] or [0, 0]
        if name == "node" and not (v[0] == 20 and v[1] >= 19 or v[0] == 22 and v[1] >= 12 or v[0] > 22):
            add(name, "fail", name, "版本 %s 太旧，需要 20.19 以上或 22.12 以上" % said, "brew upgrade node" if MAC else install(name))
        else:
            add(name, "ok", name, ".".join(map(str, v)))


def disk():
    free = shutil.disk_usage(ROOT).free / 1e9
    need = 0.5 if here("web", "dist") and here(".venv") else 1.5
    add("disk", "ok" if free >= need else "fail", "磁盘", "剩余 %.0f GB（基础版约 0.7 GB，本机语音另需约 6 GB）" % free, "" if free >= need else "至少清出 %g GB" % need)


def installed():
    py = os.path.join(ROOT, ".venv", "bin", "python")
    v = run(py, "-c", "import sys,fastapi,fastembed,usearch;print('%d.%d'%sys.version_info[:2])") if os.path.exists(py) else ""
    add("python", "ok" if v == "3.12" else "fail", "Python 依赖", v if v == "3.12" else "没有装好", "" if v == "3.12" else "./jarvis setup")
    ok = here("web", "dist", "index.html")
    add("web", "ok" if ok else "fail", "网页界面", "已构建" if ok else "没有构建", "" if ok else "./jarvis setup")


def found(*p):
    """A model directory of the Hugging Face cache that holds more than broken links."""
    top = os.path.join(ROOT, "models", *p)
    return any(f.endswith((".onnx", ".safetensors", ".npz")) and os.path.exists(os.path.join(d, f)) for d, _, fs in os.walk(top) for f in fs)


def models():
    ok = found("embed", "models--Qdrant--bge-small-zh-v1.5") or found("embed", "models--Xenova--bge-small-zh-v1.5")
    add("embed", "ok" if ok else "fail", "检索模型", "已下载" if ok else "没有下载", "" if ok else "./jarvis setup")
    ok = found("embed", "models--BAAI--bge-reranker-base")
    add("rerank", "ok" if ok else "off", "重排模型", "已下载" if ok else "没装也能用；装了之后，「只留本机」的判断更准，更少误转本机", "" if ok else "./jarvis setup rerank")
    ok = here("web", "public", "mp", "hand_landmarker.task")
    add("gesture", "ok" if ok else "off", "手势模型", "已下载" if ok else "没有下载，摄像头手势用不了", "" if ok else "./jarvis setup gesture")
    if MAC:
        ok = bool(found("hf", "hub") and (not ARM or found("tts") and found("asr")))
        add("voice", "ok" if ok else "off", "本机语音", "已安装" if ok else "没有安装，也可以在设置里用云端语音", "" if ok else "./jarvis setup voice")


def port():
    s = get("http://127.0.0.1:%d/api/system" % PORT)
    if s and "personas" in s:
        return add("port", "ok", "端口 %d" % PORT, "JARVIS 正在运行")
    with socket.socket() as k:
        k.settimeout(2)
        busy = k.connect_ex(("127.0.0.1", PORT)) == 0
    add("port", "fail" if busy else "ok", "端口 %d" % PORT, "被别的程序占用" if busy else "空闲", "JARVIS_PORT=8790 ./jarvis start" if busy else "")


def model():
    """Says whether an API key is saved, never what it is."""
    s = {}
    try:
        with open(os.path.join(DATA, "settings.json"), encoding="utf-8") as f:
            s = json.load(f)
    except OSError:
        pass
    except ValueError:
        return add("model", "fail", "设置文件", "settings.json 已损坏", "把 %s 改名后重新启动，再在设置里填一次" % os.path.join(DATA, "settings.json"))
    url, want = (s.get("local_url") or "http://127.0.0.1:11434").rstrip("/"), s.get("local_model") or "qwen2.5:7b"
    local = re.match(r"https?://(127\.0\.0\.1|localhost|\[::1\])(:|/|$)", url)
    tags = get(url + "/api/tags") if local else None
    have = [m.get("name", "") for m in (tags or {}).get("models", [])]
    ready = want in have or want + ":latest" in have
    cloud = s.get("provider", "openai") == "openai" and s.get("api_key")
    if cloud:
        add("model", "ok", "回答用的模型", "已填 API Key（是否可用，在设置里点「测试」）")
    elif ready:
        add("model", "ok", "回答用的模型", "本机 Ollama：" + want)
    else:
        add("model", "warn", "回答用的模型", "还没有。导入和搜索可以用，提问要先接一个", "在网页的「设置」里填 API Key，或：" + ("ollama pull " + want if shutil.which("ollama") else "安装 https://ollama.com 后运行 ollama pull " + want))
    if cloud and not ready:
        add("private", "off", "只留本机的资料", "没有本机模型，勾了「只留本机」的资料搜得到、但不能用来回答", "安装 Ollama 后运行 ollama pull " + want)


def main():
    for f in (system, tools, disk, installed, models, port, model):
        try:
            f()
        except Exception as e:                      # a doctor that falls over helps nobody
            add(f.__name__, "warn", f.__name__, "没查成：%s: %s" % (type(e).__name__, e))
    bad = [r for r in rows if r["level"] == "fail"]
    if "--json" in sys.argv:
        print(json.dumps({"ok": not bad, "checks": rows}, ensure_ascii=False, indent=1))
    else:
        for r in rows:
            print("%s %s：%s" % (MARK[r["level"]], r["title"], r["detail"]))
            if r["fix"]:
                print("    → " + r["fix"])
        print("\n" + ("有 %d 项要先处理，按 → 后面的做，再运行一次 ./jarvis doctor" % len(bad) if bad else "可以运行 ./jarvis start"))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
