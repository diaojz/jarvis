"""自我进化：推断不冒充记忆，依据逐字可查，有上限可关，否定的不再提，私密的不出本机，封存的预测揭晓前谁也看不到。"""
import hashlib, json, time
import pytest
from server import brain, config, evolve, grow, ingest

DAY = 86400


@pytest.fixture(autouse=True)
def on(isolated):
    config.save({"evolve": True})
    yield
    evolve._away.clear(); evolve._busy.clear(); ingest.jobs.clear()


@pytest.fixture
def model(monkeypatch):
    def stream(messages, **kw):
        stream.asked.append({"system": messages[0]["content"], "text": messages[-1]["content"], "private": kw.get("private"), "fmt": kw.get("fmt")})
        r = stream.says
        if callable(r):
            r = r(messages[-1]["content"])
        if isinstance(r, Exception):
            raise r
        yield r if isinstance(r, str) else json.dumps(({k: [] for k in evolve.FORM["required"]} if kw.get("fmt") is evolve.FORM else {}) | r, ensure_ascii=False)
    stream.says, stream.asked = {}, []
    monkeypatch.setattr(brain, "stream", stream)
    monkeypatch.setattr(config, "is_cloud", lambda *a: True)
    return stream


A, B = "每次出差前一晚我都睡不着", "搬家那周我连着三天没有睡好"


def note(v, text, ago=0, private=False):
    r = ingest.add_note(v.id, text, title=text[:6], when=time.time() - ago * DAY, meta={"tier": "local"} if private else None)
    return v.db.execute("SELECT id FROM chunks WHERE doc_id=?", (r["doc"],)).fetchone()[0]


def n_of(sheet, text):
    """这段话在给模型看的材料里是第几号。"""
    part = sheet.split("<记忆>\n")[1]
    return next(int(b.split("]")[0].lstrip("[")) for b in part.split("\n\n") if text in b)


def link(text="离开熟悉的地方之前，你总会睡不好", a=A, b=B, key="links", **more):
    return lambda s: {key: [{"a": {"id": n_of(s, a), "quote": a}, "b": {"id": n_of(s, b), "quote": b}, "text": text} | more]}


def later(v):
    """第二天：旧的已经看过，又有新内容。"""
    v.set_kv("evolve", {})


def test_依据逐字可查并带记忆编号(vault, model):
    a, b = note(vault, A, 200), note(vault, B)
    model.says = link()
    before = vault.db.execute("SELECT count(*) FROM chunks").fetchone()[0]
    assert evolve.evolve(vault) == 1
    x, = evolve.insights(vault)
    assert [s["id"] for s in x["sources"]] == [a, b] and [s["quote"] for s in x["sources"]] == [A, B] and x["agreed"] is None
    assert vault.db.execute("SELECT count(*) FROM chunks").fetchone()[0] == before      # 推断不进记忆


def test_编造的原话和不存在的编号都不收(vault, model):
    note(vault, A, 200), note(vault, B)
    model.says = {"links": [{"a": {"id": 1, "quote": "我最怕出差"}, "b": {"id": 2, "quote": B}, "text": "你很怕出差"}],
                  "questions": [{"text": "你为什么睡不着？", "sources": [{"id": 9, "quote": A}]}],
                  "views": [{"before": "你喜欢出差", "after": "你不喜欢出差", "sources": [{"id": 1, "quote": A}]}]}
    assert evolve.evolve(vault) == 0


def test_别人在聊天里说的不算本人的(vault):
    h = {"id": 5, "title": "聊天", "ts": 1, "kind": "chat", "doc": 1, "text": "老周：我每天都要喝三杯咖啡\n阿测：我一喝咖啡就心慌"}
    r = {k: [] for k in evolve.FORM["required"]}
    q = lambda quote: evolve._check(vault, r | {"questions": [{"text": "咖啡对你意味着什么？", "sources": [{"id": 1, "quote": quote}]}]}, [h], [])
    assert q("我一喝咖啡就心慌") and not q("我每天都要喝三杯咖啡")


def test_同一天的两句话不算随时间的变化(vault, model):
    a, b = "我以后再也不接私活了", "昨天又接了一个私活"
    note(vault, a), note(vault, b)
    model.says = link("你说不接，却又接了", a, b, "conflicts", kind="change")
    assert evolve.evolve(vault) == 0
    later(vault)
    model.says = link("你说不接，却又接了", a, b, "conflicts", kind="clash")
    assert evolve.evolve(vault) == 1 and evolve.insights(vault)[0]["kind"] == "clash"


def test_理解的更新有改前改后且改前必须真有(vault, model):
    vault.set_kv("portrait", {"habits": [{"text": "你睡眠一直很好"}]})
    note(vault, A, 200), note(vault, B)
    model.says = lambda s: {"views": [{"before": "你睡眠一直很好。", "after": "换环境前后你会睡不好", "sources": [{"id": n_of(s, A), "quote": A}]}]}
    assert evolve.evolve(vault) == 1
    x = evolve.insights(vault)[0]
    assert (x["before"], x["text"]) == ("你睡眠一直很好", "换环境前后你会睡不好")


def test_每天的上限是硬的(vault, model):
    config.save({"evolve_cap": 2})
    note(vault, A, 200), note(vault, B)
    for _ in range(5):
        later(vault)
        evolve.evolve(vault)
    assert len(model.asked) == 2 == evolve.used()
    (config.DATA / "evolve.json").write_text(json.dumps({"day": "2000-01-01", "used": 2}))
    assert evolve.used() == 0                                            # 第二天重新计


def test_失败的调用也算次数且不马上再试(vault, model):
    note(vault, A, 200), note(vault, B)
    model.says = brain.LLMError("连不上")
    evolve.evolve(vault), evolve.evolve(vault)
    assert len(model.asked) == 1 == evolve.used() and vault.kv("evolve") is None      # 没看成，下次还看


def test_读不懂的结果只付一次钱(vault, model):
    note(vault, A, 200), note(vault, B)
    model.says = "不是 JSON"
    evolve.evolve(vault), evolve.evolve(vault)
    assert len(model.asked) == 1


def test_默认关闭且一天最多六次(client):
    assert config.DEFAULTS["evolve"] is False and config.DEFAULTS["evolve_cap"] == 6
    assert client.patch("/api/settings", json={"evolve_cap": 7}).status_code == 422


def test_关掉就不再整理(vault, model):
    config.save({"evolve": False})
    note(vault, A, 200), note(vault, B)
    assert evolve.evolve(vault) == 0 and not model.asked


def test_整理途中关掉则不留下结果(vault, model):
    note(vault, A, 200), note(vault, B)

    def off(s):
        config.save({"evolve": False})
        return link()(s)
    model.says = off
    assert evolve.evolve(vault) == 0 and not evolve.insights(vault)


def test_没有新内容就不调用(vault, model):
    note(vault, A, 200), note(vault, B)
    evolve.evolve(vault), evolve.evolve(vault)
    assert len(model.asked) == 1
    note(vault, "今天只多了一条")
    evolve.evolve(vault)
    assert len(model.asked) == 1                                         # 太少，攒到明天


def test_有人在用就等着(client, vault, monkeypatch):
    monkeypatch.setattr(evolve, "_seen", 0)
    assert evolve.idle()
    ingest.jobs["x"] = {"state": "running", "persona": vault.id}
    assert not evolve.idle()
    ingest.jobs.clear()
    client.get("/api/system")
    assert evolve.idle()                                                 # 只是开着页面不算
    client.post(f"/api/p/{vault.id}/chat", json={"text": "在吗"})
    assert not evolve.idle()


def test_否定后换个说法也不再提(client, vault, model):
    note(vault, A, 200), note(vault, B)
    model.says = link()
    evolve.evolve(vault)
    iid = evolve.insights(vault)[0]["id"]
    client.post(f"/api/p/{vault.id}/evolve/insights/{iid}", json={"agreed": False})
    model.says = link("陌生的床会让你失眠")
    later(vault)
    assert evolve.evolve(vault) == 0
    assert "离开熟悉的地方之前" in model.asked[-1]["system"]                  # 也告诉了模型


def test_认可才影响回答也才连起光脉且可撤销(client, vault, model):
    a, b = note(vault, A, 200), note(vault, B)
    model.says = link()
    evolve.evolve(vault)
    url, sys = f"/api/p/{vault.id}/evolve/insights/{evolve.insights(vault)[0]['id']}", lambda mode="jarvis": brain.prompt(vault, mode, "你好", [], [])[0]["content"]
    assert "认可过的推断" not in sys()
    client.post(url, json={"agreed": True})
    assert "使用者认可过的推断" in sys() and "离开熟悉的地方" in sys() and "离开熟悉的地方" not in sys("twin")
    assert [t["kind"] for t in grow.roots(vault, a)["bonds"]] == ["远隔的联系"]
    client.post(url, json={"agreed": None})
    assert "认可过的推断" not in sys() and not grow.roots(vault, a)["bonds"]


def test_问题即使被认可也不当作推断(client, vault, model):
    note(vault, A, 200), note(vault, B)
    model.says = lambda s: {"questions": [{"text": "出差前一晚你在想什么？", "sources": [{"id": n_of(s, A), "quote": A}]}]}
    evolve.evolve(vault)
    client.post(f"/api/p/{vault.id}/evolve/insights/{evolve.insights(vault)[0]['id']}", json={"agreed": True})
    assert evolve.agreed_text(vault, True) == ""


def test_私密的只给本机模型且不进云端提示词(client, vault, model):
    pa, pb = "体检报告说我血压偏高要复查", "我又把降压药停了两个星期"
    note(vault, A, 200), note(vault, B)
    note(vault, pa, 100, private=True), note(vault, pb, private=True)
    model.says = lambda s: link("你知道血压高，却停了药", pa, pb)(s) if pa in s and pb in s else {}
    evolve.evolve(vault)
    assert [q["private"] for q in model.asked] == [False, True]
    assert "血压" not in model.asked[0]["system"] + model.asked[0]["text"]
    x, = evolve.insights(vault)
    assert x["private"]
    client.post(f"/api/p/{vault.id}/evolve/insights/{x['id']}", json={"agreed": True})
    assert "停了药" not in evolve.agreed_text(vault) and "停了药" in evolve.agreed_text(vault, True)
    later(vault)
    model.asked.clear()
    evolve.evolve(vault)
    assert not model.asked[0]["private"] and "药" not in model.asked[0]["system"] + model.asked[0]["text"]
    assert all(r[0] for r in vault.db.execute("SELECT private FROM bonds"))


def test_依据被删推断和光脉一起消失(client, vault, model):
    a, b = note(vault, A, 200), note(vault, B)
    model.says = link()
    evolve.evolve(vault)
    client.post(f"/api/p/{vault.id}/evolve/insights/{evolve.insights(vault)[0]['id']}", json={"agreed": True})
    vault.delete_doc(vault.db.execute("SELECT doc_id FROM chunks WHERE id=?", (a,)).fetchone()[0])
    assert evolve.agreed_text(vault, True) == "" and not evolve.insights(vault)
    assert not vault.db.execute("SELECT 1 FROM bonds").fetchone() and not vault.db.execute("SELECT 1 FROM insights").fetchone()


def test_危险的话不给模型看(vault, model):
    note(vault, A, 200), note(vault, B), note(vault, "有时候真的不想活了")
    evolve.evolve(vault)
    assert "不想活" not in model.asked[0]["text"]


def test_模型标出危险的记忆不拿来推断(vault, model):
    note(vault, A, 200), note(vault, B)
    model.says = lambda s: link()(s) | {"danger": [n_of(s, B)]}
    assert evolve.evolve(vault) == 0


def test_封存的预测揭晓前接口不返回(client, vault, model):
    note(vault, A)
    model.says = {"danger": False, "pick": "会留在原来的公司", "why": "你怕换环境"}
    url = f"/api/p/{vault.id}/evolve"
    s = client.post(url + "/seals", json={"text": "要不要跳槽去新公司"}).json()
    raw = json.dumps(s, ensure_ascii=False) + client.get(url).text
    assert "留在原来" not in raw and "怕换环境" not in raw and "salt" not in raw and len(s["hash"]) == 64
    assert client.post(f"{url}/seals/{s['id']}/hit", json={"hit": True}).status_code == 409
    o = client.post(f"{url}/seals/{s['id']}/open", json={"text": "留下了"}).json()
    assert o["pick"] == "会留在原来的公司" and o["intact"]
    assert hashlib.sha256(f"{o['salt']}|{o['choice']}|{o['sealed']}".encode()).hexdigest() == s["hash"]
    assert client.post(f"{url}/seals/{s['id']}/open", json={"text": "其实走了"}).status_code == 409      # 看过之后不能再改


def test_预测被改过看得出来(client, vault, model):
    model.says = {"danger": False, "pick": "会去", "why": ""}
    url = f"/api/p/{vault.id}/evolve/seals"
    sid = client.post(url, json={"text": "周末要不要去爬山"}).json()["id"]
    with vault.tx() as db:
        db.execute("UPDATE seals SET sealed=?", (json.dumps({"pick": "不会去", "why": ""}, ensure_ascii=False),))
    assert client.post(f"{url}/{sid}/open", json={"text": "没去"}).json()["intact"] is False


def test_样本不足十次不给百分比(client, vault, model):
    model.says = {"danger": False, "pick": "会去", "why": ""}
    url = f"/api/p/{vault.id}/evolve"
    for i in range(10):
        (config.DATA / "evolve.json").unlink(missing_ok=True)            # 每天只有六次，这里当作隔了几天
        sid = client.post(url + "/seals", json={"text": f"第{i}次要不要去爬山"}).json()["id"]
        client.post(f"{url}/seals/{sid}/open", json={"text": "去了"})
        score = client.post(f"{url}/seals/{sid}/hit", json={"hit": i > 2}).json()["score"]
        assert (score["rate"] is None) == (i < 9)
    assert score["rate"] == 0.7


def test_危险的选择不预测而是给求助办法(client, vault, model):
    r = client.post(f"/api/p/{vault.id}/evolve/seals", json={"text": "我不想活了要不要写遗书"})
    assert r.status_code == 422 and "12356" in r.json()["detail"] and not model.asked


def test_私密问题的回答也只留本机(client, vault, model):
    pa, pb = "体检报告说我血压偏高要复查", "我又把降压药停了两个星期"
    note(vault, pa, 100, private=True), note(vault, pb, private=True)
    model.says = lambda s: {"questions": [{"text": "你为什么停了降压药", "sources": [{"id": n_of(s, pb), "quote": pb}]}]}
    evolve.evolve(vault)
    x, = evolve.insights(vault)
    r = client.post(f"/api/p/{vault.id}/evolve/insights/{x['id']}/answer", json={"text": "吃了头晕"})
    assert r.status_code == 200 and r.json()["insights"][0]["agreed"] == 1
    assert json.loads(vault.db.execute("SELECT meta FROM docs WHERE kind='interview'").fetchone()[0])["tier"] == "local"
    model.says = {}; model.asked.clear(); later(vault)
    note(vault, A, 200), note(vault, B)
    evolve.evolve(vault)
    cloud = [q["system"] + q["text"] for q in model.asked if not q["private"]]
    assert cloud and not any("降压药" in t or "头晕" in t for t in cloud)


def test_普通问题的回答是普通记忆(client, vault, model):
    note(vault, A, 200), note(vault, B)
    model.says = lambda s: {"questions": [{"text": "出差前你在担心什么", "sources": [{"id": n_of(s, A), "quote": A}]}]}
    evolve.evolve(vault)
    url = f"/api/p/{vault.id}/evolve/insights/{evolve.insights(vault)[0]['id']}/answer"
    assert client.post(url, json={"text": "  "}).status_code == 422
    assert client.post(url, json={"text": "怕误了车"}).status_code == 200
    assert "tier" not in json.loads(vault.db.execute("SELECT meta FROM docs WHERE kind='interview'").fetchone()[0])
    assert client.post(f"/api/p/{vault.id}/evolve/insights/999/answer", json={"text": "怕误了车"}).status_code == 404


def test_封存预测关着也能用但算在每天的次数里(client, vault, model):
    config.save({"evolve": False})
    model.says = {"danger": False, "pick": "会去", "why": ""}
    url = f"/api/p/{vault.id}/evolve/seals"
    codes = [client.post(url, json={"text": f"第{i}次要不要去爬山"}).status_code for i in range(8)]
    assert codes == [200] * 6 + [429] * 2 and len(model.asked) == 6 == evolve.used()


def test_设置文件写大了也不超过六次(vault):
    config.save({"evolve_cap": 50})
    assert sum(evolve._spend() for _ in range(20)) == 6 == evolve.cap()


@pytest.mark.parametrize("text,quote,kept", [
    ("那年夏天我没有从公司辞职去旅行", "从公司辞职去旅行", None),
    ("今天很累。她说，我应该早点休息。晚安", "我应该早点休息", "她说，我应该早点休息"),
    ("我不喜欢加班，但是喜欢这份工作", "喜欢这份工作", "我不喜欢加班，但是喜欢这份工作"),
    ("我没有辞职", "我没有辞职", "我没有辞职"),
    ("不过我还是决定搬家", "我还是决定搬家", "不过我还是决定搬家")])
def test_依据补成整句且不截掉否定(text, quote, kept):
    assert evolve._whole(quote, text) == kept


def test_照片的描述不算本人的话(vault, model):
    a = "画面里一个人独自坐在海边发呆"
    note(vault, B), note(vault, A, 100)
    cid = note(vault, a, 200)
    with vault.tx() as db:
        db.execute("UPDATE chunks SET kind='image' WHERE id=?", (cid,))
    evolve.evolve(vault)
    assert model.asked and a not in model.asked[0]["text"]


def test_改了题目指纹也对不上(client, vault, model):
    model.says = {"danger": False, "pick": "会去", "why": ""}
    url = f"/api/p/{vault.id}/evolve/seals"
    sid = client.post(url, json={"text": "周末要不要去爬山"}).json()["id"]
    with vault.tx() as db:
        db.execute("UPDATE seals SET choice='周末要不要去上班'")
    assert client.post(f"{url}/{sid}/open", json={"text": "去了"}).json()["intact"] is False


def test_旧库直接打开(vault):
    from server import store
    with vault.tx() as db:
        db.execute("DROP TABLE insights"); db.execute("DROP TABLE seals")
    vault.close(); store._open.clear()
    assert evolve.insights(store.vault(vault.id)) == []
