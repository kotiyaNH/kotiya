# kotiya 锦鲤池 iOS App

把仓库根目录的单文件网站 `index.html` 打包进一个最小 SwiftUI + WKWebView
套壳 App，离线加载；外部链接用系统浏览器打开。

- App 显示名：kotiya 锦鲤池
- Bundle ID：`ci.kz.kotiya.koi`
- 部署目标：iOS 16+，iPhone / iPad，竖屏 + 横屏
- **网页内容在线热更新**：启动时（及回到前台时，30 分钟节流）
  通过 HTTPS 检查 https://kotiya.kz.ci/ 的最新 `index.html`，
  校验（大小上限 + `kotiya-app` 标记 + SHA-256 比对）通过后
  原子写入 App 私有缓存并保留上一份；刚启动未操作时无感重载
  生效，使用中则下次启动生效；无网/校验失败用缓存上一版，
  再不行用包内离线版。只有网页内容能热更新，原生壳变化仍需
  重新签名安装新版 IPA

## 构建

GitHub Actions 工作流 `.github/workflows/build-ipa.yml` 会在 macOS runner 上：

1. 把根目录 `index.html` 拷入 `ios/KotiyaKoi/` 作为 App 资源；
2. 用 `ios/scripts/make_icon.py` 现场生成 1024×1024 图标（仓库里不存二进制 PNG）；
3. 用 XcodeGen 由 `ios/project.yml` 生成 Xcode 工程；
4. 以 `CODE_SIGNING_ALLOWED=NO` 构建 Release 版，产出**未签名**的
   `kotiya-koi-unsigned.ipa`，上传为 artifact 并发布到 prerelease。

本地（macOS + Xcode）构建：

```sh
cp index.html ios/KotiyaKoi/index.html
python3 ios/scripts/make_icon.py ios/KotiyaKoi/Assets.xcassets/AppIcon.appiconset/AppIcon.png
cd ios && xcodegen generate && open KotiyaKoi.xcodeproj
```

注意：`ios/KotiyaKoi/index.html` 和生成的 `AppIcon.png`、`.xcodeproj` 都是
构建产物，不要提交到仓库。

## 安装（未签名 IPA）

未签名 IPA 不能直接安装，需要用自己的 Apple ID 签名后侧载，例如：

- **AltStore / SideStore**：在电脑/手机上配好后导入 IPA 安装；
- **Sideloadly**：电脑连接 iPhone，拖入 IPA 并用 Apple ID 签名安装。

免费 Apple ID 签名有效期为 7 天，到期后需重新签名/刷新；
付费 Apple Developer 账号则可走 TestFlight 分发。

<!-- v1.10.14 build 50: dual-source hot update, icon cache refresh, retrigger2 -->
