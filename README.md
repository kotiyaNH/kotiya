# kotiya

kotiya 的个人网站与 App：[kotiya.kz.ci](https://kotiya.kz.ci)

## v7 · 锦鲤池

- 首页是全屏锦鲤池：彩色等宽格子拼成的锦鲤会跟随光标、被快速甩动
  惊散，点击水面可以投食并计数。
- 单文件 `index.html` 内含 hash 路由：作品（横向滑动）、项目详情、
  涂鸦墙（蓝墨小画 + 灯箱）、关于。
- 深浅主题跟随系统自动切换（开着页面切换系统模式也实时生效），
  也可手动切换；手动选择优先。
- 适配手机、平板与横屏：560–1100px 平板布局（作品双列、涂鸦三列、
  关于双列）、短边横屏布局（手机横屏双列、平板横屏一屏放下），
  并避开刘海 / 灵动岛 / 挖孔屏等安全区。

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

v6 是带 about / css / js / images 目录的静态站，含手写表达式解析的
简易计算器；旧文件已在 v7 时清理，仍可在 Git 历史中找到。
