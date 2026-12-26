"""Password-protected persona packs: tar → 1 MiB frames → AES-256-GCM (scrypt key).
Nothing is written to disk in the clear on the way except the snapshot of the database, which lies there in the clear anyway."""
import hashlib, json, os, shutil, sqlite3, struct, tarfile, tempfile, time, uuid
from contextlib import contextmanager
from pathlib import Path
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt
from . import config

MAGIC, FRAME = b"JARVISP1", 1 << 20
KEPT = ("files", "thumbs")


def key_of(pw: str, salt: bytes) -> bytes:
    return Scrypt(salt=salt, length=32, n=2**16, r=8, p=1).derive(pw.encode())


def _nonce(base, i, last):
    return base + struct.pack(">I?", i, last)      # the last-frame flag makes truncation detectable


def room():
    """A place for work that a power cut may leave behind: backup.start() clears what is called like this."""
    config.DATA.mkdir(parents=True, exist_ok=True)
    return tempfile.TemporaryDirectory(prefix="snap-", dir=config.DATA)


# ---- one moment of a vault
def _link(a, b):
    """Stored files never change, so a second name for each is a copy that costs no space."""
    try:
        os.link(a, b)
    except FileNotFoundError:                       # deleted just now
        pass
    except OSError:
        shutil.copyfile(a, b)


def snapshot(v, d: Path):
    """All of it as it is now, so that the person can go on talking while it is packed."""
    with v.lock:
        c = sqlite3.connect(d / "memory.db")
        v.db.backup(c)
        c.close()
        shutil.copyfile(v.dir / "persona.json", d / "persona.json")
        for sub in KEPT:
            shutil.copytree(v.dir / sub, d / sub, copy_function=_link, symlinks=True, ignore=shutil.ignore_patterns("*.part"))


def sums(d: Path) -> dict[str, str]:
    out = {}
    for p in sorted(d.rglob("*")):
        if p.is_file() and not p.is_symlink():
            with p.open("rb") as f:
                out[p.relative_to(d).as_posix()] = hashlib.file_digest(f, "sha256").hexdigest()
    return out


# ---- the encrypted stream
class _Out:
    def __init__(self, f, key, salt):
        self.f, self.gcm, self.base, self.i, self.buf = f, AESGCM(key), os.urandom(7), 0, bytearray()
        f.write(MAGIC + salt + self.base)

    def _put(self, last):
        b = self.gcm.encrypt(_nonce(self.base, self.i, last), bytes(self.buf[:FRAME]), MAGIC)
        self.f.write(struct.pack(">I", len(b)) + b)
        self.i += 1
        del self.buf[:FRAME]

    def write(self, b):
        self.buf += b
        while len(self.buf) > FRAME:
            self._put(False)

    def close(self):
        self._put(True)


class _In:
    def __init__(self, f, password=None, key=None):
        self.f, self.i, self.last, self.buf = f, 0, False, bytearray()
        if f.read(8) != MAGIC:
            raise ValueError("这不是 JARVIS 人物包")
        salt, self.base = f.read(16), f.read(7)
        if len(self.base) != 7:
            raise ValueError("人物包不完整")
        self.gcm = AESGCM(key or key_of(password, salt))

    def _next(self):
        h = self.f.read(4)
        if not h:
            raise ValueError("人物包不完整")
        n = struct.unpack(">I", h)[0] if len(h) == 4 else FRAME * 9
        if n > FRAME + 16:
            raise ValueError("人物包已损坏")
        b = self.f.read(n)
        for last in (False, True):
            try:
                self.buf += self.gcm.decrypt(_nonce(self.base, self.i, last), b, MAGIC)
                self.i, self.last = self.i + 1, last
                return
            except (InvalidTag, ValueError):        # ValueError: cut so short that there is not even a tag
                pass
        raise ValueError("密码不对，或人物包已损坏")

    def read(self, n):
        while len(self.buf) < n and not self.last:
            self._next()
        out = bytes(self.buf[:n])
        del self.buf[:n]
        return out

    def finish(self):
        while not self.last:
            self._next()
            self.buf.clear()
        if self.f.read(1):
            raise ValueError("人物包已损坏")


def write(d: Path, dest: Path, key: bytes, salt: bytes):
    with dest.open("wb") as f:
        o = _Out(f, key, salt)
        with tarfile.open(fileobj=o, mode="w|", bufsize=FRAME) as t:
            for name in ("memory.db", "persona.json", *KEPT):
                t.add(d / name, name)
        o.close()
        f.flush()
        os.fsync(f.fileno())


@contextmanager
def _opened(src: Path, **secret):
    with src.open("rb") as f:
        i = _In(f, **secret)
        try:
            with tarfile.open(fileobj=i, mode="r|", bufsize=FRAME) as t:
                yield t
        except (tarfile.TarError, EOFError) as e:
            raise ValueError("人物包已损坏") from e
        i.finish()                                  # to the very end: only the last frame proves that nothing is missing


def check(src: Path, key: bytes, want: dict[str, str]):
    """Really unlock a pack and compare every file in it."""
    got = {}
    with _opened(src, key=key) as t:
        for m in t:
            if m.isfile():
                got[m.name] = hashlib.file_digest(t.extractfile(m), "sha256").hexdigest()
    if got != want:
        raise ValueError("备份解开后和原来的内容对不上")


def export(v, password: str, dest: Path):
    if len(password) < 8:
        raise ValueError("密码至少 8 位")
    salt = os.urandom(16)
    with room() as d:
        snapshot(v, Path(d))
        write(Path(d), dest, key_of(password, salt), salt)


def adopt(out: Path) -> dict:
    """A complete vault lying in `out` becomes a person of its own."""
    pid = uuid.uuid4().hex[:12]
    p = json.loads((out / "persona.json").read_text()) | {"id": pid, "created": time.time()}
    (out / "persona.json").write_text(json.dumps(p, ensure_ascii=False, indent=2))
    os.chmod(out, 0o700)
    config.VAULTS.mkdir(parents=True, exist_ok=True)
    out.rename(config.VAULTS / pid)
    return p


def restore(src: Path, password: str) -> dict:
    with room() as d:
        out = Path(d) / "out"
        out.mkdir()
        with _opened(src, password=password) as t:
            t.extractall(out, filter="data")
        return adopt(out)
