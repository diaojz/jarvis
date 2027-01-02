"""Download models once, so that JARVIS later runs offline. Small ones always, big ones only when asked for."""
import platform, shutil, sys, urllib.request
from . import config, embed, media, tts

HAND = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"
FACE = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
SIZE = {"rerank": 1.1, "voice": 6.0}               # GB to download


def room(part: str):
    free = shutil.disk_usage(config.ROOT).free / 1e9
    print(f"  约 {SIZE[part]:g} GB，磁盘剩余 {free:.0f} GB；中断后重新运行同一条命令会接着下", flush=True)
    if free < SIZE[part] + 2:
        sys.exit(f"✗ 磁盘空间不够，至少要空出 {SIZE[part] + 2:g} GB")


def base():
    print("· 检索模型 bge-small-zh（约 100 MB）…", flush=True); embed.query("你好")


def gesture() -> bool:
    """The camera is an extra: where its host cannot be reached, everything else still gets installed."""
    mp = config.ROOT / "web/public/mp"; mp.mkdir(parents=True, exist_ok=True)
    wasm = config.ROOT / "web/node_modules/@mediapipe/tasks-vision/wasm"
    for f in [*wasm.glob("vision_wasm_internal.*"), *wasm.glob("vision_wasm_module_internal.*")]:   # page thread, worker
        shutil.copy(f, mp / f.name)
    for name, url in (("手势", HAND), ("人脸", FACE)):
        file = mp / url.rsplit("/", 1)[1]
        if file.exists():
            continue
        print(f"· {name}模型…", flush=True)
        tmp = file.with_suffix(".tmp")
        try:
            with urllib.request.urlopen(url, timeout=15) as r, tmp.open("wb") as out:
                shutil.copyfileobj(r, out)
                if r.length:                       # what is still missing when the line was cut
                    raise OSError("下载不完整")
            tmp.replace(file)
        except OSError as e:
            tmp.unlink(missing_ok=True)
            print(f"  ! 没下载成功（{e}）。不影响文字功能；想用摄像头时，换个网络运行 ./jarvis setup gesture", flush=True)
            return False
    return True


def rerank():
    print("· 重排模型 bge-reranker-base", flush=True)
    if not embed.can_rank():
        room("rerank")
    embed.rerank("你好", ["你好", "再见"])


def voice():
    if sys.platform != "darwin":
        sys.exit("✗ 本机语音只支持 macOS；其他系统请在设置里改用云端语音")
    from huggingface_hub import snapshot_download
    repo, arm = config.load()["whisper"], platform.machine() == "arm64"
    print("· 本机语音：听写 Whisper" + ("、实时识别 Qwen3-ASR、朗读 Qwen3-TTS" if arm else ""), flush=True)
    if not media.has_whisper(repo) or arm and not (media.LIVE.exists() and tts.DIR.exists()):
        room("voice")
    snapshot_download(repo)
    if arm:
        tts.download(media.LIVE)
        tts.download()
        if config.load()["speaker"] == "scholar":
            print("· 「知性从容」的声音 VoxCPM2（约 3 GB）…", flush=True); tts.download(tts.VOX)


PARTS = {"base": base, "gesture": gesture, "rerank": rerank, "voice": voice}


def main(parts):
    failed = False
    for p in parts:
        try:
            failed |= PARTS[p]() is False and p in parts and "base" not in parts
        except Exception as e:
            sys.exit(f"✗ {p} 没装完：{type(e).__name__}: {str(e)[:200]}\n  检查网络后重新运行同一条命令；国内外网络不同，可加或去掉 --official 换下载源")
    if failed:
        sys.exit(1)
    print("模型就绪")


if __name__ == "__main__":
    main(sys.argv[1:] or ["base", "gesture"])
