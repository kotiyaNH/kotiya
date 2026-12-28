# kotiya 安卓 App

WebView 套壳。网页不进包。联网下载。缓存优先。后台查更新。
包内只带 `images/` 与 `kotiya-anki/`。

- 显示名：kotiya
- 包名：`ci.kz.kotiya.koi`
- 系统：Android 8.0 以上。手机、平板、横屏、分屏
- 热更新：启动与回前台检查。5 分钟节流。校验大小、标记与 SHA-256。失败用缓存。无缓存无网显示重试页
- 深浅随系统。页面可手动覆盖
- 安全区上下左右传给页面（刘海/挖孔/手势条）。不遮顶栏

## 构建

需 JDK 17、Android SDK 35、Gradle 8.9。

```sh
cd android
gradle assembleDebug
```

debug 签名可直装。正式版：设齐环境变量 `KOTIYA_ANDROID_KEYSTORE`、`KOTIYA_ANDROID_STORE_PASSWORD`、`KOTIYA_ANDROID_KEY_ALIAS`、`KOTIYA_ANDROID_KEY_PASSWORD` 后 `assembleRelease` 即签名；一个不设则出未签名包、外部签名；只设一部分直接报错。
不同签名不能覆盖安装。换签名先卸载。
keystore 不提交仓库。

许可证见根目录 [LICENSE](../LICENSE)。
