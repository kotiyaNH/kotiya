# kotiya-anki 交接文档（v3.0 → 下一阶段精准施工指南）

> 本文档面向新开对话接手的 AI：看完即可直接定位代码开工，无需重新全仓扫描。请严格遵守目录边界与第 3、4、5 节范围约束。

---

## 1. 当前状态与关键文件地图

当前 `kotiya-anki/`（独立版本 3.0）已完成官方 Anki 26.11 Rust 核心 WASM 移植、AnkiDroid 风格网页界面、桌面 Python 插件兼容层，并与主站 `index.html#/study`（开屏视频门 `#videoGate` + 5×5 图案锁 `#patternLock` 画 X 两笔解锁）完成实测对接。

### 已跑通的核心功能
- **WASM 核心与本地持久化**：SQLite 牌库（`/data/collection.anki2`）与媒体库（`/data/collection.media`）运行在内存 + IndexedDB（`kotiya-anki-vfs`）虚拟文件系统上；支持 FSRS-6（21 参数公式、参数拟合 `compute_fsrs_params`、评估 `evaluate_params`）、分层牌组树（`::`）、筛选牌组、自定义学习、撤销/重做、数据库/媒体/空卡检查、`.apkg` / `.colpkg` / `.csv` / `.txt` 导入导出。
- **刷卡与制卡 UI**：默认两键评分（重来 Again / 良好 Good，可切四键）、高考日语 2027 一键预设、自动 `ja-JP` 朗读、左右滑手势评分、键盘快捷键、「更多功能」折叠区（白板、7 色旗标、星标、搁置/暂停、重设到期日、卡片统计）、完形填空与输入对比（`type` / `hint` 过滤器）、轻量矩形图片遮挡制卡、卡片浏览器（全套 Anki 搜索语法 + 批量操作）、基础统计图表 + 84 天热力图、旧版 `localStorage['kotiya-anki-v1']` 首次启动自动迁移。
- **桌面插件导入与运行**：按需加载 Pyodide `0.26.4` + 真实 `pylib/anki`（与 JS 共用同一个 WASM backend handle）+ 174 个 `aqt.gui_hooks` 定义 + 常用 `PyQt6/PyQt5` 控件网页弹窗映射 + `addon_converter.py` AST 自动转换器，支持导入 `.ankiaddon` / `.zip` / `.py` 并持久化至 `/addons21`。

### 关键文件地图（均位于 `kotiya-anki/` 下）
| 文件 | 行数 / 体积 | 核心职责与关键坐标 |
| :--- | :--- | :--- |
| `kotiya-anki.js` | 151 行 | 统一入口加载器。检测或用 `MutationObserver`（L136–143）等待主站 `#studyEntry` 解锁移除 `hidden`（或独立页 `#kotiyaAnkiStandalone`），按序加载 CSS 与 4 个核心 JS 模块并启动 `window.__kotiyaAnkiApp`。 |
| `anki-ui.js` | 2,220 行 | 前端主应用 `KotiyaAnkiApp`。初始化与迁移（L109–268）、高考预设（L270–307）、`window.AnkiDroidJS`（L309–331）、刷卡与模板节点拼装（L368–548, L831–1055）、牌组树（L695–828）、制卡与简易图片遮挡（L1093–1332）、浏览器（L1335–1484）、统计（L1487–1580）、插件页（L1583–1692）、牌组选项/偏好/维护（L1695–1879）、导入导出与云同步（L1882–1993）、各类弹窗（L1996–2216）。 |
| `styles.css` | ~12.6 KB | 独立作用域样式（`.ka-root` / `.ka-modal-*`），支持 `auto`（跟随系统）/ `light` / `dark` 主题及桌面侧栏/手机底栏响应式；含覆盖主站全局 `input { width: 100% !important }` 的防拉伸补丁（L240–255）。 |
| `anki-backend.js` | 436 行 | 零依赖动态 Protobuf 编解码器（L16–285）+ WASM RPC 客户端 `KotiyaAnkiBackend`（`call(methodName, reqObj)` 在 L388–399，`openCollection` L401–410，`closeCollection` L412–417）。 |
| `anki-schema.json` | ~130 KB | 从官方 `descriptors.bin` 与 `_backend_generated.py` 提取的 Protobuf 消息定义与 223 个后端 RPC 方法签名映射表。 |
| `wasi-vfs.js` | 758 行 | WASI preview1 系统调用实现 + IndexedDB（库名 `kotiya-anki-vfs`，表名 `files`）持久化虚拟文件系统，预挂载 `/data`、`/tmp`、`/addons21`（L104–116），自动跳过 `/tmp*` 和 `*.lock` 持久化（L204–214）。 |
| `anki_wasm.wasm` | ~8.14 MB | 官方 Anki 26.11 `rslib` 编译的 `wasm32-wasip1` 核心二进制（gzip 约 2.8 MB）。 |
| `pyodide-host.js` | 614 行 | Python 插件宿主 `KotiyaPyodideHost`：挂载 `__kotiyaAnkiWasmBridge` / `__kotiyaQtBridge`（L31–108）、Qt JSON 控件树转 DOM 弹窗（L132–385）、`/addons21` 与 Pyodide FS 双向同步（L387–437）、插件导入/启停/配置/钩子分发（L474–606）。 |
| `pylib-anki.zip` | ~418 KB | 打包的真实 `pylib/anki`、`*_pb2.py`、纯 Python `google.protobuf`、`aqt` / `PyQt6` / `PyQt5` 网页替身与 `addon_converter.py`。 |
| `sw.js` & `index.html` | 64 行 / 20 行 | 离线缓存 Service Worker（`kotiya-anki-offline-v21`）与无需解锁门的独立调试入口页。 |

---

## 2. 已自查出的 2 个小缺口（精确坐标与改法）

### 缺口 1：卡片笔记类型的 `rendered.css` 未真正注入，且卡片模板内 `<script>` 不执行
- **精确位置**：`kotiya-anki/anki-ui.js` 第 **869–890 行**（位于 `_renderStudyView` 方法内，重点看 **L880–889**）。
- **问题原因**：
  1. 第 880–884 行虽然判断了 `if (rendered.css)`，但第 882 行写死成了空占位 `st.textContent = ".ka-card-stage .card-content { }";`，没有把 `rendered.css` 放进去，也没有做 CSS 作用域隔离（官方卡片模板常含 `.card`、`body`、`img` 等宽泛选择器，直接裸插全局可能污染主站或被主站样式干扰）。
  2. 第 888 行使用 `inner.innerHTML = html || "(空白卡片)"` 渲染题面/答案；浏览器对 `innerHTML` 插入的 `<script>` 标签默认不执行，导致带交互脚本的共享牌组（如日语辞书折叠例句、点击显示假名脚本）失效。
- **建议改法**：
  1. **样式隔离与暗色类名兼容**：优先考虑在卡片舞台使用 Shadow DOM（或把 `rendered.css` 中的顶层选择器安全作用域化到卡片容器内，同时确保 `.ka-type-box`、`.ka-type-diff`、`.ka-sound-btn`、`.ka-io-stage`/`.ka-io-box` 的样式在容器内可用，并给卡片内层加上 `.card` 及暗色模式下的 `.nightMode.night_mode` 类名，以兼容官方 Anki 模板 CSS）。
  2. **激活模板 `<script>`**：将卡片 HTML 挂载进容器后，遍历其中的 `<script>` 节点，用 `document.createElement("script")` 复制属性与脚本内容并替换原节点使其按序执行（外层加异常保护避免坏模板脚本中断刷卡流程，同时确认 `.ka-type-box` 输入监听、`.ka-sound-btn` 点击发音和 `window.AnkiDroidJS` 调用不受影响）。

### 缺口 2：`syncCloudUp` 调用 `get_note` 时传错了参数字段名
- **精确位置**：`kotiya-anki/anki-ui.js` 第 **1953 行**（位于 `syncCloudUp` 方法 L1944–1976 内）。
- **问题原因**：第 1953 行写成了 `var n = self.backend.call("get_note", { id: c.noteId });`。而在 `anki-schema.json` 中，`get_note` 的请求类型 `anki.notes.NoteId` 字段名为 **`nid`**（同文件 L401、L566、L1060、L2096 均正确传了 `{ nid: ... }`）。`anki-backend.js` 编码时会静默跳过未知属性 `id`，发出 `nid = 0`，导致后端查询失败或报错。
- **建议改法**：将 `{ id: c.noteId }` 修正为 `{ nid: c.noteId }`（无论是否保留旧 JSON 同步回退分支都必须修正）。

---

## 3. 下一阶段唯一要做的任务

> **本轮只做以下两步 + 顺手修正 README 表述，做完验证通过即止。**

### 第一步：修复第 2 节列出的 2 个小缺口
- 修复 `anki-ui.js` L880–890 的 `rendered.css` 隔离注入与卡片模板 `<script>` 执行；
- 修复 `anki-ui.js` L1953 的 `get_note({ nid: c.noteId })` 参数名。

### 第二步：将有损 JSON 云同步升级为完整 `.colpkg` 含媒体全量包同步
目前的 `syncCloudUp` / `syncCloudDown`（`anki-ui.js` L1944–1993）只同步前两个字段的扁平 JSON，会丢掉分层牌组结构、自定义笔记类型/多字段、媒体图片/音频、牌组预设及 `revlog` 复习历史。请直接复用 WASM 已跑通的 `export_collection_package`（参考 L1930–1935）和 `import_collection_package`（参考 L1890–1902）升级为 **`.colpkg` 全量无损云同步**：

1. **现有云端/网盘接口位置与调用方式**：
   - 常量位于 `anki-ui.js` **L16–18**：
     - 上传前缀：`SUPABASE_BASE = "https://zfiadjblxybzfgqmdsby.supabase.co/storage/v1/object/drive/anki/"`
     - 公开下载前缀：`SUPABASE_PUB = "https://zfiadjblxybzfgqmdsby.supabase.co/storage/v1/object/public/drive/anki/"`
     - 密钥：`SUPABASE_KEY = "sb_publishable_N9uKbceVZGmv79sWJAgISA_mEmyIrzm"`
   - 上传写法：`fetch(SUPABASE_BASE + <encodedPath>, { method: "POST", headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY, "Content-Type": "...", "x-upsert": "true" }, body: <Uint8Array|Blob|JSON> })`。
   - 下载写法：`fetch(SUPABASE_PUB + <encodedPath> + "?t=" + Date.now())`（必须加时间戳参数防缓存）。
   - UI 触发入口：顶栏 `☁ 云同步` 按钮（**L637–641**，可改为打开云同步状态/上传/恢复弹窗，避免单击直接盲覆盖）以及「选项」页同步按钮（**L1859–1860、L1876–1877**）。

2. **账号隔离方式**：
   - 从主站登录态读取当前账号：`JSON.parse(localStorage.getItem("kotiya-user") || "null")`（结构为 `{ name, email, token, refresh }`，未登录或无 `u.name` 时提示先在主站登录）。
   - 所有云端对象必须严格放在 `drive/anki/` 子目录下（切勿写到 `drive/` 根目录，否则会混入主站公共网盘文件列表），按 `encodeURIComponent(u.name)` 隔离：
     - 全量存档包：`drive/anki/<encodedName>.colpkg`（`application/octet-stream`）
     - 元数据清单：`drive/anki/<encodedName>.meta.json`（`application/json`）
   - **旧档向后兼容**：当用户执行云端恢复时，若云端尚不存在 `<encodedName>.colpkg`，则自动回退尝试拉取旧版 `drive/anki/<encodedName>.json` 并走 `_migrateLegacyCards` 导入。

3. **防止新旧存档互相覆盖的冲突处理思路**：
   - 每次上传 `.colpkg` 时，同步上传一份轻量 `<encodedName>.meta.json`，记录：`{ version: 3, updatedAt, deviceId, cardCount, noteCount, studiedToday, colpkgBytes }`，并在本地 `localStorage` 按账号记录上次成功同步的云端 `lastSyncedAt` 基线（如 `kotiya-anki-sync-meta:<u.name>`）。
   - **上传前冲突预检（防新设备空库/默认 20 张入门卡覆盖云端老存档）**：
     - 上传前先 `GET <encodedName>.meta.json?t=...`；
     - 若云端已有存档，且出现以下任一情况：① 本地尚无该账号的 `lastSyncedAt` 同步基线；② 云端 `updatedAt > 本地 lastSyncedAt`（说明另一台设备上传过新进度）；③ 本地总卡数少于云端总卡数——**严禁直接静默覆盖**，必须弹出对比确认框（展示本地 vs 云端的修改时间、总卡数/笔记数），让用户明确选择「仍用本地覆盖云端」或「改从云端下载到本地」。
   - **下载恢复前保护与完整替换闭环（防云端旧档冲掉本地未同步复习进度）**：
     - 下载恢复前先拉取 `meta.json`（若有）在弹窗或确认框中展示云端存档时间与卡数 vs 本地当前卡数，提醒全量恢复会替换当前本地牌库（并提供「先下载一份本地 `.colpkg` 备份」的便捷按钮或二次确认）。
     - 执行 `.colpkg` 全量恢复时的严格顺序：
       1. 先 `await this.backend.closeCollection(false)` 释放 SQLite 锁；
       2. 清空 VFS `/data/collection.media` 目录下的旧媒体文件，并对 `this.mediaBlobCache` 中旧的 `blob:` URL 调用 `URL.revokeObjectURL` 后 `clear()`；
       3. 调用 `this.backend.call("import_collection_package", { colPath: "/data/collection.anki2", backupPath: tmpPath, mediaFolder: "/data/collection.media", mediaDb: "/data/collection.media.db2" })`；
       4. 删除 `/tmp` 下的临时 `.colpkg` 释放内存，调用 `this.backend.openCollection()`，并立即 `await this.vfs.flush()` 持久化到 IndexedDB；
       5. 若 `this.pyHost && this.pyHost.py` 已初始化，同步重置/重连 `aqt.mw.col`；最后刷新 `currentDeckId`、队列与界面，更新本地 `lastSyncedAt`。

### 顺带备注：WASM 构建来源与 `README.md` 措辞修正
- **WASM 构建说明**：`anki_wasm.wasm` 编译自官方 `ankitects/anki` 26.11 `rslib`（目标 `wasm32-wasip1`，LTO `wasm-release`；裁剪了原生网络 HTTP/AnkiWeb sync，临时目录改指 `/tmp`，`anki_i18n` 仅保留 `en, zh-CN, zh-TW, ja`）。**注意：Rust 源码不在本 git 仓库内，本阶段所有需求通过现有 WASM 已导出的 RPC 在 JS 层即可 100% 完成，不需要也不要尝试重编 WASM。**
- **修正 `kotiya-anki/README.md` 夸大表述**：完成上述同步升级后，顺手把 `kotiya-anki/README.md` 改得实事求是——写明云同步为 `.colpkg` 全量含媒体包同步（兼容旧 JSON 恢复）；把「AnkiDroid 全功能界面」「桌面插件全面兼容」收实为准确的实际支持范围（例如注明图片遮挡目前为轻量矩形遮挡而非官方原生 IO 格式，Python 插件支持核心 `pylib/anki` 与常用标准 Qt 弹窗控件但受浏览器沙盒限制不支持外部进程/原生扩展/全部编辑器钩子）。

---

## 4. 明确暂不做的范围（防止下一轮跑偏）

以下方向**全部暂停**，下一轮对话**严禁擅自顺手扩展或重构**：
- **暂不做** 官方原生 Image Occlusion 格式重构（多形状 SVG、Hide One/Hide All 模式、单遮挡框独立子卡排期）；
- **暂不做** 多卡片模板增删、字段（Fields）增删改排序、新建/克隆笔记类型的完整模板管理器；
- **暂不做** MathJax / KaTeX 数学公式渲染接入；
- **暂不做** 统计页其余官方图表扩展与 FSRS 复习量模拟器（Simulator）；
- **暂不做** 卡片浏览器虚拟滚动、表头排序、左侧分类树、批量标签及 CSV 导入导出字段映射向导；
- **暂不做** 编辑器/浏览器/牌组页的其余插件 UI 钩子、`pycmd()` 消息桥、`QShortcut` 全局键盘绑定或在线插件代码下载。

---

## 5. 关键避坑与红线

1. **红线：绝对禁止触碰 `kotiya-anki/` 以外的任何文件**
   - 严禁修改仓库根目录 `index.html`、`_headers`、`manifest.webmanifest`、`ios/`、`android/` 等主站与其他子项目文件。所有改动必须 100% 收敛在 `kotiya-anki/` 目录内。
2. **红线：保留既有产品与 UI 规范**
   - 刷卡默认 **两键评分（重来 `ease=1` / 良好 `ease=3`）**；刷卡主区域保持干净，白板/旗标/编辑/暂停等次要控件必须留在「更多功能」折叠区内；
   - 默认高考日语预设参数不变（FSRS-6、期望保留率 90%、每日新卡 12、学习步 10m、最大间隔 90 天）；
   - 深浅色默认跟随系统并支持手动切换，兼顾手机/平板/桌面自适应；若有明显 UI 视觉改动，先截图给用户确认再 `git push`。
3. **避坑：主站全局 CSS `!important` 污染防护不可删**
   - 主站 `index.html` 注入了全局 `<style>input,textarea{width:100%!important}</style>`。`kotiya-anki/styles.css`（L240–255）中对 `.ka-root input[type="checkbox"]`、`radio`、`range` 的 `width: auto !important`（以及弹窗挂在 `document.body` 下的 `#kotiyaAnkiQtModals` 内的表单控件样式）绝对不能删；若在挂到 `document.body` 的弹窗（`.ka-modal-card` 不在 `.ka-root` 子树内！）里使用 `checkbox` / `radio`，务必确认弹窗选择器同样带有 `width: auto !important` 防拉伸！
4. **避坑：SQLite `.lock` 锁文件与 VFS 内存释放**
   - `wasi-vfs.js`（L204–214）故意不把 `/tmp*` 和 `*.lock` 写入 IndexedDB，且 `anki-ui.js` 启动时（L141）会删除 `/data/collection.anki2.lock`——切勿改动，否则页面刷新后重开库会报 `CollectionAlreadyOpen`。
   - 调用 `export_collection_package` 或 `import_collection_package` 在 `/tmp/*.colpkg` 生成临时大文件后，用完务必 `this.vfs.deletePath(tmpPath)`，否则大字节数组会一直占着内存。
   - 调用 `import_collection_package` 前后必须严格遵守 `closeCollection(false)` → 清理旧媒体 → 导入 → `openCollection()` → `await vfs.flush()` 顺序。
5. **避坑：动态 Protobuf 编解码器对拼写错误「静默忽略」**
   - `anki-backend.js` 的 `encodeMsg`（L203–226）遇到 `anki-schema.json` 里不存在的字段名会直接跳过且**不抛错**（发送默认值 `0` 或 `""`）。写任何 `backend.call(...)` 参数前，必须核对 `anki-schema.json` 里该 method 输入 message 的真实字段名（`f.j` camelCase 或 `f.name` snake_case）以及 `oneof` 包装层级。
6. **避坑：WASM 内存扩容后 `ArrayBuffer` 失效 & Service Worker 缓存**
   - 任何 WASM 调用都可能触发 `memory.grow` 导致旧 `Uint8Array` 视图失效，读写 WASM 内存必须每次调用 `backend._mem()`，不可跨调用缓存视图。
   - `sw.js` 对 `.js`/`.css` 为网络优先（断网回退缓存），若调整了缓存文件列表，记得同步递增 `sw.js` 中的 `CACHE_NAME`。

---

## 6. 学习区发版同步点（.21 起，2026-12-22）

每次学习区发版必须同批同步以下各处，漏一处就会旧模块蒙混或更新提示打转：

1. `kotiya-anki/version.json`：`version` 升号（如 `2026-12-22.21`）+ `updatedAt` + `changelog`。
2. `kotiya-anki/anki-ui.js` 顶部 `STUDY_VERSION`：与 version.json 完全一致。
3. `kotiya-anki/sw.js`：`CACHE_NAME` 的 `kotiya-anki-offline-vNN` 升号。
4. 主站 `index.html` 学习区模块段：`MODULE_CACHE` 的 `kotiya-study-module-vNN` 两处（模块段 + 设置删除段）与 sw.js 同号升。
5. 主站 `index.html` 的 `FILES` 清单：任一模块文件改动后，用脚本按实际文件重算该文件的 `size` 与 `sha256` 同步（`checkModule` 顺序校验大小+哈希，`crypto.subtle` 不可用时回退只比大小；下载时同样校验后才入缓存）。
6. 主站 `index.html` meta `kotiya-page` 补丁号 +1、`kotiya-changelog` 一句话。

注：纯静态站无构建步骤，清单无法自动生成；哈希清单靠发版脚本重算 + 自查核对（脚本解析 FILES 与实际文件比 size/sha256）。
