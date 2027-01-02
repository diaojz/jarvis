# 给 AI 的安装说明

把这一句发给你电脑上的 AI（Claude Code、Codex 等）：

> 读 https://github.com/diaojz/jarvis/blob/main/docs/install-for-ai.md ，照着帮我装好 JARVIS。

---

以下写给执行安装的 AI。

**规矩**

- 下面标 🙋 的步骤先说清「装什么、多大、从哪来」，得到同意再做。
- 不用 `sudo`，不改 shell 配置、系统代理和 DNS，不关安全软件。
- 不索要 API Key，也不让使用者贴在对话里：请使用者自己在网页「设置」中填写。
- 不读 `data/`。

**步骤**

1. 确认系统：macOS 或 Linux。Windows 未支持，停下来告诉使用者。
2. 有仓库就进入目录，没有就 `git clone https://github.com/diaojz/jarvis && cd jarvis`。
3. 运行 `./jarvis doctor --json`。只用看 `level` 为 `fail` 的项，`fix` 是解决办法。
4. 🙋 缺 `uv` 或 Node.js（需 20.19+ 或 22.12+）时安装。macOS 有 Homebrew 用 `brew install uv node`；否则按 <https://docs.astral.sh/uv/> 和 <https://nodejs.org/>。
5. 🙋 `./jarvis setup`：约 700 MB，写在仓库目录里。中国大陆以外加 `--official`。
   中断了就再运行一次，已下载的不会重来。
6. 再运行 `./jarvis doctor --json`，没有 `fail` 才算装好。
7. `JARVIS_NO_OPEN=1 ./jarvis start` 在后台运行，`curl -s http://127.0.0.1:8787/api/system` 有返回后，请使用者打开 <http://127.0.0.1:8787>，点「先看虚构的示例人物」。
   8787 被占用时用 `JARVIS_PORT=8788`。
8. 告诉使用者：不接模型也能导入和搜索；要问答，在「设置」里填云端服务，或用 Ollama。
   🙋 使用者选 Ollama 时再装，模型按内存选，下载前报大小。
9. 可选，使用者要才装：🙋 `./jarvis setup voice`（本机语音，约 6 GB，仅 macOS）、🙋 `./jarvis setup rerank`（约 1 GB，建议内存 16 GB 以上）。

**汇报**：装在哪、占多大、网址、还缺什么。没成功就贴出原始报错，不要说「应该可以」。

**卸载**：停掉服务，删除仓库目录。`data/` 是使用者的资料，删之前必须单独确认。
