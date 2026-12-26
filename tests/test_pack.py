import pytest
from server import ingest, pack, store

PW = "correct-horse"


@pytest.fixture
def packed(vault, tmp_path):
    ingest.add_note(vault.id, "藏在备份里的句子")
    f = tmp_path / "a.jarvis"
    pack.export(vault, PW, f)
    return f


def test_roundtrip(vault, packed):
    assert "藏在备份里的句子".encode() not in packed.read_bytes()
    p = pack.restore(packed, PW)
    assert p["id"] != vault.id and p["name"] == "测试人物"
    assert store.vault(p["id"]).search("备份里的句子")[0][0]["text"] == "藏在备份里的句子"


@pytest.mark.parametrize("spoil", ["password", "magic", "flip", "truncate"])
def test_rejects_bad_pack(packed, spoil):
    b, pw = packed.read_bytes(), PW
    if spoil == "password": pw = "wrong-password"
    if spoil == "magic": b = b"NOTAPACK" + b[8:]
    if spoil == "flip": b = b[:-1] + bytes([b[-1] ^ 1])
    if spoil == "truncate": b = b[:31]
    packed.write_bytes(b)
    before = len(store.personas())
    with pytest.raises(ValueError):
        pack.restore(packed, pw)
    assert len(store.personas()) == before


def test_short_password(vault, tmp_path):
    with pytest.raises(ValueError):
        pack.export(vault, "short", tmp_path / "x")


def test_packs_of_the_first_version_still_open(vault, tmp_path):
    """Written the way it was done before packs were streamed: folders as entries of the tar, 1 MiB frames of a finished file."""
    import io, os, sqlite3, struct, tarfile
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.scrypt import Scrypt
    ingest.add_note(vault.id, "很久以前的句子")
    big = os.urandom(3 * 2**20 + 5)                  # more than one frame
    (vault.dir / "files").mkdir(exist_ok=True)
    (vault.dir / "thumbs").mkdir(exist_ok=True)
    (vault.dir / "files" / "abc.bin").write_bytes(big)
    c = sqlite3.connect(tmp_path / "memory.db")
    vault.db.backup(c)
    c.close()
    b = io.BytesIO()
    with tarfile.open(fileobj=b, mode="w") as t:
        t.add(tmp_path / "memory.db", "memory.db")
        t.add(vault.dir / "persona.json", "persona.json")
        t.add(vault.dir / "files", "files")
        t.add(vault.dir / "thumbs", "thumbs")
    raw, salt, base = b.getvalue(), b"s" * 16, b"n" * 7
    gcm = AESGCM(Scrypt(salt=salt, length=32, n=2**16, r=8, p=1).derive(PW.encode()))
    frames = [raw[i:i + 2**20] for i in range(0, len(raw), 2**20)]
    out = b"JARVISP1" + salt + base
    for i, f in enumerate(frames):
        x = gcm.encrypt(base + struct.pack(">I?", i, i == len(frames) - 1), f, b"JARVISP1")
        out += struct.pack(">I", len(x)) + x
    old = tmp_path / "old.jarvis"
    old.write_bytes(out)
    v = store.vault(pack.restore(old, PW)["id"])
    assert v.search("很久以前的句子")[0][0]["text"] == "很久以前的句子"
    assert (v.dir / "files" / "abc.bin").read_bytes() == big
