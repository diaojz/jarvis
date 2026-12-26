"""Encrypted backups that make themselves, once a day for everybody. Off until the person has chosen a folder and a password.
The password is not kept, only the key made from it: the key opens nothing that does not lie next to it in the clear anyway, while a
password may be in use elsewhere. A copy counts once it has been unlocked again and compared; until then no older one is touched."""
import json, os, re, shutil, sqlite3, threading, time, traceback
from pathlib import Path
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from . import config, evolve, pack, store

EVERY, RETRY = 86400, 3600
KEEP = (("%Y%m%d", 7), ("%G%V", 4), ("%Y%m", 6))    # the newest of each of the last 7 days, 4 weeks and 6 months that have one,
LAST = 3                                             # and the last ones, also when they are of the same day
SPARE = 256 * 2**20                                  # never fill the disk to the last byte
_lock, _one, _busy = threading.RLock(), threading.Lock(), set()


def load() -> dict:
    try:
        return json.loads((config.DATA / "backup.json").read_text())
    except FileNotFoundError:
        return {}


def _save(d: dict):
    tmp = config.DATA / "backup.tmp"
    tmp.touch(mode=0o600)
    tmp.write_text(json.dumps(d, ensure_ascii=False, indent=2))
    tmp.replace(config.DATA / "backup.json")


def _note(pid: str, plan: dict | None = None, **kw):
    """`plan`: the settings this was done under. Nothing done under others says anything about the ones of now."""
    with _lock:
        d = load()
        if d and (plan is None or all(d[k] == plan[k] for k in ("dir", "key"))):     # not switched off or changed in the meantime
            d["people"][pid] = d["people"].get(pid, {}) | kw
            _save(d)


def copies(folder: Path, pid: str) -> list[Path]:
    """Finished backups of one person, newest first."""
    mine = re.compile(rf".*-{pid}-\d{{8}}-\d{{6}}\.jarvis")
    return sorted((p for p in folder.iterdir() if mine.fullmatch(p.name)), key=_stamp, reverse=True) if folder.is_dir() else []


def _stamp(p: Path) -> str:
    return p.stem[-15:]


def spare(files: list[Path]) -> list[Path]:
    """Those that may go. `files` are the newest first."""
    keep = set(files[:LAST])
    for form, n in KEEP:
        seen = {}
        for f in files:
            seen.setdefault(time.strftime(form, time.strptime(_stamp(f), "%Y%m%d-%H%M%S")), f)
        keep |= set(list(seen.values())[:n])
    return [f for f in files if f not in keep]


def _size(n: float) -> str:
    return f"{n / 2**30:.1f} GB" if n >= 2**30 else f"{max(1, n / 2**20):.0f} MB"


def make(pid: str, c: dict | None = None) -> Path:
    """One backup of one person, or a new look at the last one when nothing has changed since."""
    c, v = c or load(), store.vault(pid)
    folder, key, salt = Path(c["dir"]), bytes.fromhex(c["key"]), bytes.fromhex(c["salt"])
    if not folder.is_dir():                          # not created here: a disk that is not plugged in would get a namesake on this one
        raise ValueError("找不到备份文件夹。如果它在移动硬盘上，请先接上硬盘")
    for old in folder.glob(f"*-{pid}-*.part"):
        old.unlink()
    with pack.room() as d:
        d = Path(d)
        pack.snapshot(v, d)
        db = sqlite3.connect(d / "memory.db")
        try:
            ok = db.execute("PRAGMA quick_check").fetchone()[0] == "ok"
        except sqlite3.DatabaseError:
            ok = False
        finally:
            db.close()
        if not ok:
            raise ValueError("记忆库本身有损坏，这次没有备份，旧备份都还在")
        want = pack.sums(d)
        last = c["people"].get(pid, {})
        same = folder / last["file"] if last.get("file") and last.get("want") == want else None
        if same and same.is_file():
            try:
                pack.check(same, key, want)
                return same
            except ValueError:                       # it went bad on the disk, or belongs to an older password: make a new one
                pass
        need = sum((d / n).stat().st_size for n in want) + SPARE
        if (free := shutil.disk_usage(folder).free) < need:
            raise ValueError(f"备份盘空间不够：大约要 {_size(need)}，只剩 {_size(free)}。旧备份都还在")
        name = re.sub(r"[^\w-]", "_", v.persona["name"])[:40]
        dest = folder / f"{name}-{pid}-{time.strftime('%Y%m%d-%H%M%S')}.jarvis"
        part = dest.with_suffix(".part")
        try:
            pack.write(d, part, key, salt)
            pack.check(part, key, want)
            part.replace(dest)
        finally:
            part.unlink(missing_ok=True)
        fd = os.open(folder, os.O_RDONLY)            # the new name has to survive a power cut before an older copy goes
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
    _note(pid, c, file=dest.name, want=want)
    for old in spare(copies(folder, pid)):
        old.unlink(missing_ok=True)
    return dest


def run(pids: list[str]):
    with _one:
        _busy.update(pids)                           # an earlier run may have taken them off while these were waiting
        for pid in pids:
            if not (c := load()):                    # switched off in the meantime
                _busy.discard(pid)
                continue
            try:
                make(pid, c)
                _note(pid, c, at=time.time(), tried=time.time(), error="")
            except KeyError:                         # deleted in the meantime
                pass
            except Exception as e:
                traceback.print_exc()
                _note(pid, c, tried=time.time(), error=str(e) if isinstance(e, ValueError) else f"备份没有成功（{type(e).__name__}: {e}）"[:300])
            finally:
                _busy.discard(pid)


def running(pid: str) -> bool:
    return pid in _busy


def due() -> list[str]:
    c, now, out = load(), time.time(), []
    for p in store.personas() if c else []:
        s = c["people"].get(p["id"], {})
        age = now - s.get("at", 0)
        if not 0 <= age < EVERY and not 0 <= now - s.get("tried", 0) < RETRY and (evolve.idle() or not 0 <= age < EVERY * 1.5):
            out.append(p["id"])
    return out


def _loop():
    while True:
        time.sleep(60)
        try:
            run(due())
        except Exception:
            traceback.print_exc()


def start():
    for d in config.DATA.glob("snap-*"):             # a power cut in the middle of a backup
        shutil.rmtree(d, ignore_errors=True)
    for f in config.DATA.glob("archive-*.zip"):      # exported and never fetched
        f.unlink(missing_ok=True)
    threading.Thread(target=_loop, daemon=True, name="backup").start()


# ---- interface
router = APIRouter(prefix="/api/backup")


@router.get("")
def status():
    c = load()
    if not c:
        return {"on": False, "people": [], "error": ""}
    folder, people = Path(c["dir"]), []
    for p in store.personas():
        s = c["people"].get(p["id"], {})
        try:
            n = len(copies(folder, p["id"])) if folder.is_dir() else None    # out of reach is not the same as gone
        except OSError:
            n = None
        people.append({"id": p["id"], "name": p["name"], "at": s.get("at"), "error": s.get("error", ""), "copies": n, "running": p["id"] in _busy})
    try:
        beside = folder.stat().st_dev == config.DATA.stat().st_dev
    except OSError:
        beside = False
    return {"on": True, "dir": c["dir"], "beside": beside, "people": people,
            "error": next((f"「{p['name']}」的自动备份失败：{p['error']}" for p in people if p["error"]), "")}


class Plan(BaseModel):
    dir: str = Field(min_length=1, max_length=1000)
    password: str = Field("", max_length=200)


@router.put("")
def plan(b: Plan):
    folder = Path(b.dir.strip()).expanduser()
    if not folder.is_absolute() or not folder.is_dir():
        raise ValueError("找不到这个文件夹，请先建好，再填完整路径")
    folder = folder.resolve()
    if folder.is_relative_to(config.DATA.resolve()):
        raise ValueError("不能放在 JARVIS 自己的数据目录里，否则会一起丢")
    if not os.access(folder, os.W_OK | os.X_OK):
        raise ValueError("这个文件夹不能写入")
    with _lock:
        c = load()
        if b.password:
            if len(b.password) < 8:
                raise ValueError("密码至少 8 位")
            salt = os.urandom(16)
            c |= {"salt": salt.hex(), "key": pack.key_of(b.password, salt).hex(), "people": {}}
        elif not c:
            raise ValueError("请设置备份密码")
        if c.get("dir") != str(folder):
            c |= {"dir": str(folder), "people": {}}
        _save(c)
    return _go([p["id"] for p in store.personas()])  # also those being backed up right now: that one still follows the old settings


@router.post("/run")
def now():
    if not load():
        raise HTTPException(409, "还没有启用自动备份")
    return _go([p["id"] for p in store.personas() if p["id"] not in _busy])


def _go(pids: list[str]):
    _busy.update(pids)                               # seen at once by whoever asks next
    threading.Thread(target=run, args=(pids,), daemon=True, name="backup-now").start()
    return status()


@router.delete("")
def off():
    """The key goes, the backups that are there stay and still open with their password."""
    with _lock:
        (config.DATA / "backup.json").unlink(missing_ok=True)
    return status()
