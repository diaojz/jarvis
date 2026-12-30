# AGENTS.md

## 项目定位

JARVIS 是一个本地优先的个人记忆与数字分身智能体：Python（FastAPI + SQLite + usearch + fastembed）后端配合 TypeScript（Vite + Three.js + MediaPipe）前端，所有个人数据默认落盘在 `data/`，服务仅监听 `127.0.0.1`。

## 目录约定

- `server/`：后端全部模块（`app.py` 入口、`brain.py` 模型调用、`alias.py` 发往云端前隐名、`grow.py` 对话长成记忆与光脉、`evolve.py` 空闲整理与封存预测、`future.py` 与 `fog.py` 2030 对话、`glow.py` 星球亮度依据、`store.py` 检索与存储、`ingest.py` 导入队列、`handoff.py` 交给 AI 的导入说明与接口、`parsers.py` 解析器、`media.py` 语音与视觉、`tts.py` 本机真人声、`pack.py` 加密包、`backup.py` 自动备份、`archive.py` 开放格式导出、`config.py` 配置与路径）。
- `web/`：前端 Vite + TypeScript 源码在 `web/src/`，构建产物在 `web/dist/`（已忽略，不入库）。
- `data/`、`models/`、`.build/`、`web/public/mp/`：运行时数据、本地模型与构建日志，全部在 `.gitignore` 中，禁止提交。
- `web/demo/`：在线体验版的虚构数据 `data.json` 和导出脚本 `export.py`；构建产物在 `web/dist-demo/`（不入库）。
- `tests/`：pytest 测试目录。

## 常用命令

```bash
# 安装依赖、下载模型并构建前端
./jarvis setup

# 启动本地服务（默认 127.0.0.1:8787）
./jarvis start

# 仅构建前端与类型检查
(cd web && npm run build)

# 前端单元测试
(cd web && npm test)

# 后端语法与测试检查
.venv/bin/python -m py_compile server/*.py
.venv/bin/python -m pytest
```

## 开发与安全规范

- **隐私边界**：禁止向公开仓库提交真实密钥、私人中转站域名、个人数据或 `data/settings.json`。
- **本地安全**：`server/app.py` 仅监听本机回环并校验 Host/Origin，不得放宽为对外监听或通配 CORS。
- **联网搜索**：联网步骤只能收到 `brain.py` 中 `public_queries` 过滤后的搜索词，不得传入记忆原文；汇总作答步骤不得带工具，防止网页内容诱导外泄。
- **模型调用**：每个 `brain.stream` / `brain.complete` 都要传 `v=v`（云端隐名靠它，`tests/test_alias.py` 会查）。
- **备份与导出**：新增数据表必须登记到 `archive.py` 的 `TABLES`，否则导出会漏（`tests/test_archive.py` 会查）；`.jarvis` 旧包必须一直能恢复；备份密码不得落盘或进日志，新备份核对通过之前不得删旧的。
- **原件**：任意文件只经 `/docs/{doc}/file` 强制下载，页面内打开仅限 `parsers.MEDIA` 里的后缀。
- **只留本机**：`tier=local` / `private=1` 的内容只能交给 `private=True` 的本机模型；由它产生的问题、回答、推断、光脉同样要标为只留本机。
- **记忆只收原话**：AI 写的话不能成为关于使用者的事实；从对话收进记忆的必须是使用者原话，由代码逐字校验。推断单独存表，使用者认可后才影响回答，且不冒充记忆。
- **危险的话**：流露自伤或危险的内容不收成记忆，不拿来整理或预测。
- **后台整理**：`evolve` 默认关闭，每天最多 6 次模型调用（含封存预测），先计数再调用。
- **前端样式**：修改 `web/src/` 后用 `cd web && npx tsc --noEmit` 校验类型。本机若有服务正在使用 `web/dist/`，`npm run build` 会直接更新它的页面；只想试打包时用 `npx vite build --outDir <临时目录>`。

## 名字与在线体验版

| 名字 | 指什么 | 在哪改 |
|---|---|---|
| 刁爷 | 光点聚成的人形 | `web/src/figure.ts` 的 `FIGURE` 默认值 |
| 刁神 | 2030 年的你 | `web/src/figure.ts` 的 `FUTURE` 默认值 |
| 城北（聊天昵称「阿北」） | 虚构的演示人物 | `server/demo.py` 与 `web/demo/data.json`，两处要一致 |

- 个人自定名字写 `web/.env.local` 的 `VITE_FIGURE`、`VITE_FUTURE`，不入库，也不会进体验版。
- 改名后同步 README、`docs/visual-notes.md`，并用虚构人物重拍 `docs/home.png`、`docs/search.png`。
- 体验版（https://jarvis.chengbei.org ）只能用虚构数据，必须保留「人物与内容均为虚构」的标注。推送代码不会更新它，要运行 `gh workflow run demo.yml --ref main`，再打开网址核对。

## 任务进度（跨窗口续接）

- 开工先读根目录的 `PROGRESS.md`（若存在），再用 `git status`、`git log` 核对，从「当前位置」继续。
- 每完成一项、改变方案或准备中断前，立即更新它：当前位置、待办、已完成（附验证结果）、踩坑。
- 该文件仅限本地，已被 `.gitignore` 忽略，不得提交，也不要写入密钥或个人信息。
