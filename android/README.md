# kotiya 安卓 App

WebView 套壳。网页不进包。联网下载。缓存优先。后台查更新。
包内只带 `images/` 与 `kotiya-anki/`。

- 显示名：kotiya
- 包名：`ci.kz.kotiya.koi`
- 系统：Android 8.0 以上。手机、平板、横屏、分屏
- 热更新：启动与回前台检查。30 分钟节流。校验大小、标记与 SHA-256。失败用缓存。无缓存无网显示重试页
- 深浅随系统。页面可手动覆盖
- 安全区高度传给页面。不遮顶栏

## 构建

需 JDK 17、Android SDK 35、Gradle 8.9。

```sh
cd android
gradle assembleDebug
```

debug 签名可直装。正式版用自有 keystore 签 `assembleRelease`。
不同签名不能覆盖安装。换签名先卸载。
keystore 不提交仓库。

许可证见根目录 [LICENSE](../LICENSE)。
