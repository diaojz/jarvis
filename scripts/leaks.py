"""What hiding names before the cloud catches and what it misses, by kind. Nothing is sent anywhere.

    .venv/bin/python scripts/leaks.py"""
import os, sys, tempfile
from pathlib import Path

os.environ["JARVIS_DATA"] = tempfile.mkdtemp(prefix="jarvis-leaks-")         # before the server is imported
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import alias, config, store                                      # noqa: E402

CHAT = ["王磊", "孙婷", "欧阳小雨", "Kevin", "老高", "林小满"]                 # they write in the chats, so the program knows them
CASES = {
    "聊天里出现过的人": [(n, t.format(n)) for n in CHAT for t in ("昨天和{}吃饭", "{}说下周再定", "把合同发给{}，别忘了")],
    "聊天对象的省略称呼": [("小满", "小满今天发烧"), ("小雨", "小雨问分期"), ("磊哥", "磊哥请客"), ("婷婷", "婷婷报名了"), ("王总", "王总同意了"), ("高哥", "高哥借我压缩器")],
    "只在正文里提过的人": [(n, t.format(n)) for n in ("陈默", "赵国栋", "Lucy", "周伯通") for t in ("今天见了{}", "{}答应帮忙")],
    "手机号": [(x, f"电话 {x}") for x in ("13800001111", "138-0000-1111", "138 0000 1111", "+86 13800001111", "8613800001111")],
    "座机": [(x, f"座机 {x}") for x in ("0571-88886666", "010-66668888", "057188886666")],
    "身份证和银行卡": [(x, f"号码 {x}") for x in ("110101199003070000", "11010119900307000X", "6222 0000 1111 2222 333", "6222000011112222333")],
    "邮箱": [(x, f"发到 {x}") for x in ("someone@example.com", "a.b+c@mail.example.cn")],
    "密钥": [(x, f"密钥是 {x}") for x in ("sk-" + "a1" * 12, "ghp_" + "b2" * 12, "AKIA" + "C3" * 8)],
    "微信号和 QQ 号": [(x, f"加我 {x}") for x in ("wxid_abc123", "QQ 12345678")],
    "地址": [(x, f"寄到{x}") for x in ("西湖区文三路 100 号", "幸福小区 3 栋 502")],
    "单位": [(x, f"在{x}上班") for x in ("某某科技有限公司", "市第一医院")],
    "车牌和护照": [(x, f"登记的是 {x}") for x in ("浙A12345", "E12345678")],
}


def main():
    config.VAULTS.mkdir(parents=True, exist_ok=True)
    v = store.vault(store.create("城北")["id"])
    v.add_messages(v.add_doc(sha="c", title="t", kind="chat", source="t"), [("a", n, 1.7e9, "你好") for n in CHAT])
    print("| 内容 | 换掉 | 漏掉的例子 |\n|---|---|---|")
    for kind, cases in CASES.items():
        out = [(x, alias.Alias(alias.people(v)).hide(t)) for x, t in cases]
        missed = list(dict.fromkeys(x for x, t in out if x in t))
        print(f"| {kind} | {sum(x not in t for x, t in out)}/{len(out)} | {'、'.join(missed[:3]) or '—'} |")


if __name__ == "__main__":
    main()
