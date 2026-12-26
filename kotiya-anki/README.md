# kotiya-anki

kotiya 网站学习页的 Anki 网页端（独立版本号 3.0），基于官方 Anki 26.11 Rust 核心（`anki_wasm.wasm`）与官方 Anki 桌面版（Qt6）风格网页界面移植，支持离线运行、完整 `.colpkg` 云同步与常用 Anki 桌面插件转换导入。

## 核心能力
- **官方 Anki 引擎（WASM）**：完整 FSRS-6（21 参数公式、预设/单牌组期望保留率、「帮我决定」最佳保留率计算、内置后台 Web Worker 单线程 FSRS-6 参数拟合优化器 + 官方引擎 Log Loss/RMSE 校验与健康检查、更改时重排程、FSRS 模拟器；无需 `COOP/COEP` 响应头，不卡界面且不触发单线程 WASM 崩溃，也兼容导入桌面/手机端优化后的 `.colpkg`）、学习步、每日上限、关联卡搁置、分层牌组树（`::`）、筛选牌组、自定义学习、模板渲染（支持笔记类型 CSS 隔离注入、卡片模板 `<script>` 执行、完形填空 / 输入对比 / 提示 / 媒体）、卡片浏览器（全套 Anki 搜索语法与常用批量操作）、基础统计图表与 84 天热力图、检查数据库/媒体/空卡。
- **官方桌面版风格与移动自适应界面**：顶部居中工具栏（牌组 / 添加 / 浏览 / 统计 / 同步）、牌组表格与概览页、刷卡区底部控制栏（编辑 / 默认两键评分可切四键 / 右下角「更多 ▾」白板与 7 色旗标）、手势与快捷键、笔记编辑器、轻量矩形图片遮挡制卡（非官方原生 SVG Image Occlusion 格式）、完整牌组选项与 FSRS 面板、基础模板查看与编辑、`.apkg` / `.colpkg` / `.txt` / `.csv` 导入导出。
- **桌面插件兼容与自动转换（浏览器沙盒版）**：支持导入 `.ankiaddon` / `.zip` / `.py`；AST 转换器自动适配常见桌面 API，运行在 Pyodide + 真实 `pylib/anki` + `aqt.gui_hooks` + 常用标准 `PyQt6/PyQt5` 弹窗控件网页替身之上（受浏览器沙盒限制，不支持外部进程、原生 C/C++ 扩展或全部编辑器/浏览器 UI 钩子）。
- **持久化与完整云同步**：IndexedDB 持久化 SQLite 集合、媒体文件与插件，Service Worker 离线缓存；支持按账号隔离的 Supabase Storage `drive/anki/<账号名>.colpkg` + `.meta.json` 全量含媒体无损云同步（含上传/恢复前冲突预检与对比弹窗，自动兼容旧版 `.json` 备份恢复与旧 `kotiya-anki-v1` 迁移）。

## 致谢与许可
- 基于 Anki（`ankitects/anki`, AGPL-3.0-or-later）、AnkiDroid（`ankidroid/Anki-Android`, GPL-3.0-or-later）与 FSRS 算法。
- 本目录新增的 Rust/Python 派生与适配部分遵循 AGPL-3.0-or-later / GPL-3.0-or-later。

当前学习区版本见 `version.json`（模块缓存与 sw 同号，发版整套升）。
