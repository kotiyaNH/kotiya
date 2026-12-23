# kotiya 锦鲤池 Android App

最小 WebView 套壳 App。网页 `index.html` **不打包进 APK**：首次打开联网
下载到 App 私有缓存，之后缓存优先、后台检查更新；外部链接用系统浏览器打开。
包内只带静态资源（images + 学习区 kotiya-anki）。

- App 显示名：kotiya 锦鲤池
- 包名：`ci.kz.kotiya.koi`（与 iOS Bundle ID 相同）
- 系统要求：Android 8.0（API 26）以上，手机 / 平板，竖屏 + 横屏，
  支持分屏与折叠屏窗口尺寸变化（旋转不重载页面）
- 全面屏：状态栏、导航栏、挖孔屏的安全区高度会通过
  `--top-padding` / `--bottom-padding` CSS 变量传给页面，
  顶部导航不会被状态栏或摄像头挖孔盖住
- **网页内容在线热更新**：启动时（及回到前台时，30 分钟节流）
  通过 HTTPS 检查 https://kotiya.kz.ci/ 的最新 `index.html`，
  校验（大小上限 + `kotiya-app` 标记 + SHA-256 比对）通过后
  原子写入 App 私有缓存并保留上一份；刚启动未操作时无感重载
  生效，使用中则下次启动生效；无网/校验失败用缓存上一版，
  无缓存且无网时显示明确重试页（无包内离线版）。只有网页内容能热更新，原生壳变化仍需
  重装 APK（需要 `INTERNET` 权限）
- 深浅主题自动跟随系统：冷启动与运行中切换系统深色/浅色都会实时生效
  （不重载页面），状态栏/导航栏图标颜色随页面主题切换；
  网页里的「深色/浅色」按钮可手动覆盖，手动切回与系统一致时恢复自动跟随，
  重启 App 后也恢复跟随系统（不保存手动偏好）

页面本身的平板 / 横屏适配在根目录 `index.html` 的 CSS 里
（560–1100px 平板断点、短边横屏断点），网站、iOS、Android 共用。

## 构建

需要 JDK 17 + Android SDK（platform 35、build-tools 35），Gradle 8.9：

```sh
cd android
gradle assembleDebug   # 或用 Android Studio 打开本目录
```

构建时只把 `images/` 与 `kotiya-anki/` 拷进 `app/src/main/assets/`
（构建产物，已 git-ignore）；`index.html` 不进包，旧副本会被 cleanBundledPage 清掉。

`assembleDebug` 产出的是 debug 签名 APK，可直接安装；
正式分发版用自己的 keystore 签名 `assembleRelease`。
注意：不同签名的 APK 不能覆盖安装，换签名时需先卸载旧版。
keystore 文件不要提交到仓库（`.gitignore` 已忽略 `*.keystore`）。

<!-- v1.10.16 vc74: native top frost, audit batch, no bundled page -->
