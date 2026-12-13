# DualWing v3.6 安卓离线独立版 APK 出包说明

本工程已将 **v3.6 跨庄指标与左右双翼完整数学引擎**（`engine_v36.js`）以及 **原生 Android HTTP 直连抓取与本地文件导出桥接**（`MainActivity.java`）全部内嵌进 App 内部，安装后**完全脱离电脑与服务器，手机单机即可独立运行全部五大功能**：

1. **离线文档解析**：直接从手机存储/微信下载目录选取 `v95_rich_report_*.md` 或 `.json`，手机本机毫秒级算出 $(\lambda_H,\lambda_A)$、$\tau_{\text{平}}$、10×10 后验、7 庄 `CB1/CB6/CB9` 与错峰 `2串1`。
2. **指定比赛直连抓取**：通过 Java 原生 `HttpURLConnection` 绕过浏览器跨域限制，直抓远程 URL 或竞彩网公开接口并同步分析。
3. **按需实时刷新与异动对比**：点击刷新自动比对本机快照 $t_0 \to t_1$，高亮方向翻转、变盘与跨庄派发异动。
4. **当日比赛自动抓取**：内置定时触发器，支持配置每日抓取小时与自定义抓取 URL。
5. **赛后自动复盘与本机导出**：结算全部单关与 `2串1`，自动把 `review_YYYY-MM-DD.md` 写入手机 `Android/data/com.dualwing.quantv36/files/Documents/DualWing_v36/` 目录。

## 2 分钟免安装环境云端出 APK（GitHub Actions）

1. 在 GitHub 新建一个仓库，将本压缩包解压后的全部文件（含 `.github/workflows/build_apk.yml`）上传到仓库根目录。
2. 打开仓库顶部 **Actions** → 点击 **Build DualWing v3.6 Android APK** → **Run workflow**。
3. 约 2 分钟后在页面底部 **Artifacts** 点击 **`DualWing_v36_APK`**，下载即得可安装到安卓手机的 `DualWing_v36.apk`。

（如果本机已安装 Android Studio，也可直接打开解压目录点击 **Build → Build APK(s)** 生成。）
