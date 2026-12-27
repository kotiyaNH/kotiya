# 交接文档 · kotiya 个人网站

- 2026-12-27 网页 26.1.2.345 已上线：花屏真根因坐实——.338 间距批全局替换学习区缓存 v25→v26 时命中 NopiA 转场精灵图 base64 内恰好出现的 v25 子串，一字损坏（AFv256y8→AFv266y8），.338–.344 带病上线，解码后第6–13帧黄斜切被黑灰横纹撕裂、末格透明变黑噪点，与真机症状逐项对应；.339/.344 改 wipe/backdrop 均非病灶。本批恢复该字，精灵图 sha256 回到 d6fb8075…（.337 原版）；转场加 animationend+1500ms 看门狗+pageshow 清理且永不挡点击；删 body transform 强制重绘 hack；海报/终端玻璃全关规则提特异性压过 has-custom-bg 恒开规则，默认背景层不进海报/终端/档案；雪花 tick 加海报/终端门控。防回归门：批处理全局替换必须遮蔽 base64 段，替换后断言全部 data URI 可解码且哈希不变（除非有意换素材）。
- 2026-12-27 网页 26.1.2.344 已上线：开屏重做档案语言极简版——删黑色 K 几何标志/扫描环/欢迎面板/底部重复文案，中央衬线 kotiya. 大字逐字上浮+金点+金线生长，无文字描述版（kotiya 定：所有文字描述都去了）——删左上编号、删状态文案，只留中央大字+金点金线+进度细线，右上跳过纯文字无箭头（首看/重看不显示），总时长 21.92s→5.2s 可中断（首看/重看不可跳过规矩不变）；theme-color 跟随开屏底色（浅米黄/深纯黑，视频门恒黑）治顶部灰带；同批海报横线花屏根治：wipe 重复斜纹渐变改纯色+金边、海报/终端全关 backdrop-filter 并藏雪/鱼 canvas、切换期间藏背景模糊层、切换后强制重绘清瓦片撕裂，preflight 断言 wipe 无 repeating-gradient；同批网盘进不去根治：只登后台管理员时网盘认 admin 登录（权限仍服务端判定）、权限脚本未就绪自动等、隐私同意后等退场完再开网盘、修 .343 下载取消代码串位进登出函数（登出抛错清不掉登录态）并补全 downloadFile 取消状态。CSP 收窄核查不影响网盘（connect/img 均含 Supabase）。
- 2026-12-27 网页 26.1.2.343（已上线）：三路审查全修一批——浮层顶层判定统一（gate/boot 恒优先豁免 inert、confirm/kd/检索与普通浮层同一打开序栈、CSS 隐藏不算打开、toast/cookie 豁免锁、退场时长表菜单1000/抽屉560、深链 settings/about/calculator 等开屏结束再开、gatePresent 修 boot 判定）；未知 hash 保留没找到页回到首页可用；开屏 failed 迟到播起清除、停滞15s看门狗重连一次再放行不标 seen、seen 按视频文件名+账号分键换片老访客能看新片且不串号、PiP 后台系统暂停不算用户意图、error 回退走 auto、enter 统一 teardown、decide 超时用已到达结果、倒回看切后台不强制快进；网盘批量取消能停正在下的文件+失败汇总、下载状态数据层重渲染恢复取消态防重复、权限撤销 abort 在途传输、上传锁文件选择器；学习区取消 AbortError 全阶段、reader 停滞取消，升 2026-12-27.2/缓存 v28 全同步+FILES sha 更新；浮层入场统一 v343-pre 双 rAF（删 v340 死代码）、编号 MC↗/计算器05/大厅学习 v28、默认背景不漏档案纯黑米黄、玻璃 token 统一 blur16+reduced-transparency 终局实底、路由入场总预算≤.8s、关动画停锦鲤、间距补后台/搜索/抽屉/学习 ks、横屏安全区补齐、怀旧入场恢复、theme-color 开屏恒黑、404 读站内主题+对比度+安全区、学习区白块/变量漂移/蓝残留修、hover 双位移+触摸不粘滞、登录跨标签同步+过期 token 清理、滚动恢复只后退恢复、抽屉/计算器关闭恢复首页原位置；安全：CSP 删 unsafe-eval（自有代码零 eval，Pyodide 待真机验）+img-src 收窄、innerHTML 审计 51 处唯一缺口时间字段补 esc、删 Cloudflare 注入快照脚本、图片引用带 ?v=343、字体删重复 preload、HSTS、sitemap+robots、MC 页 OG 补齐+强调色跟随+安全区、删 og:video 大文件。未做：六图外链（需二进制浏览器上传+旧壳真机验）、CSS/JS 拆分、像素内容卡玻璃（怀旧决策项）。jsdom 17 项全过。
- 2026-12-27 网页 26.1.2.342 紧急修（按钮全点不了）：根因 .341 背景 inert 只听 overlay class + body childList，开屏动画 endBoot/检索弹窗只改 hidden 不触发解锁，boot 结束整页 inert 挂死所有按钮（jsdom 复现：boot 后/搜索关后 btnDead=true，菜单路径正常）。修：补听 archBoot/archSearchModal 的 hidden 变化、endBoot/startBoot 显式 syncOverlayLock、pointerdown 自愈兜底（无顶层弹窗却挂锁立刻解）、初始 sync 一次。jsdom 两套 harness 17 项全过（gate/boot/搜索/菜单/确认框/嵌套逐层/快速通道/自愈/重播）。教训：加背景锁必须枚举全部顶层元素的显隐信号（class/hidden/增删），且留自愈兜底，preflight 必跑「进站后按钮可点」用例。
- 2026-12-27 网页 26.1.2.341（已上线）：P0 清单四路并行审计汇总——开屏：PiP 内暂停算用户意图不顶回（定时器复查+后台不重武装）、静音重试出现「开声音」按钮（五处样式配套）、进度按正在播文件读写换片不串片、后台保存空数组回读校验不假成功；弹窗：统一层背景 inert+Tab 陷阱+回焦栈+closing 不算 open+网盘/链式断焦补聚焦、路由后焦点移交标题、公告条键盘可达、菜单 dialog 标注；网盘：上传可取消（取消后列表对账）、单文件下载按钮变取消、批量顺序队列可取消；学习区增量：旧缓存 copy-forward 复用未变更文件、下载逐文件复用、取消保留已校验部分断点续传，升版只下变更（约 447KB）；Anki A 期：评分/撤销/重做只刷新学习视图、菜单 document 监听单例防泄漏、浏览勾选不全表重建、更新不预删缓存，学习区升 2026-12-27.1/缓存 v27 全同步点；性能文本项：_headers 补 page-manifest/404 no-cache、MC 页 IO 无 JS 兜底+过渡收窄、六图补宽高。六图外链/default-bg 转 WebP 需二进制上传且旧 App 壳路径待真机，未做；转场图授权只可内嵌不外链。已批准推送上线。
- 2026-12-26 网页 26.1.2.340（已上线）：极致打磨四路审计汇总——编号真源统一（页眉以 KOTIYA_PAGES 为准、MC 菜单改 ↗ 不撞号）、页顶96/顶栏下划线与88%玻璃/子页背景透出等旧层压新层修复、后台 hover 不压编号、抽屉内距24、触摸目标44、金底对比度、横屏左右 safe-area、浮层 safe padding、公告条右内距、tags 不叠距、浮层双rAF时序、轮播屏外 inert、MC 页 IntersectionObserver 滚动入场+换色过渡、GPL 残留文案改 PolyForm。已批准推送上线。
- 2026-12-26 网页 26.1.2.339：真机多修一批——①风格切换花屏：wipe 层 inset:-20% -45%（190vw×140vh）+skewX 在 iOS 合成撕成横线黑黄花屏，改视口大小去 skew 用 translate3d、切换期藏雪/鱼 canvas、1800ms 看门狗防卡屏；②像素个人页：去 view+page 双层内边距、卡片同宽、gap 不叠 margin、涂鸦按钮 min-width220 溢出去掉手机整行、卡内编号 counter 不切边；③其他主题背景模糊恢复：背景层不再只限像素，终端/海报/档案显示同一模糊背景（滑杆值含 15%），主题色 85% 罩面保可读；④开屏下载优化：原 fetch 整包 40MB blob 才播，改直连 Range 流式边下边播、续播只下需要的段，preload metadata；⑤后台换开屏视频：保存加 on_conflict=key+return=representation 回读校验、空 token 明确报错、失败提示带状态码与响应；⑥工坊入口恢复：菜单第 10 项 MC 音乐工坊、档案快捷入口加 MC 工坊。README/manifest 配套同步。
- 2026-12-26 网页 26.1.2.338：间距体系（kotiya 批准预览）——4 倍数令牌 --sp1..--sp16、层级页边24/卡间16/卡内24/标题说明8/图标文字4、亲密性同组8异组16、真实视觉间距合并计算（页头叠加140px+收至96+safe、列表父子三层叠加解除、hover位移统一16）；档案层生效、怀旧三风格不动；学习区档案层同步升 2026-12-26.3/缓存v26与sw同号、FILES清单同步；MC页与404间距对齐；README/manifest配套同步。
- 2026-12-26 许可证变更：本项目改以 PolyForm Noncommercial 1.0.0（非商用）+ 排除 Anthropic 附加条款提供，见 LICENSE；此前以 GPL 取得的副本仍按 GPL 授权（适用时），第三方组件按各自许可证。

- 2026-12-26 网页 26.1.2.337：35项清单全修一批（kotiya 批准按清单全修，预览待批准上线）——动画：删旧 both!important/hover压死/2777收窄，浮层visibility退场、列表门控错峰、状态过渡、按压反馈、大厅新层入场、动画关闭守卫JS（animOff）、错峰补齐、箭头去重；页面：编号真源KOTIYA_PAGES统一菜单/顶栏/落地眉/大厅K码、抽屉中文编号行、大厅去终端英文、11档案指称与检索去重、伪页面正名、学习外壳标题、个人/后台内层、站内未找到+404.html+noscript、对外文案统一11档案6实验；逻辑：网盘取消恢复按钮、滚动恢复串页、抽屉滑动方向、学习权限收回踢出、开屏用户暂停不拉回、设置关于返回循环及30中低16项；配套：学习区去蓝关玻璃独立页档案化升2026-12-26.2/缓存v25与sw同号、OG/图标/maskable档案版、MC页分享栏色下载直达releases、双端壳旧色只改代码未构建、文档对齐。残留：离线SW单独一版真机验、网盘上传取消待定交互、Anki实例真停待teardown。
- 2026-12-26 网页 26.1.2.336：真机三修（kotiya 截图：上下仍黑带、终章压控件、开屏旧 ANALYSIS OS）——黑带根因三处不一致：档案深色 --paper/--pond 仍 #1a1a1a 与纯黑 theme-color 不一致、boot 渐变灰 #222/#1a1a1a、iOS Safari 动态改已有 theme-color 不重绘上下栏；修：--paper/--pond/nav/frost 全纯黑、boot 平色与 arch-paper 全同色、theme-color 浅/深 media 两条同色且每次变色删旧建新强制重绘、color-scheme 只报当前深浅、manifest theme/background 改纯黑。终章：竖屏移至 16% 高度右出血 72px 淡至 .06 不压阵列导航/计数，桌面/子页/菜单终章缩小淡化让位。开屏全文案新语言：kotiya. / 01-11 个人档案 / 先看结果再翻档案、正在打开档案、身份确认·kotiya、正在整理档案、可以进了、欢迎来到 kotiya.档案、11 份档案·6 个实验、跳过去 ENTER SYSTEM、橙点改金、跳过按钮安全区下移防裁；配套大厅页脚/检索/详情文案去旧终端英文。动画时序不动。
- 2026-12-26 网页 26.1.2.335：沉浸+剩余适配（kotiya 批准预览，档案唯一新风格、像素/终端/海报怀旧保留）——全页上下沉浸（html/body 底色随档案深纯黑/浅米黄与 theme-color 同步、开屏铺满 100lvh、安全区沿用既有 calc）；学习区内部 archive 浅/深两色去蓝去圆角（学习区升 2026-12-26.1、模块缓存 v24、styles.css 清单 size/sha 同步）、开屏文案衬线出血编号金线、boot 去旧语言、大厅阵列/详情/检索/toast、后台/网盘内部、浮层内部（隐私去绿去回弹）统一；编号 01-11 真递进；动画补齐（新适配区错峰入场/揭幕，backwards 释放，尊重减少动态）。
- 2026-12-26 网页 26.1.2.334：开屏视频画中画修复（kotiya 真机报：切后台不自动 PiP、回前台提示已进入却没窗口）——根因 iOS 在 visibilitychange(hidden) 程序化调 webkitSetPresentationMode 只改状态不出窗口，且 video 缺 autopictureinpicture 系统不会自动浮窗；修：删后台程序化 PiP 调用、video 加 autopictureinpicture 属性+autoPictureInPicture 属性交系统自动画中画（需系统「自动开始画中画」开）、回前台清假 PiP 状态拉回 inline 续播、MediaSession enterpictureinpicture 供 Chrome 自动 PiP、手动「画中画」按钮（用户手势）保留；配套原生：iOS project.yml 加 UIBackgroundModes audio（下次构建生效）、安卓 manifest supportsPictureInPicture+MainActivity onUserLeaveHint 按网页 setGatePlaying 标记进 PiP（下次构建生效），网页热更新先行。
- 2026-12-26 网页 26.1.2.333：配套全改新设计（kotiya 批准预览）——实验/详情/艺术展/关于/工具箱/学习/留言/个人/管理/设置十页统一编号引导、衬线大字出血、金色重音、页脚 kotiya. 终章；顶栏衬线斜体、菜单巨字编号；旧大块绿底/描边空心字清除，透明底+发丝线+金色方点，表单下划线聚焦金线；设置/登录/计算器/灯箱/更新/隐私/确认/公告/Cookie 浮层统一方角发丝线金色硬影；标题揭幕/编号左入/内容错峰/终章浮现动画补齐，播完释放，尊重减少动态。
- 2026-12-26 网页 26.1.2.332：实验卡片 AI 图换极简版（kotiya 批准预览，嫌上一版太繁杂）——六张单主体大留白两色（深绿黑底+米黄金线：锦鲤/手机/音符/书/齿轮/计算器），按卡片 3:2 以主体为中心裁切、640px JPEG 内嵌，卡片与详情页同步；六图约 47KB（旧版约 290KB），页面明显变轻。源图 ~/workspace/kotiya-site-ai-art-minimal/。

- 2026-12-26 网页 26.1.2.331：主站新设计上线（kotiya 批准预览）——最新获奖案例 6 点应用到主站：档案大厅先给结果（11 份档案·6 个实验+实验/学习区/工具箱快捷入口）、01/05 编号引导、kotiya 英式衬线斜体出血、页脚巨字终章、两色纪律；实验卡片简笔画线条画全部去掉，换 AI 生成图（六张统一黑绿金莫奈风：网站/主 App/MC 音乐塔/学习区灯笼街/管理台/计算器，640px JPEG 内嵌，源图 ~/workspace/kotiya-site-ai-art/）。MC 工坊卡版本口径同步 27.8.1。

- 2026-12-26 网页 26.1.2.330：MC 宣传页 v2（kotiya 批准预览上线）——应用最新获奖案例调查 6 点（报告 ~/workspace/research_notes/web-design-20261226/report.md，Lightpanda 抓 18 页）：首屏先给结果（47,567 音符·已成塔+下载提前露头）、02 屏拖动证明（重绘音符卷帘→塔块阶梯，指针/键盘可拖，不糊截图）、每屏 01/05 编号引导、大字出血边、页脚巨字压底终章（旋律线拉直+Logo+kotiya.kz.ci/mc+github 下载）、两色纪律（米黄默认白/红可切，线条≤5%/方块≤10%）。生成器 ~/workspace/mc-promo-page/build_page.py 已改（proof 生成+拖动 JS），页面约 70KB 零位图；主站入口文案/README 同步。

- 2026-12-25 网页 26.1.2.329：MC 宣传页矢量模糊修复——根因回声半透明细描边偏移读成重影、整块 rotate+入场动画 fill:both 让 iOS 把大 SVG 当低清纹理、logo 描摹 eps=1.1 切平曲线；修：回声改实心硬影（偏移 64、去描边）、倾角烘进 SVG 坐标元素不 rotate、动画 fill 改 backwards 播完释放图层、logo 描摹 eps=0.7、.vec 高度 1em+geometricPrecision。页面 54KB。放大对比 ~/workspace/your_files/mc-promo-vector-zoom-compare.png。

- 2026-12-25 网页 26.1.2.328：MC 宣传页全矢量化——幻想万华 logo PNG 描摹为 SVG 路径（evenodd 切洞、保原图形，独立文件 ~/workspace/mc-promo-page/fantasy-wanhua-logo.svg），大字标题转字体轮廓路径（中文 Noto Serif CJK SC、拉丁 Liberation Serif，生成器 ~/workspace/mc-promo-page/vectorize.py+build_page.py）；强调色可切换：默认米黄、右上圆点或 ?accent=cream/white/red 换白/红（红色保留为选项，localStorage 记选择），logo 图形/方块/标点/下划线随强调色、字标随主色。页面 37.7KB 无位图。

- 2026-12-25 网页 26.1.2.327：MC 音乐工坊宣传页单独分页上线 https://kotiya.kz.ci/mc/（仓库 `mc/index.html`，黑底米黄/红/黑白四色、英式衬线极简大字五屏：一台手机→47,567 音符→G#m9→94×94/246/23,047 块→下载地址+幻想万华标识，logo base64 内嵌自包含，手机/桌面适配；源 ~/workspace/mc-promo-page/）；主站入口：档案「实验」详情按钮 + 作品页 MC 音乐工坊项目卡 overview/steps；站内 .325 残留版本文案同步 .327。宣传视频结尾地址即此分页。

- 2026-12-25 网页 26.1.2.326：开屏视频配套同步——后台下拉/提示、设置未下载与删除确认、下载提示统一标注新视频 2分50秒/约40MB；og:video 指向 gate-v4 分享预览；README/HANDOFF 对齐已上传状态。主/管理 App 无原生开屏视频逻辑，WebView 热更新自动跟随，不重构建。

- 2026-12-25 网页 26.1.2.325：开屏视频换新默认 gate-v4.mp4（原片 HEVC 43MB/170s 转 H.264 40MB 兼容浏览器，文件 ~/workspace/kotiya-gate-video/gate-v4.mp4，已传 Supabase assets 桶并验证可播；加载失败自动回退旧 gate-v3 不断播）；后台「开屏视频」加选择新/旧/自定义、上传并启用（50MB 内、进度显示）、恢复默认，配置 site_config.gate_video；启用开关与跳过规则（首看/重看不可跳过、普通启动动画可跳过）保留；门禁底改纯黑配新视频。本地自查 10 轮全过。

- 2026-12-24 主 App iOS v1.10.21（build57，仅iOS安卓暂停）：删原生顶栏 ultraThinMaterial 模糊灰带，状态栏到页面纯黑衔接（LaunchBackground/WebView 深色已纯黑）。
> 长期维护，改完任何一批都更新本文件。最后更新：2026-12-27，网页 26.1.2.342。

## 现状
- 线上：https://kotiya.kz.ci ，单文件 `index.html`，版本 `26.1.2.342`；宣传分页 `mc/index.html` → https://kotiya.kz.ci/mc/（不在 page-manifest 内，manifest 只含根 index.html）。
- 四套风格可切换：**档案（默认）** / 像素（koi） / 个人终端 / 瑞士海报。顶栏 ◆ 与设置面板 `#setStyle`（档案风格为 RhineLabUI 终端模态、非抽屉；其余风格抽屉） 切换，`data-style` 驱动。
- 档案风格源自 LBEILC/RhineLabUI（MIT，版权头保留在文件内）：5×8 无限循环阵列、拖拽惯性、FLIP 详情、解密扫描、检索（`/`、`Ctrl/Cmd+K`）、开场动画：每次启动默认播开屏动画、可跳过直接进站；第一次进站先看完开屏视频再播动画、不可跳过；点重新播放视频+动画都播、不可跳过（`kotiya-boot-seen` 只记是否第一次见动画）。
- 11 个真实视图全保留：home/about/profile/work/project/drawings/study/tools/guestbook/settings/admin，后端 Supabase（项目 ref 见代码，RLS 已收紧：drive 私有桶、gate-seen 按 uid 隔离）。
- 学习区 2026-12-27.1 / 模块缓存 v27（sw 同号）；主 App iOS v1.10.21/Android v1.10.17（热更新跟随网页）；管理 App 2.9.0，**包永不公开，只私发**。

## 部署铁律
- `[skip ci]` 会连 GitHub Pages 部署一起跳过。推 `index.html`+`page-manifest.json` 用 `[skip ci]` 后，**必须再推一个不带 `[skip ci]` 的 README 提交**触发部署，然后轮询线上 manifest 版本确认。
- 不带 `[skip ci]` 推 index.html 会触发 iOS CI。README 不在 iOS CI 路径内。
- 每次改网页：升总版本号 → `python3 tools/update-page-manifest.py` → 推 → README 部署提交 → 轮询验证。
- `.github/workflows/*` 不能用 GitHub connector 推（403），走网页编辑器，提交带 `[skip ci]`。
- iOS 构建走 Groundbox `groundbox-macos-6vcpu`（看 app.groundbox.dev/ci，GitHub 队列 UI 会滞后）；安卓 GitHub。管理仓未授权 Groundbox。

## 红线
- 管理 App 安装包永不公开 Release/链接。
- 正式发布须 kotiya 同意，不发预发行。
- IP 素材不进站：档案风格只借设计语言与代码骨架，文案/品牌全 kotiya。
- NopiA 转场素材（Transition_001 Preset 01 黄色版，BOOTH 免费版）著作权归 NopiA：只可嵌入页面转场并署名，禁止再分发/转售/单独提供下载；版权信息变更须同步页脚、README 与本文件。
- 密钥不进仓库/文档；Supabase 前端 publishable key 可公开，service_role 永不。

## 待办
- 档案风格真机验收（手机竖/横、平板、深浅）。
- iOS workflow 仍 `cp index.html` 进包（与不内置设计不符）：connector 推 workflow 403，需网页编辑删 cp+改 test；死图标三文件已于 `47429e9`/`2dc2f1d`/`fde24ae` 删除，勿再列待删。
- 原生壳遗留（随下批 App 发版一起改，不单独构建）：Android `ThemeBridge.setDarkTheme` 仍硬编码 `#101611`/`#e7f0ec`；iOS `themeJS` 写 `'auto'`（网页端仅认 `system`/`light`/`dark`，回退跟随系统）；iOS `kotiyaAppearance` 监听无条件 `setAttribute('data-theme', ...)`；双端硬编码 UA `KotiyaKoi/1.10.15`。
- 公告条测试文案仍在，kotiya 说删才删。

## 时间线（简短，倒序追加）
- 2026-12-25 .324 逻辑优化二（补齐另两路审计）：菜单设置双触发复活、弹窗初始焦点/焦点回返、计算器 Esc 顶层判定、路由滚动恢复由 routeNow 消费、转场中途切设置清定时器、未知 hash 首屏规范化、隐私弹窗代次、开屏重播清 bgT/maxWatched、视频中途错误给进入入口、快捷方式等 boot 结束不静默丢弃、菜单 pending Esc；学习区指纹改 Content-Length、下载停滞超时、force 校验排队、加载失败复查缓存、设置只写变更键+失败提示+类型归一、风格切换入口落盘、更新检查备用源新控制器+序号+坏内容走备用。
- 2026-12-25 .323 逻辑优化：账号名映射加互斥前缀防碰撞（旧账号登录回退）；权限判定按身份分离（后台 admin / 网盘学习区网站账号）；只读网盘禁改文件（隐藏+入口拦截）；Supabase 请求统一 15s 超时；删留言/取消定时查零行；后台写操作刷新 token、退出只清后台；网盘列表分页拉全、批量 allSettled+防重、权限检查序号；学习区权限门防异步重开；桌面弹窗滚动锁 specificity 修复；版本口径同步 iOS v1.10.21/MC 27.4.9。
- 2026-12-24 .321 删顶栏灰带：kotiya 截图顶栏灰带要求干脆取消。删 .317-.320 顶带渐进模糊（pblur 样式+脚本全删）；档案深色底 #1a1a1a 改纯黑 #000（paper/fog/rgb、首帧与 theme-color 同步），档案顶栏撤 backdrop blur、底色纯黑衔接，面板绿调不变。
- 2026-12-24 .320 再优化：删 .310-.317 死 HDR/白闪 CSS 与过期 HDR 文案（.319 已去视觉层，代码仍残留）；转场 70→55ms/帧共 .715s、275ms 遮盖换页，设置/关于抽屉路由不闪转场；渐进模糊只留顶带 52px 2/5px、底带取消（无底栏纯糊内容）；全站过冲缓动清零改档案缓动；关于/艺术展/工具箱/设置旧文案与 slogan 砍短；隐私进度条蓝改金。
- 2026-12-24 .319 转场闪光还原：kotiya 指闪光动画糊成一坨。根源 .310-.317 在原素材上叠 HDR 增益图 screen 混合 + .311 brightness(1.35) saturate(1.25) + 径向白闪 opacity 1，三层增亮把手绘帧洗糊。删 HDR img 与白闪、filter:none，只留 NopiA 原帧；精灵图从原 PNG 重出 1024×576/帧（旧 800×450 竖屏 cover 放大更糊），文件反降至 1.28MB。遮盖帧（第 5 帧 280-350ms）315ms 换页不变。
- 2026-12-24 .318 渐进模糊收克制：.317 顶/底 104px 4 层 2/6/14/28px 糊成一坨盖内容，改顶带 64px+安全区、底带 28px+安全区，2 层 3/8px 窄 mask，边缘渐进、内容区不糊。
- 2026-12-24 .317 转场真 HDR：PQ AVIF 换增益图 JPEG（UltraHDR hdrgm，峰值约 2.5 档/1130 尼特）裁闪光形状 screen 混合，仅 dynamic-range:high 启用、SDR 降级原转场；真渐进模糊：顶/底各 4 层 backdrop-filter（2/6/14/28px）mask 分段叠加，越靠边缘越糊，全局应用。
- 2026-12-24 .316 开屏规则（kotiya 定）：每次启动默认播开屏动画、可跳过且跳过直接进站；第一次见视频+动画不可跳过；点重新播放视频+动画不可跳过。视频阶段不给跳过按钮（旧版跳过只跳视频、接着播动画）。
- 2026-12-24 .315 设置按钮点不动修复：根源 .311 删装饰小字误删抽屉 `.kicker` 节点，`openPageDrawer` 对 null 写 textContent 报错、抽屉/模态打不开（档案顶栏设置、菜单设置、关于全受影响）；恢复结构性 kicker 并给 kicker/h2 加防空。档案顶栏 ☰ 改「菜单」文字钮（aria-expanded 同步），顶栏按钮热区 min-width 44+按压反馈；全站 118 按钮核对均有处理绑定。
- 2026-12-24 .314 网盘文件管理补齐：文件夹/分类/搜索/排序/重命名/移动/批量下载移动删除/容量统计/回收站（恢复+彻底删除）。
- 2026-12-24 .313 网盘上传特殊字符文件名修复：存储 key 改 base64url 编码（显示名/下载名保留原名），错误提示说人话不露 JSON。
- 2026-12-24 .312 旧页面适配二批：档案残留蓝/圆角/阴影清零（按钮/面板/浮层/开关/进度/网盘条方形金色）。
- 2026-12-24 .311 全站旧页面适配一批：删子页装饰英文 kicker、关于/设置/后台解释长文压短；转场闪光 SDR 做亮（brightness+screen 白闪层，不依赖 HDR）。
- 2026-12-24 .310 转场 HDR + 实验页更新：Transition_001 精灵图另制 PQ/BT.2020 HDR AVIF 闪光层（峰值约 4x SDR 白，screen 混合叠 SDR 转场，dynamic-range:high 才显示，dynamic-range-limit:no-limit，不支持 HDR/AVIF 自动缺席降级）；实验与贡献页 PROJECTS 全换真实项目（网站/主 App/MC 工坊/学习区/管理 App/计算器），货架展示全部，删装饰 kicker 与旧文案。
- 2026-12-24 .309 上线 NopiA 手绘转场：页面切换全屏播放 Transition_001 Preset 01 黄色版，800×450 精灵图 13 帧逐帧定位（70ms/帧、共 0.91s、无滤镜无拉伸、cover 居中裁切），第 5 帧整屏遮盖时换页；减少动态效果/关闭过渡/后台时不播，遮盖前连点只认最新路由。素材内嵌单文件不单独分发，页脚署名 NopiA，README 版权段与本文件同步。
- 2026-12-24 .308 gate 自动续播+跳过+接动画：回前台/退出画中画/全屏自动续播（根源旧版只 play 一次且系统在 visibilitychange 后才 pause；改 wantPlay 意图标记+pause 事件兜底+0/150/400/1000/2200/4500ms 多段重试、重试中不弹「点一下」、10s 内 8 次节流后才给点按）；已经看过一次（重看/有续播进度/本机已标记）给「跳过」按钮、第一次不能跳；视频 ended 必接开屏动画再进站（forceBoot 不受 bootSeen 挡，后台/PiP 播完等回前台再播动画，动画回调 27s 看门狗防锁死）。
- 2026-12-24 .307 gate 继续播放页加「从头重播」按钮（清进度从 0 播，未下载/已下载/播放被拒三处继续页均有）；切后台继续播放不暂停（自动尝试画中画/后台音频，PiP 被拒也不暂停），系统强行暂停或清零时回前台从保存点恢复续播。
- 2026-12-24 .306 开屏视频去反色：深色下删 `filter:invert(1) hue-rotate(180deg)`，视频原色播放（人物肤色不再反转），深底 #1a1a1a 与提示字对比保留；gate 全部文字对比核查：画中画钮深色改浅字浅底、下载进度轨深色改浅轨、焦点框深色改金；提示/副字/日志深浅两套均达标。
- 2026-12-24 .305 开屏顺序恢复（kotiya 截图 .304 深色白屏浅字）：第一次先视频后开屏动画、不能跳过、之后不重复；白屏根源深色 `#gateVid` 底 `#1a1a1a` 被 `filter:invert` 反成近白盖满屏，改透明底；提示字深浅对比、日志默认隐藏（`?gate-debug=1`/出错才显）、缓存检查 3s 超时不卡；开屏动画任意风格可播（force/noSkip/onDone）。
- 2026-12-24 .304 重补 .297 止闪五项（核实 `de4d2ee` 被 `b47717c` 旧基线覆盖、.303 确缺失后按原 diff 补回）：`syncThemeColor` 去重（`_lastKey`）+ theme-color meta 原地更新不删建、`applyTheme` 仅无 `setThemeColor` 旧壳且真变化才调 `setDarkTheme`、`recheck` 系统深浅真变化才 `applySettings`、`applySettings` 属性 `_setIf` 去重、首帧 koi 深色 `#071426`→`#10161a`（含系统变化回调）+ 初始 theme-color `#e8e5e1`。原生壳遗留项保留待办随下批 App 改。
- 2026-12-24 交接同步（无代码变更）：核验远端 `.303` 线上一致；发现 `de4d2ee`（首版 `.297` 止闪提交）被后续 `b47717c`（`.297` 夜间大批逻辑高危）旧基线覆盖导致 5 项止闪改动在 `.303` 缺失，已补回待办；清理已删除的 3 个死图标待办并补齐原生壳遗留清单。
- 2026-12-24 .303 档案详情卡比例修复（kotiya 截图 K-033 管理卡拉太长大片空白）：详情选中卡桌面 scale 1.55/2.15→1.18/1.38、sy .56→.74 改近方比例（视觉约 447×450 / 523×526 stage px，高度封顶）、中心左移上移；竖屏 scale 1.15→1.02、横屏 1.1→.98 且 sy .56→.74；卡内新增 c-fields 字段行（详情选中才显示，真实 fields 数据 textContent 填充，移动端只显前 3 行）填满中段空白，页脚仍沉底。
- 2026-12-24 .302 全屏菜单动画修复：根源 openMenu 同帧 hidden=false+加.open 过渡无起点，后置规则覆盖条目 transition 且第9项无延迟；改双 rAF 入场、条目逐个浮现（50ms stagger 含按钮项）、像素风背景模糊渐入（blur0→22）、退场逆序延迟+720ms 后 hidden/inert、序号令牌可打断重开、Esc/× 焦点回菜单钮、reduced-motion 全关；个人页面编号 08→09（三处 JS 写死）；menuAuth 直删 .open 改走 closeMenu。
- 2026-12-24 .301 手机竖屏首页重排（像素风格，按预览图）：四按钮顶部一行改沉底2x2拇指区、大字只留两行压淡固定顶部天空不再切人物、默认背景减模糊人物完整露出、标题 kotiya 之家落按钮上方、声明条全宽沉底；按钮折射玻璃（backdrop blur14+saturate195%+亮度、边缘高光/内阴影弯曲，Chrome 叠 SVG feDisplacementMap 真位移折射，iOS Safari 自动降级模糊高光，减少透明度偏好关模糊）。档案/终端/海报/桌面不变。
- 2026-12-24 .300 逻辑中批：权限缓存绑 token 防换号串权限+fetchPerms/checkStudy 序号、网盘列表 15s/下载 60s/上传 180s 超时+超 100 截断提示、隐私弹窗代次防旧回调关新弹窗、缓存页序号防异步覆盖日志页+删失败不再报成功、设置写前合并+storage 事件多标签同步、路由 slug decodeURIComponent、留言 100/后台 200 截断提示、adminToken/cookie/本地留言存储容错。
- 2026-12-24 .299 动画：档案过冲全覆盖（auth/灯箱/确认/公告/隐私/学习/后台/作品/toast/菜单/弹簧改 300ms 入场曲线无过冲）、浮层本体 backdrop 清除、过渡开关全局生效（原只关 view 入场）、雪花只在首页非档案跑+reduced/过渡关实时停、tilt 档案守卫+rAF 节流+reduced 实时、选卡脉冲 3.2s→1.8s、解密 mask/backdrop 量化写入、idle 用户活跃时停 rAF、visualViewport 合并、switch 去 transition:all、will-change 收窄、scribble 档案不生成。
- 2026-12-24 .298 UI+语义：日志/缓存 sheet 层级 350→1002 不再被抽屉遮、cookie 层级压菜单修正+档案钮对比 1.1→墨底纸字、个人页去照片玻璃底/圆角、抽屉 CLOSE 52px 溢出、热区 44（顶栏/公告×/toast/分段/检索分类/风格 pill/计算键）、开关轨道居中+关态对比、公告去 emoji+安全区、金色小字 hover 改 gold-text、--gold/--muted 档案重定义、发丝线加深、长用户名截断、320 品牌缩放、确认框矮屏可滚、button type/input aria-label/图片 lazy/11 main 改 1 main+10 section、版本文案与 manifest 深灰底同步。
- 2026-12-24 .297 夜间大批逻辑高危（`b47717c`，注：覆盖了先前的 `de4d2ee` 止闪提交）：检索关闭后大厅 inert 不解除、公告×误开弹窗/读取失败误清、登录防重+catch+模式快照、学习验证回车刷新、定时取消查结果、token刷新登出竞态、品牌登录后仍开登录框、留言/后台/定时列表序号+数组守卫、更新检查404误报最新、Worker/开屏下载超时、确认框队列、拖拽suppress过期、菜单/灯箱焦点被inert挡。
- 2026-12-24 .296 档案深色背景改深灰#1a1a1a（paper/pond/fog/nav/frost/开屏/视频门/学习区底/首帧，元素面板字段线灰字保留绿调）；管理后台特色（状态概览条SESSION/MODULES/SYNC/TERMINAL、首模块宽排大字、用户模块金边、账号行收尾）；档案标题.thin去描边改实色弱化。
- 2026-12-24 .295 查漏+动画：更新弹窗z400→10003（原在抽屉/背景层后）；残留蓝绿清（隐私勾/权限开关/用户标签/公告钮/背景模糊滑杆/确认框/画中画钮/回顶钮/网盘用量条/cookie过冲动画）；档案动画按原仓库语言（入300ms cubic-bezier(.22,1,.36,1)/出200ms cubic-bezier(.4,0,1,1)无过冲，列表stagger 30ms、hover字段色、模态rise、按钮按压1px，减少动态关闭）。
- 2026-12-24 主 App iOS v1.10.21（build54，仅iOS改动安卓不重构建）：开屏档案绿调（深#101611/浅暖纸，KO墨纸/TIYA金，粒子金，加载条蓝→金）、LaunchScreen颜色资产+WebView底色档案色不白闪、开屏等页面就绪才揭（最短1.35s/上限3.5s）+点按打断跳过+减少动态直达。
- 2026-12-24 .294 档案全站同步：查全部子页/浮层/动态模块老样式残留（--cobalt/--orange/--art-bg 蓝橙泄漏、圆角胶囊、圆形头像、玻璃阴影、蓝按钮/进度条），统一方形发丝线/金色；学习区补档案深浅变量组跟随站点 data-theme（主站覆盖免模块重下，模块仍 .21/v23）。
- 2026-12-24 主 App v1.10.17 双端（vc75/build53）：图标前景缩小至80%（宽占比75%→60%，留安全边距防KO/TIYA贴边被裁），白KO粉TIYA基线不变；正式版+头图；删游戏模式相关（isGame属性移除，全仓无游戏模式代码）。
- 2026-12-24 主 App v1.10.17 双端（vc74/build52）：原生顶栏固定模糊（iOS 真 material 渐变遮罩/安卓主题色渐变霜条）+20项审计批（原子写备份、render-gone 自恢复、blob 下载、下载沙箱/文件名净化、桥主帧限制、快捷方式路由、主题不强覆盖、多选文件、销毁清理等）+android/ios README 去打包网页过时文案；正式 Release 用户已批准配头图。
- 2026-12-24 文档同步：README 改四风格（档案默认）+网页版本 .293（原三风格/像素默认/.278 过时）；HANDOFF 本就 .293。android/ios README 仍写打包网页/离线版，与现不内置设计不符，改它会触发双端 CI，随下批 App 改（不为文档单独构建）。
- 2026-12-24 00:22 .293 开屏三修：档案深色蓝灰全改绿调（#101611系）、开屏文字等比（bg meet/PERMISSION字距40→12/logo字距收）、视频门禁深色绿底+视频反色不再白。
- 2026-12-24 00:19 .292 档案管理后台换终端语言（发丝线编号列表/方形开关/去emoji圆角卡与内联按钮色）；模糊提速：解密3.25→1.95s、模态blur18→10px且过渡.3→.18s、搜索blur6→4、主题过渡.45→.28s。
- 2026-12-24 00:12 .291 显示批：桌面矮屏字号放大、摘要small不被clamp吃、浅色hover/focus/tick对比达标、竖屏矮机callout不压卡、安全区认壳padding、层级counter48/file-title34、移动卡内摘要去重、小横屏底栏不叠、320顶栏、搜索横屏。
- 2026-12-24 00:10 .290 帧数攻坚+显示：氛围层降背景/删scene层、非选中去外阴影、远卡平色藏字、近卡才will-change、idle/pulse只动近卡、拖拽rAF合并、搜索blur降6；标题/说明对比提、callout底衬加深。
- 2026-12-23 23:38 .289 打断动画二批：FLIP 时长按距离+暂停 travel、focus 钳制、解密 frost 接续、抽屉焦点、搜索退场可打断、离开档案停隐藏动画。
- 2026-12-23 23:27 .288 打断动画（风格/选卡/拖拽/滚轮/方向键/FLIP/模态中途操作从当前值接续）+内联 Web Worker（搜索索引/学习区哈希/背景图编码，主线程只渲染，失败回退）+逻辑竞态修（计数器/主题/开场双循环/搜索序号）。
- 2026-12-23 23:19 .287 止闪（卡 transition 去 opacity/shadow、idle 降幅、计数去 blur/竞态）+横屏密度/选中内容/callout 去白块。
- 2026-12-23 23:18 .286 档案设置改原仓库终端模态（居中930×786/sticky顶栏/SYSTEM SETTINGS/方形开关，进300出200ms），不再抽屉；密度/对比/过渡/性能优化批。
- 2026-12-23 23:05 .285 乱闪二批：档案首页父级动画关、滚动恢复 instant、pond start 幂等、focus 不抢滚动、滚动条占位。
- 2026-12-23 22:58 .284 修切换乱闪：wipe 两段式盖抽屉后换肤、切换期抑制 transition、路由入场不从透明重播、主题去 reload、档案 sync 去重。
- 2026-12-23 22:47 .283 档案抽屉去旧元素全档案化；治卡（常驻 rAF 停机/卡片 transition/视差直写/去 backdrop）。
- 2026-12-23 22:46 交接文档建立，长期维护。
- 2026-12-23 22:43 .282 上线（补 README 部署提交，绕 [skip ci] 坑）。
- 2026-12-23 晚 外部助手集成档案为第四套风格（默认），.281/.282。
- 2026-12-23 16:06 .280 gate-seen 改 uid 路径；Supabase 收紧完成。
- 2026-12-23 15:56 .279 外部审计前端批；README 更新。
- 2026-12-23 午 逐行审计五批修复 .273–.277。
- 2026-12-23 03:41 主 App v1.10.15 正式发布。
- 2026-12-23 01:15 管理 App 2.9.0 私发。
- 2026-12-22 Gmail 连接；MC 26.3.x 连环发布。

## 协作
- 主聊天（Fumo）管网站/学习区/主 App/管理 App；MC 音乐工坊等旁聊负责。
- 外部助手规范：`RHINELABUI_PORT_SPEC.md`（基线已旧，以本文件版本为准）。
