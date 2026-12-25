# kotiya：单文件个人网站的构建与长期观测

*kotiya¹（通讯作者）*
*¹ 守矢神社附属个人研究所*
*DOI: 10.2026/kotiya.kz.ci*

![站点预览](images/og.jpg)

**摘要**：针对「个人网站越做越臃肿」这一普遍问题，本研究提出单文件方案：全站仅一个 `index.html`，无前端框架，后端由 Supabase 提供数据存储。观测对象为作者本人（n=1），实验自 2026 年启动，暂无终止条件。研究现场：[kotiya.kz.ci](https://kotiya.kz.ci)。

**方法**：界面设档案、像素、个人终端、瑞士海报四种实验条件（档案为新人默认风格：先给结果（11 份档案·6 个实验+快捷入口）、编号引导、衬线出血大字、页脚巨字终章，实验卡片用极简 AI 生成图（单主体、大留白、深绿黑底配米黄金线）替代简笔画；5×8 无限循环档案阵列+拖拽惯性+FLIP 详情+解密扫描，设计语言源自 LBEILC/RhineLabUI，MIT，品牌与文案全为 kotiya；像素为大字背景板+模块化卡片；个人终端为方角警戒纹；瑞士海报为海报排版），顶栏 ◆ 与设置面板自由切换，老用户保留自选风格；档案风格下设置/关于/管理后台用居中终端模态与发丝线列表，其余风格用抽屉。深浅模式随系统变量自动调节（档案深色为绿调），背景图可由受试者自定义。像素风格首页锦鲤种群对光标刺激的趋避反应采用实时渲染观测，投食行为可计数，雪花落至屏幕底部堆积成层。

**结果**：锦鲤趋光性显著，快速甩动光标可致种群惊散（p < 0.05，目测）。留言板、学习区、网盘、计算器各模块运行稳定。安卓与 iOS 客户端完成同步部署，网页内容支持热更新，正式版数据见 [Releases](https://github.com/kotiyaNH/kotiya/releases)。

**版本**（截至 2026-12-25）：网页 26.1.2.335、学习区 2026-12-26.1（模块缓存 v24）、主 App 正式版 iOS v1.10.18 / 安卓 v1.10.17。

**版本体系说明**：三套编号互不从属。网页为 `年份后两位.大版本.小版本.总更新次数`（如 26.1.2.335，每次上线总号 +1）；学习区为 `日期.当日序号`（如 2026-12-26.1，模块缓存另有 v 号）；主 App 为语义化 `v主.次.补丁`，双端版本号与构建号同步递增。App 不内置网页，启动时联网检查网页新版并弹窗提示更新，校验通过才替换缓存。

**分页**：MC 音乐工坊宣传页单独分页 [kotiya.kz.ci/mc](https://kotiya.kz.ci/mc/)（仓库 `mc/index.html`，黑底两色纪律极简大字五屏（首屏先给结果、拖动证明音符→塔、编号引导、页脚巨字终章），与宣传视频同风格，logo 内嵌自包含）。

**讨论**：本研究未解决任何实际问题。但数据表明，一个人慢慢改一个网站，本身就是目的。

## 实验材料（目录职责）

| 路径 | 职责 |
| --- | --- |
| `index.html` | 全站单文件：结构、样式、逻辑、四套风格（档案默认/像素/个人终端/瑞士海报）、留言板/网盘/计算器/设置与管理后台 |
| `page-manifest.json` | 网页版本清单（version/sha256/bytes），App 热更新校验依据，由 `tools/` 脚本生成 |
| `manifest.webmanifest` | PWA 清单 |
| `_headers` | 部署响应头：CSP、安全头与分路径缓存策略 |
| `images/` | 站点图片：默认背景、图标、OG 图、头像背景（授权范围见文末） |
| `kotiya-anki/` | 学习区子项目：Anki 兼容复习（Pyodide/WASM/FSRS），独立版本与缓存 |
| `android/` | 安卓主 App（WebView 套壳+热更新），构建见 `android/README.md` |
| `ios/` | iOS 主 App（SwiftUI+WKWebView 套壳+热更新），构建见 `ios/README.md` |
| `tools/` | 维护脚本，如 `update-page-manifest.py`（改网页后重算清单） |
| `.github/workflows/` | CI：安卓 APK（GitHub ubuntu）、iOS IPA（Groundbox macOS）、Groundbox 试跑 |

## 复现方法（部署说明）

**网页**：任意静态托管即可。仓库根目录整体发布（`index.html`、`images/`、`kotiya-anki/`、`manifest.webmanifest`、`page-manifest.json`），并确保 `_headers` 生效（Cloudflare Pages 原生支持；其他平台需等价配置 CSP 与缓存头：`index.html` 不缓存、图片长缓存、学习区 wasm/zip 中缓存）。本地预览：`python3 -m http.server` 后访问根路径。

**后端（Supabase）**：前端直连 Supabase REST/Storage，仅使用 publishable key，安全性依赖 RLS 与 Storage policy，不在前端放高权限密钥。复现需自建项目并配置：表 `guestbook`（留言）、`site_config`（公告等站点配置）、`scheduled_announcements`（定时公告，pg_cron 每分钟发布）、`user_permissions`（权限），及 RPC；Storage bucket `drive`（网盘，私有，登录后按用户目录读写）与 `assets`（头像、开屏视频 gate-v4.mp4 默认/ gate-v3.mp4 旧版可选，后台可上传替换，配置 site_config.gate_video）。原则：匿名仅可读公开内容，写入须登录，管理员写操作按邮箱白名单 policy 放行。表结构与 policy 细节以线上项目为准，本文不列具体账号与密钥。

**双端构建**：安卓走 GitHub Actions `build-apk.yml`（ubuntu + JDK 17 + Gradle，产出未签名 APK，发布前本地固定签名）；iOS 走 `build-ipa.yml`，runner 为 Groundbox `groundbox-macos-6vcpu`（XcodeGen 生成工程，未签名 IPA，侧载重签），GitHub macOS/Codemagic 为兜底。改网页只热更新，不重打包 App；改原生壳才双端同步升版构建。

**反馈**：问题与建议请走 [Issues](https://github.com/kotiyaNH/kotiya/issues)，附版本号与截图更佳。

**基金项目**：无。经费自筹
**伦理声明**：实验全程无锦鲤受到伤害，投食为自愿行为。
**利益冲突**：作者与锦鲤存在长期情感关系，特此声明。
**数据可用性**：代码 GPL-2.0 公开，欢迎复现，复现失败请先检查是不是没喂鱼。
**转场素材版权**：页面切换动画使用 [NopiA](https://nopia31.booth.pm/items/9211336)《アニメ風手書きエフェクト素材集[トランジション]》免费版 Transition_001 Preset 01（黄色版），素材著作权归 NopiA；本站按其使用条款嵌入页面转场并署名，不在 GPL-2.0 授权范围内，禁止再分发、转售或以可单独下载素材的形式提供。

**许可证边界**：本仓库**代码**以 GPL-2.0 授权；`images/` 中的图片、图标、背景及涉及二创元素的素材（如守矢神社、东风谷早苗相关形象）**不在 GPL-2.0 授权范围内**，复现时请替换为自有素材，勿直接商用或再分发。

**关键词**：档案阵列；锦鲤；单文件；n=1；长期主义；东风谷早苗

<!-- deploy .249 -->

<!-- deploy .250 -->

<!-- deploy .252 -->

<!-- deploy 26.1.0.259 -->

<!-- deploy 26.1.0.260 -->

<!-- deploy 26.1.0.261 -->

<!-- deploy 26.1.1.262 -->

<!-- deploy 26.1.1.263 -->

<!-- deploy 26.1.1.264 -->

<!-- deploy 26.1.1.265 -->

<!-- deploy 26.1.1.266 -->

<!-- deploy 26.1.1.267 -->

<!-- deploy 26.1.2.268 -->

<!-- deploy 26.1.2.269 -->

<!-- deploy 26.1.2.270 -->

<!-- deploy 26.1.2.271 -->

<!-- deploy 26.1.2.272 -->

<!-- deploy 26.1.2.273 -->

<!-- deploy 26.1.2.274 -->

<!-- deploy 26.1.2.275 -->

<!-- deploy 26.1.2.276 -->

<!-- deploy 26.1.2.277 -->

<!-- deploy 26.1.2.278 -->

<!-- deploy 26.1.2.282 -->

<!-- deploy 26.1.2.283 -->

<!-- deploy 26.1.2.284 -->

<!-- deploy 26.1.2.285 -->

<!-- deploy 26.1.2.286 -->

<!-- deploy 26.1.2.287 -->

<!-- deploy 26.1.2.288 -->

<!-- deploy 26.1.2.289 -->

<!-- deploy 26.1.2.290 -->

<!-- deploy 26.1.2.292 -->

<!-- deploy 26.1.2.294 -->


<!-- deploy 26.1.2.297 -->

<!-- deploy 26.1.2.297b -->

<!-- deploy 26.1.2.300 -->

<!-- deploy 26.1.2.300 -->

<!-- deploy 26.1.2.300 -->

<!-- deploy: 26.1.2.324 -->
<!-- deploy 26.1.2.324 -->

<!-- deploy 26.1.2.325 -->

<!-- deploy: 26.1.2.326 -->

<!-- deploy: 26.1.2.335 immersive-remaining live -->
