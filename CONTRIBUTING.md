# 参与贡献

## 开始之前

- 小修小补直接提 PR；新功能先开 Issue 说清「谁在什么情况下需要」。这个项目优先把「问得到、有原话、不外泄」做稳，功能会收得比较紧。
- 安全问题走 [SECURITY.md](SECURITY.md)，不要公开提。

## 搭环境

```bash
./jarvis setup          # 不在中国大陆的加 --official
./jarvis doctor
JARVIS_DATA=$(mktemp -d) JARVIS_PORT=8788 ./jarvis start    # 用临时目录开发，不碰自己的 data/
```

## 提交前

```bash
.venv/bin/python -m pytest -q
(cd web && npx tsc --noEmit && npm test)
.venv/bin/python scripts/smoke.py --rounds 1     # 改了导入、检索、备份、模型调用时
.venv/bin/python scripts/eval.py --model <本机模型>   # 改了提示词或检索时，和改之前对比
```

## 不能破的规矩

1. 仓库里不出现真实的人、聊天、号码、密钥和私人服务地址。截图和用例只用虚构人物「城北」。
2. 服务只监听本机回环。
3. 「只留本机」的内容只交给 `private=True` 的本机模型；每次模型调用都传 `v=v`，隐名靠它。
4. 联网那一步只能拿到过滤后的搜索词。
5. AI 写的话不能成为关于使用者的事实。
6. 旧的 `.jarvis` 备份必须一直能恢复；新增数据表要登记到 `server/archive.py` 的 `TABLES`。

细节见 [AGENTS.md](AGENTS.md)，它同时也是给 AI 编程工具看的说明。

提交信息用中文，一个提交只做一件事。贡献的代码按 [MIT](LICENSE) 授权。
