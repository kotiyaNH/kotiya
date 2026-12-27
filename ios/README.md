# kotiya iOS App

SwiftUI + WKWebView 套壳。网页不进包。联网下载。缓存优先。后台查更新。
包内只带 `images/` 与 `kotiya-anki/`。

- 显示名：kotiya
- Bundle ID：`ci.kz.kotiya.koi`
- 系统：iOS 16 以上。iPhone、iPad、横屏
- 热更新：启动与回前台检查。30 分钟节流。校验大小、标记与 SHA-256。失败用缓存。无缓存无网显示重试页

## 构建

CI：`.github/workflows/build-ipa.yml`，Groundbox macOS。
生成图标。XcodeGen 生成工程。构建未签名 IPA。

本地需 macOS + Xcode：

```sh
python3 ios/scripts/make_icon.py ios/KotiyaKoi/Assets.xcassets/AppIcon.appiconset/AppIcon.png
cd ios && xcodegen generate && open KotiyaKoi.xcodeproj
```

图标与工程文件是构建产物。不提交。

## 安装

未签名 IPA 需自签侧载。AltStore、SideStore 或 Sideloadly 均可。
免费 Apple ID 签名有效期 7 天。

许可证见根目录 [LICENSE](../LICENSE)。
