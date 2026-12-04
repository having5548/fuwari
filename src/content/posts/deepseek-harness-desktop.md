---
title: 'DshDesktop 0.x：用 C#/WinUI 3 给 DeepSeek Harness 套一个 Windows 壳'
published: 2026-09-05T12:00:00
updated: 2026-12-04T20:53:04
description: '0.x 的 DshDesktop 已经停在 0.7.2,被 Rust 版取代。这篇回顾它怎么用 WinUI 3 + WebView2 把 dsh 做成双击即用的 Windows 软件,以及它为什么必须被重写。'
image: '/images/covers/deepseek-harness-desktop.webp'
tags: [DeepSeek, DeepSeekHarness, DshDesktop, WinUI3, 桌面开发]
draft: false
lang: ''
---
# DshDesktop 0.x：用 C#/WinUI 3 给 DeepSeek Harness 套一个 Windows 壳

DshDesktop 的 C# 版本已经停在 **0.7.2**,不再更新。现在的桌面端是 Rust + Tauri 的 1.0.x,跨 Windows / macOS / Linux。但这套 0.x 并不是白写的:自动装 dsh、多源测速、端口与 token 解析、插件崩溃自愈、插件市场,这些后来被完整搬进了 1.0。

这篇不写"又一个桌面壳"的流水账,而是拆开 0.x 的设计与它最终走不通的地方。想直接看现状的,可以跳到文末的 1.0 入口。

## 🎯 起点：一条命令挡住的人

`dsh` 本身是个很完整的工具,`dsh web` 能拉起带 Web UI 的本地服务。但它默认用户愿意做三件事:装 Node.js、全局安装 `@deepseek-ai/dsh`、在终端里敲命令。对开发者不算什么,对"只想用一下"的人就是三道墙。

0.x 的目标很具体:把这三步全部收进安装包,用户只做一件事——双击图标。为此应用要在后台完成"找 dsh、没有就装、装完拉起服务、把服务页面塞进原生窗口"这一整条链路。

## 🏗️ 架构：三个进程,各管一段

```mermaid
flowchart LR
    subgraph App["DshDesktop (WinUI 3 / .NET 8)"]
        UI["MainWindow<br/>WebView2 渲染 Web UI"]
        Host["DshHostProcess<br/>子进程托管"]
        Upd["DshUpdater<br/>多源测速 + 安装"]
    end
    subgraph RT["捆绑运行时"]
        Node["node.exe + npm/pnpm"]
    end
    subgraph DSH["DeepSeek Harness 独立目录"]
        Web["dsh web<br/>127.0.0.1:随机端口/?token=..."]
    end
    UI -->|"加载本地 URL"| Web
    Host -->|"启动/终止进程树"| Web
    Upd --> Node
    Node -->|"npm install"| DSH
```

关键逻辑集中在 `Services/` 下:定位、托管、安装、插件、设置各一个类,UI 只负责窗口和对话框。这个划分后来被 Rust 版一对一移植,说明结构本身没有问题。

## 🪄 四个关键实现

### 1. 零 CLI 前置：自带运行时,首次启动才装 dsh

安装包只带 Node 运行时(`runtime/node.exe` 加 npm/pnpm),不捆绑 dsh。首次启动时,应用并行请求四个 npm 源的 `dist-tags`,按延迟选最快的一个,**顺带把版本号拿回来**,避免装完再查一次。

安装输出通过管道实时回显到启动日志,取消会终止整棵进程树,并有 15 分钟超时兜底。dsh 被装到**应用所在盘根目录**的 `DeepSeek Harness` 文件夹,和应用本体隔离:应用升级、重装都不会碰坏它。

> 这一步在 0.7 才定型。0.6 及以前安装包还捆着约 110MB 的 dsh,导致"发版即过时",也拖大了下载体积。

### 2. 端口与鉴权：`--port 0` 加一行正则

服务以 `--profile web --no-open --port 0` 启动,端口交给系统分配,永远不会撞端口。真正的坑在鉴权:dsh 0.1.2 起输出的 URL 带 `?token=...`,如果只取 `http://127.0.0.1:port` 会撞上 `authentication required`。

```csharp
private static readonly Regex UrlPattern =
    new(@"dsh web: (http://127\.0\.0\.1:\d+\S*)", RegexOptions.Compiled);
```

正则把整条 URL 连同 query 一起抓下来,再交给 WebView2。另一个细节是**工作目录设为用户主目录**,这样 dsh 能读到 `~/.env` 里的 `DEEPSEEK_API_KEY`,用户不必在 GUI 里再录一遍。

### 3. 崩溃自愈：坏插件不能拖垮整个服务

插件生态是 Harness 的核心,也是一个坏插件就能让服务起不来的原因。0.x 在 stderr 里做特征匹配:

- `plugin tree failed to load` / `fatal load failure` 判定为启动崩溃;
- 从日志里解析出肇事插件名;
- 卸载该插件,用安全配置重启,弹窗展示插件名和最近 60 行日志。

这套逻辑在 1.0 里被做得更彻底:不再"屏蔽",而是**卸载并清理五类残留**(见 Rust 篇),因为只屏蔽文件不动,下一次启动仍可能崩在同一个插件上。

### 4. 插件市场：三个来源,去重后落到本地缓存

v0.5 把插件发现做成聚合:DSH Market、npm 官方、npmmirror 三个来源,可单选也可叠加;同一插件按 **GitHub 仓库链接 + 作者**去重合并;列表持久化成 JSON,所有源都挂掉时还能看上次的缓存;搜索支持正则。装完插件自动重启服务生效。

对不熟 npm 的用户,这一步的价值是把"找插件"从翻 README 变成点列表。但它只负责发现和安装,不负责保证插件质量——这一点 0.x 和 1.0 都一样。

## 🧱 打包：自包含,但只限 Windows

- 目标框架 `net8.0-windows10.0.19041.0`,`WindowsPackageType=None`,免 MSIX;
- `WindowsAppSDKSelfContained=true` 加 `--self-contained true`,目标机器不需要预装 .NET 或 Windows App SDK;
- Inno Setup 安装器,`PrivilegesRequired=lowest`,不需要管理员权限,带开始菜单、桌面快捷方式和卸载程序;
- 构建脚本从 PATH 解析 `dotnet` / `node` / `npm` / `iscc`,不写死本机路径。

代价同样明显:自包含的 .NET 加 Windows App SDK 让安装包和安装后体积都不小,而这一切只换来一个平台。

## 🕰️ 0.1 → 0.7.2 的演进

| 版本 | 关键变化 |
| --- | --- |
| 0.1 | 首个版本:捆绑 Node 与 dsh,插件市场、崩溃自愈、自包含发布就位 |
| 0.4 | 多源自动择优,手动检查更新,进度可取消 + 15 分钟超时 |
| 0.5 | 插件市场多源化(DSH Market / npm / npmmirror)、按仓库 + 作者去重、离线缓存、正则搜索 |
| 0.6 | 一体化标题栏 + 黑底启动日志控制台 |
| 0.7 | 不再捆绑 dsh,首次启动自动安装;完整捕获鉴权 URL;修 dsh 0.1.2 认证问题 |

最后停在 **0.7.2**——源码现在存放在 Rust 仓库的 `legacy/` 下,作为历史保留。

## ⚠️ 为什么停在 0.7.2

不是功能做不下去了,是三条约束同时收紧了:

**其一,平台。** WinUI 3 只能覆盖 Windows,而"把 CLI 包成桌面应用"这件事在 macOS 和 Linux 上同样成立。为两个平台再写两套壳,成本不可接受。

**其二,体积。** 自包含 .NET 加 Windows App SDK,让一个本质上是"窗口 + WebView"的应用背着两百多 MB 运行时。用户感知不到这些依赖,只看到安装包很大。

**其三,依赖。** WebView2 要额外检测与安装;而"系统 WebView"在 macOS / Linux 上本来就有,继续绑死 WebView2 反而限制了可移植性。

于是 1.0 选择用 Rust + Tauri 2 重写:同样的业务逻辑,换成系统 WebView、原生二进制、三平台构建。这次重写不是"换个语言试试",而是把 0.x 里那些与语言无关的坑——SameSite Cookie、注入式工具栏、npm 版本偏斜、符号链接缓存、进程树清理——重新想了一遍。

## 📥 现在的正确入口

0.x 已经不再发版。要装桌面端,请用 Rust 版 1.0.x:

> 项目开源地址(欢迎 Star ⭐):

::github{repo="having5548/deepseek-harness-desktop"}

- Windows:Inno Setup 安装器或免安装版;
- Linux:`.deb`(依赖 WebKitGTK 4.1);
- macOS:未签名 DMG,首次需右键打开。

首次启动仍会自动安装 dsh,API Key 仍从 `~/.env` 读取——0.x 定下的使用方式,在 1.0 里没有变。

## 结语

0.x 是一次合格的探路:它证明了"零 CLI 前置 + 子进程托管 + WebView 渲染"这条路能走通,也把该踩的坑基本踩了一遍。它停在 0.7.2,不是失败,而是把接力棒交给了更合适的实现。

如果你正在考虑把自己的 CLI 工具包成桌面应用,0.x 的架构仍然值得参考;但如果你要的是"现在就能用、且三平台都有",直接看 Rust 版那篇。
