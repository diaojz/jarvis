"""星球上的光：每一处都数得出来历，说的话和库里一致。只用虚构内容。"""
import json, time
import pytest
from server import fog, glow, grow

DAY = 86400


def add(v, n, old=400):
    """一半是很久以前的厨房，一半是最近的海边。"""
    now, out = time.time(), []
    for i in range(n):
        text, ts = (f"去海边潜水 看见珊瑚 鱼群 海水 第{i}次", now - i * 3600) if i % 2 else (f"厨房 揉面 烤面包 晚饭 第{i}回", now - old * DAY)
        doc = v.add_doc(sha=f"s{i}", title=f"记{i}", kind="note", source="file")
        v.add_chunks(doc, [{"kind": "note", "ts": ts, "people": [], "text": text}])
        out.append(v.db.execute("SELECT max(id) FROM chunks").fetchone()[0])
    return out


def answer(v, text, sources, q="海边怎么样", mode="jarvis"):
    with v.tx() as db:
        db.execute("INSERT INTO dialog(role,mode,text,sources,ts) VALUES('user',?,?,'[]',1)", (mode, q))
        db.execute("INSERT INTO dialog(role,mode,text,sources,ts) VALUES('assistant',?,?,?,1)", (mode, text, json.dumps(sources)))


def light(v, text, ids):
    fog._v(v.id)
    with v.tx() as db:
        f = db.execute("INSERT INTO fogs(title,opened,seen) VALUES('要不要搬家',1,1)").lastrowid
        db.execute("INSERT INTO fog_lights(fog,text,sources,ts) VALUES(?,?,?,2)", (f, text, json.dumps([{"id": i, "title": "", "ts": None, "kind": "note"} for i in ids])))


def look(client, v):
    r = client.get(f"/api/p/{v.id}/glow")
    assert r.status_code == 200, r.text
    return r.json(), client.get(f"/api/p/{v.id}/atlas").json()


@pytest.mark.parametrize("n", [0, 1, 3])
def test_空库和很少的记忆也说得通(client, vault, n):
    add(vault, n)
    g, a = look(client, vault)
    assert len(g["topics"]) == len(a["clusters"]) and g["shown"] == len(a["points"])


def test_每个主题都有解释而且数字和地图一致(client, vault):
    add(vault, 40)
    g, a = look(client, vault)
    assert g["base"] == a["base"] and len(g["topics"]) == len(a["clusters"]) > 1
    for c, t in enumerate(g["topics"]):
        own = [p for p in a["points"] if p[5] == c]
        assert t["count"] == len(own) and f"{len(own)} 段记忆" in t["why"]
        assert t["last"]["ts"] == max(p[6] for p in own) and glow._day(t["last"]["ts"]) in t["why"]
        assert 0 < t["light"] <= 1 and t["why"].count("。") == 2
        assert "引用" not in t["why"] and "光脉" not in t["why"] and "领悟" not in t["why"]


def test_只数真正被引用的而不是检索到的(client, vault):
    ids = add(vault, 40)
    answer(vault, "你说过海水很清 [1]。", ids[1:9:2])
    answer(vault, "也是海边 [1]，还有 [1]。", ids[1:9:2], mode="twin")
    g, a = look(client, vault)
    assert g["recalled"] == {str(ids[1]): 2}
    c = next(p[5] for p in a["points"] if p[0] == ids[1])
    assert g["topics"][c]["recalls"] == 2 and g["topics"][c]["most"] == {"id": ids[1], "n": 2} and "引用过 2 次" in g["topics"][c]["why"]
    assert sum(t["recalls"] for t in g["topics"]) == 2


def test_流露危险的话不算进去(client, vault):
    ids = add(vault, 40)
    answer(vault, "我在。[1]", ids[:3], q="我不想活了")
    assert look(client, vault)[0]["recalled"] == {}


def test_领悟和光脉让主题更亮_撤下后变回来(client, vault):
    ids = add(vault, 40)
    g, a = look(client, vault)
    c = next(p[5] for p in a["points"] if p[0] == ids[0])
    before = g["topics"][c]["light"]
    light(vault, "我想要的是一张自己的桌子", [ids[0], 99999])
    grow.bond(vault, ids[0], ids[2], kind="recall", why="一起被想起", src="1:1", ts=3)
    g, _ = look(client, vault)
    t = g["topics"][c]
    assert t["light"] > before and t["lit"] == 1 and t["insights"][0]["ids"] == [ids[0]] and t["bond"]["why"] == "一起被想起"
    assert g["lit"] == [ids[0]] and g["bonds"] == [[ids[0], ids[2]]]
    with vault.tx() as db:
        db.execute("DELETE FROM fog_lights"); db.execute("DELETE FROM bonds")
    assert look(client, vault)[0]["topics"][c]["light"] == pytest.approx(before, abs=0.002)


def test_删掉的记忆不再发光(client, vault):
    ids = add(vault, 40)
    answer(vault, "海边 [1]。", [ids[1]]); light(vault, "想去海边", [ids[1]])
    vault.delete_doc(vault.db.execute("SELECT doc_id FROM chunks WHERE id=?", (ids[1],)).fetchone()[0])
    g, _ = look(client, vault)
    assert g["recalled"] == {} and g["lit"] == [] and g["shown"] == 39


def test_没有时间的记忆不编日期(client, vault):
    add(vault, 6)
    with vault.tx() as db:
        db.execute("UPDATE chunks SET ts=NULL")
    g, _ = look(client, vault)
    assert all(t["last"] is None and "没有写明时间" in t["why"] for t in g["topics"])
