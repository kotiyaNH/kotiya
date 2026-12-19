# kotiya

kotiya 的个人网站与 App：[kotiya.kz.ci](https://kotiya.kz.ci)

## v7

- 首页全屏锦鲤：彩色等宽格子拼成的锦鲤会跟随光标、被快速甩动
  惊散，点击水面可以投食并计数。
- 单文件 `index.html` 内含 hash 路由：作品（横向滑动）、项目详情、
  涂鸦墙（蓝墨小画 + 灯箱）、关于。
- 深浅主题跟随系统自动切换（开着页面切换系统模式也实时生效），
  也可手动切换；手动选择优先。
- 适配手机、平板与横屏：560–1100px 平板布局（作品双列、涂鸦三列、
  关于双列）、短边横屏布局（手机横屏双列、平板横屏一屏放下），
  并避开刘海 / 灵动岛 / 挖孔屏等安全区。
- 简易计算器已从 v6 升级进 v7（首页、作品卡片、关于页都能打开，
  也可直达 `#/calculator`）：四则运算、括号、百分号、正负号、
  平方根 / 平方 / π / 倒数、实时结果预览、计算历史（点一下回填）、
  键盘输入；求值用手写安全表达式解析器，不用 eval。

## 在线热更新（iOS / Android App）

App 里打包的是同一份 `index.html`，并支持**网页内容在线热更新**，
不用为了改页面重新装 App：

- App 启动时（以及回到前台时，5 分钟节流）会通过 HTTPS 检查
  [kotiya.kz.ci](https://kotiya.kz.ci) 上的最新 `index.html`；
  校验通过（大小上限 + 页面内的 `kotiya-app` 标记 + 内容 hash
  比对）后原子写入 App 私有缓存，并保留上一份可用版本。
- 刚启动、还没操作时下载到新版会无感重载生效；正在使用中则
  不打断，下次启动生效。
- 无网、下载失败或校验不通过时用缓存的上一版；缓存也不可用时
  回退到安装包内自带的离线版，网站始终能打开。
- 注意：只有**网页内容**能热更新；原生壳本身的功能（权限、
  桥接、图标等）变化仍需要重新安装新版 App。

## iOS App

`ios/` 是 SwiftUI + WKWebView 套壳，把 `index.html` 打包离线加载。
GitHub Actions 会在推送到 main 时自动构建**未签名 IPA**
（`kotiya-koi-unsigned.ipa`）并发布到 prerelease；正式版附件见
[Releases](https://github.com/kotiyaNH/kotiya/releases)。
安装需用 AltStore / Sideloadly 以自己的 Apple ID 签名侧载，
免费签名 7 天后需重签。详见 `ios/README.md`。

## Android App

`android/` 是 WebView 套壳，同样离线打包 `index.html`：
包名 `ci.kz.kotiya.koi`，Android 8.0 以上，手机 / 平板、竖屏 / 横屏、
分屏均可；状态栏图标与页面主题同步，深浅模式跟随系统。
正式版 APK（`kotiya-koi-android.apk`，注意后缀带点）见
[Releases](https://github.com/kotiyaNH/kotiya/releases)，下载后直接安装
（系统提示未知来源时允许一次）。构建说明见 `android/README.md`。

## 旧版说明

v6 是带 about / css / js / images 目录的静态站；它的简易计算器已
升级进 v7（见上），其余旧文件已在 v7 时清理，仍可在 Git 历史中找到。

## 三种风格 · 留言板 · 管理后台

- 导航栏按钮可循环切换三种完全不同的界面风格：锦鲤（液态玻璃）、
  个人终端（黑白信号黄工业风）、瑞士海报（近黑底灰色大字）；
  切换带斜纹衔接动画，选择会记住。终端/海报风格下没有鱼。
- 设置改为右侧抽屉（主题、风格、滚动字、切换动画、边界弹簧、
  鱼的数量、检查更新）；手机端导航是 Apple 式全屏大字菜单。
- 留言板（`#/guestbook`）由 Supabase 后端存储，全网可见；
  公告横幅显示在首页。管理入口在设置抽屉底部 / `#/admin`，
  登录后可删留言、发公告。
- 全客户端图标统一为瑞士海报风 KO. / TIYA.（深灰底、灰字白点）。
