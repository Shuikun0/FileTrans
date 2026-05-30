# FileTrans

局域网文件互传工具：电脑拖拽 / 粘贴图片、粘贴下载链接，手机扫码上传下载，无需云盘。

![Node.js](https://img.shields.io/badge/node-%3E%3D18-green)

## 功能

- **电脑 → 手机**：拖拽上传、⌘V / Ctrl+V 粘贴剪贴板图片、粘贴公网直链由电脑代下
- **手机 → 电脑**：扫码打开页面，选择任意文件或拍照上传
- **图片预览**：列表缩略图，点击全屏预览
- **二维码**：手机扫码直达，无需手输 IP
- **双击启动**：macOS 一键启动并自动打开浏览器

## 快速开始

### 环境

- [Node.js](https://nodejs.org/) 18+

### 安装与运行

```bash
git clone https://github.com/Shuikun0/FileTrans.git
cd FileTrans
npm install
npm start
```

浏览器访问 **http://localhost:3847**。手机与电脑连接**同一 WiFi**，扫描页面二维码即可。

### macOS 双击启动

双击项目中的 `启动 FileTrans.command`，会自动安装依赖、启动服务并打开浏览器。

## 使用说明

| 端 | 地址 | 说明 |
|----|------|------|
| 电脑 | http://localhost:3847 | 上传、链接下载、接收手机文件 |
| 手机 | 扫码或终端打印的 `http://局域网IP:3847/m.html` | 上传 / 下载 |

- 单文件最大 **500MB**
- 文件 **24 小时**后自动清理
- 仅限局域网，数据不经过第三方服务器

## 项目结构

```
FileTrans/
├── server.js              # Express 服务
├── public/                # 前端页面
├── 启动 FileTrans.command  # macOS 启动脚本
└── docs/                  # GitHub Pages 介绍页
```

## 常见问题

**端口被占用**

```bash
npm run stop
npm start
# 或
npm run restart
```

**手机连不上**

确认手机和电脑在同一 WiFi，且电脑防火墙允许局域网访问 3847 端口。

## 推送到 GitHub / Pages

本地已初始化 Git。在 [GitHub 新建仓库](https://github.com/new) 名为 `FileTrans`（不要勾选 README），然后：

```bash
git remote add origin https://github.com/Shuikun0/FileTrans.git
git push -u origin main
```

推送后，打开仓库 **Settings → Pages → Build and deployment → Source** 选 **GitHub Actions**。  
约 1–2 分钟后访问：**https://shuikun0.github.io/FileTrans/**

若已安装 [GitHub CLI](https://cli.github.com/)，可一键完成：

```bash
chmod +x scripts/setup-github.sh
./scripts/setup-github.sh
```

## License

MIT
