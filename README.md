# kotiya

个人网站。单文件。无前端框架。
线上：[kotiya.kz.ci](https://kotiya.kz.ci)

![站点预览](images/og.jpg)

## 版本

- 网页 26.1.2.364（本地完成待 kotiya 批准上线，未部署：全站12视图手机+桌面布局重排，见 HANDOFF）
- 网页 26.1.2.363（已上线：工坊卡27.8.48/学习区v35文案、档案右侧底衬防透字、底部提示错行、菜单横向溢出、详情面板透字、Cookie让位）
- 网页 26.1.2.360（已上线）（已上线：开屏视频完整显示黑边不裁切，未播放黑屏盖原生灰按钮；画中画钮右下命中48）
- 网页 26.1.2.357（已上线：首页默认恢复明日方舟档案终端，橙线可选；平板横屏走桌面；海报/终端/橙线首页修复；网盘分类人话说明；重看开屏可跳过；左上角账号区收紧；开屏去黄框去灰底拉伸）
- 网页 26.1.2.356（已上线，管理后台推翻重来）
- 网页 26.1.2.355（已上线，23条口径全查全修）
- 学习区 2026-12-28.5，模块缓存 v35
- 主 App 双端 v2.0.0（安卓 vc77 / iOS build60，正式版已发布 v2.0.0）

网页版号：`年份后两位.大.小.总更新次数`。每次上线总号 +1。
学习区版号：`日期.当日序号`。模块缓存另有 v 号。
App 版号：`v主.次.补丁`。双端统一版号。
改网页只热更新。不升 App 版。改原生壳双端同升。

## 风格

四种。顶栏与设置可切换。存量橙线用户一次性切回档案默认，之后自选橙线会记住；自选终端/海报的不迁移。

- 档案：默认。明日方舟式编号格子终端。斜置阵列。纯黑深色，米黄浅色。
- 橙线：可选。多根陶土橙线全屏游荡。极简。无描述字。奶油纸浅色，暖黑深色。衬线字。无圆点。
- 个人终端：怀旧。方角。警戒纹。
- 瑞士海报：怀旧。海报排版。

深浅随系统。背景图可自定义。
动画可中断。关动画全停。

## 功能

- 档案、实验、艺术展、关于、工具箱
- 学习区：Anki 复习。见 `kotiya-anki/`
- 留言板、网盘、计算器
- 登录、个人页、管理后台
- 开屏视频。后台可替换。首看不可跳过
- MC 音乐工坊宣传页：[kotiya.kz.ci/mc](https://kotiya.kz.ci/mc/)，源码 `mc/index.html`
- App 热更新：启动查新版。校验通过才替换缓存

## 目录

| 路径 | 内容 |
| --- | --- |
| `index.html` | 全站。结构、样式、逻辑、四种风格 |
| `page-manifest.json` | 网页版本清单。App 热更新校验用 |
| `manifest.webmanifest` | PWA 清单 |
| `_headers` | CSP、安全头、缓存策略 |
| `images/` | 图标、OG 图、背景 |
| `kotiya-anki/` | 学习区。Anki 兼容复习 |
| `mc/` | MC 音乐工坊宣传页 |
| `404.html` | 未找到页 |
| `android/` | 安卓主 App。见 `android/README.md` |
| `ios/` | iOS 主 App。见 `ios/README.md` |
| `tools/` | 维护脚本 |
| `.github/workflows/` | CI 构建 |

## 部署

静态托管即可。仓库根目录整体发布。
`_headers` 必须生效。Cloudflare Pages 原生支持。其他平台需等价配置 CSP 与缓存头。
本地预览：`python3 -m http.server`，访问根路径。
改网页后跑 `tools/update-page-manifest.py` 重算清单。

后端用 Supabase。前端只放 publishable key。安全靠 RLS 与 Storage policy。
复现需自建项目。表：`guestbook`、`site_config`、`scheduled_announcements`、`user_permissions`，及 RPC。
Storage：`drive` 私有网盘，`assets` 头像与开屏视频。
匿名只读公开内容。写入须登录。管理员按邮箱白名单放行。

安卓构建：GitHub Actions `build-apk.yml`。产出未签名 APK。发布前本地签名。
iOS 构建：`build-ipa.yml`，Groundbox macOS。产出未签名 IPA。侧载重签。

问题走 [Issues](https://github.com/kotiyaNH/kotiya/issues)。附版本号与截图。

<!-- deploy: 26.1.2.360 live 2026-12-29.1 -->

## 许可证

代码：[PolyForm Noncommercial License 1.0.0](LICENSE)，附排除 Anthropic 条款。
仅限非商业用途。商用需作者书面授权。
Anthropic, PBC 及其关联方、代理人未获任何授权。
2026-12-26 前以 GPL-2.0 取得的副本仍按 GPL-2.0。
`images/` 图片与二创素材不在授权范围内。复现请替换为自有素材。
第三方组件见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。各按其许可证。
