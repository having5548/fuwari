---
title: '从 C#/WinUI 到 Rust + Tauri —— DeepSeek Harness 桌面端 1.0 大重写'
published: 2026-09-19T12:00:00
updated: 2026-12-04T20:53:02
description: '两周内把桌面壳从 C#/WinUI 3 推倒重写成 Rust + Tauri 2,横跨 Windows/macOS/Linux。记录 SameSite Cookie、哨兵主机、版本偏斜、暂存安装,以及 1.0.4/1.0.5 才补上的崩溃卸载与链接修复。'
image: '/images/covers/deepseek-harness-desktop-rust.webp'
tags: [DeepSeek, DeepSeekHarness, DshDesktop, Rust, Tauri]
draft: false
lang: ''
---
# 从 C#/WinUI 到 Rust + Tauri —— 桌面端 1.0 大重写

> 项目开源地址(欢迎 Star ⭐):

::github{repo="having5548/deepseek-harness-desktop"}

## 🔁 为什么推倒重来

上一版 DshDesktop 0.7.2 已经能用了:双击图标、自动装 dsh、把 Web UI 装进原生窗口。但它有两个绕不过去的问题:

1. **只跑 Windows。** 壳是 C# + WinUI 3 写的,macOS 和 Linux 用户完全用不了;
2. **背着一个约 200MB 的 .NET 运行时。** 本质上只是"拉起本地服务 + 内嵌 WebView",却要拖着整套 Windows App SDK。

所以 1.0 直接换语言重写:Rust + Tauri 2,版本号从 0.7.2 跳到 **1.0.0**。旧版的故事单独写在 [DshDesktop 0.x 那篇](/posts/deepseek-harness-desktop)里,这篇只讲重写之后的事。

截至 2026 年 12 月,版本已经到 **1.0.5**。功能与 0.7.2 对齐,另外多了几件只有重写才能做的事。

## 🧱 技术栈换了什么

| 维度 | 旧版(0.7.2) | 新版(1.0.5) |
|---|---|---|
| 应用外壳 | C# / WinUI 3 | **Rust / Tauri 2** |
| WebView | WebView2 | 系统 WebView:Windows WebView2 / macOS WKWebView / Linux WebKitGTK |
| 平台 | 仅 Windows | **Windows / macOS / Linux** |
| 随包运行时 | 约 200MB .NET + Windows App SDK | 原生二进制,不依赖 .NET |
| 数据目录 | `%APPDATA%\\DshDesktop` | 沿用旧目录,用户数据无缝继承 |

重写规模:桌面壳全部逻辑用 Rust 重实现,核心约 **2600 行**,配 **31 个单元测试**,覆盖 semver 比较、暂存安装校验、版本偏斜检测、shim 解析、符号链接安全删除、崩溃检测、插件来源解析等。

## 🏗️ 新架构

```mermaid
flowchart LR
    subgraph App["Tauri 应用 (Rust)"]
        Main["main.rs<br/>窗口 / 链接路由 / 单实例"]
        State["state.rs<br/>启动 / 安装 / 崩溃自愈状态机"]
        Cmd["commands.rs<br/>前端 invoke 接口"]
        Host["host.rs<br/>dsh web 子进程托管"]
        Inst["installer.rs<br/>暂存安装 / 校验 / 原子替换"]
        Reg["registry.rs<br/>多源测速"]
        Plug["plugins.rs<br/>插件市场"]
        Main --> State
        State --> Host
        State --> Inst
        State --> Plug
        Inst --> Reg
    end
    subgraph Runtime["捆绑运行时"]
        Node["node + npm + pnpm"]
    end
    subgraph Dsh["DeepSeek Harness 独立目录"]
        Web["dsh web 服务<br/>127.0.0.1:端口/?token=..."]
    end
    Inst --> Node
    Node --> Dsh
    Host --> Web
    Main -- "系统 WebView 直接导航" --> Web
```

模块划分基本是旧版 C# 服务的"一对一移植":

| 模块 | 职责 |
|---|---|
| `main.rs` | 主窗口、链接路由、单实例锁 |
| `state.rs` | 启动 / 安装 / 升级 / 崩溃自愈状态机 |
| `commands.rs` | Tauri 命令层(前端 `invoke` 接口) |
| `host.rs` | `dsh web` 子进程管理、鉴权 URL 解析、进程树清理 |
| `installer.rs` | 暂存安装 / 校验 / 整体替换 / 模块回退缓存自愈 |
| `registry.rs` | npm 多源并行测速 |
| `plugins.rs` | 插件市场多来源抓取 / 去重 / 卸载与残留清理 |
| `paths.rs` / `settings.rs` / `version.rs` | 跨平台路径、设置、简化 semver |

## 🎯 重写路上真正踩到的坑

### 1. 鉴权 Cookie 是 `SameSite=Strict`,iframe 方案直接判死刑

最反直觉的一条:**主窗口不能用 iframe 套壳。** dsh web 的鉴权 cookie 是 `SameSite=Strict`,跨站 iframe 永远带不上它。所以 WebView 必须**直接停在 dsh 服务页面上**,不能"外层套自己的页面、里面 iframe 嵌服务"。

这决定了整个 UI 架构:原生菜单被移除,应用自己的工具栏只能**注入**到 dsh 页面里。工具栏是一枚固定在顶部中央的毛玻璃胶囊(后退/前进/刷新 · 重连/浏览器打开 · 插件/设置/日志 · 检查更新),挡路时点箭头收成小手柄,跟随系统深浅色。

### 2. 工具栏怎么和应用通信?用 RFC 2606 的哨兵主机名

工具栏脚本运行在 `http://127.0.0.1:<port>` 这个远端来源上,而 Tauri 的 IPC capability 只授权本地来源——远端页面调不到 `invoke`。

解法是定义一个永远不会被解析的哨兵地址,按钮动作全走它:

```js
// toolbar.js:向 Rust 侧投递动作(不会真的弹窗)
window.open('https://dsh-desktop.invalid/plugins', '_blank', 'noopener');
```

Rust 侧在导航回调里识别这个主机名,翻译成真正的动作并拦掉窗口请求。因为给远端来源开 IPC 权限是危险的,这样既能通信,又完全不用放松权限。

```rust
const ACTION_HOST: &str = "dsh-desktop.invalid"; // RFC 2606 保留后缀

fn toolbar_action_for(url: &Url) -> Option<String> {
    let is_action_host = url.host_str()
        .map(|h| h.eq_ignore_ascii_case(ACTION_HOST)).unwrap_or(false);
    if !is_action_host { return None; }
    let action = url.path().trim_matches('/').to_string();
    (!action.is_empty()).then_some(action)
}
```

### 3. 更新完 dsh 反而坏了:版本偏斜 + 暂存安装

旧版直接装 npm 的 `latest`,但对 dsh 而言 **`latest` 可能比 `next` 更旧**;而 dsh 声明的依赖范围 `^0.1.5-rc.1` 会被 npm 解析到范围内最新的 `rc.2`。结果 CLI 停在旧版、插件包全升到新版,运行时插件立刻加载失败。

`installer.rs` 改成先解析**确切版本号**:取 `latest` 与 `next` 中较新者,且必须能解析成确切版本。安装方式也从"就地 `npm install`"改成 **暂存 → 校验 → 整体替换**:

1. 装到独立暂存目录 `.staging-<时间戳>`;
2. `verify_tree` 校验版本一致、且没有比 CLI 更新的插件包;
3. 通过后整体替换安装根目录,失败自动回滚,不留"半新半旧";
4. 更新前先彻底停掉 dsh 进程树,避免 Windows 文件锁。

### 4. "更新后必须删光重装"的真正原因:模块回退缓存

dsh 不把 in-box bundles 装进 profile,而是用 `$DSH_HOME/profiles/node_modules` 这个**符号链接农场**把依赖闭包暴露给每个 profile。替换安装目录后链接可能缺失或悬空,profile 就解析不到,启动报 `Cannot find package '@deepseek-ai/dsh-client-ui-…'`。

现在每次安装/升级成功都会重置该缓存,启动自检也会校验并自动清除——**逐项删链接、绝不递归跟进符号链接**,不会误删真实安装目录。那个"更新后必须手动删光 `%USERPROFILE%\\.dsh`"的偏方,可以退休了。

### 5. 崩溃插件:从"屏蔽"到"卸载并清残留"(1.0.4)

0.x 时代的自愈是"检测到坏插件就卸载、重启",但 1.0.3 及以前的处理只是把插件标记为禁用,文件仍留在原处。问题在于:插件目录、依赖版本和 profile 状态都没变,下一次启动仍可能崩在同一个插件上。

1.0.4 把它做成真正的卸载,并清理五类残留:插件包目录、pnpm store 条目、模块回退缓存里的同名包、profile 下的插件数据目录,以及 `package.json` 里 `dependencies` 与 `dsh.profile.bundles` 中的登记。删除前用 `symlink_metadata` 判定,防止顺着链接误删共享依赖。

同一版还删掉了"恢复"按钮:恢复一个刚刚导致崩溃的插件几乎必然再次崩溃,不如保留只读历史 + "清空记录"。

### 6. 两个"点了没反应"(1.0.5)

1.0.5 只修了两个交互问题,但都直接影响可用性:

**其一,插件市场的「安装」按钮没反馈。** Tauri 2 会自动把 Rust 命令参数转成 camelCase,而旧前端还在传 snake_case 的 `install_spec` / `package_name`。参数名对不上,命令直接报错,按钮却什么都不显示——现在前端改传 `installSpec` / `packageName`,失败时按钮上直接显示 `失败 ✗` 2.5 秒。

**其二,聊天里的链接点不动。** dsh 消息里的链接常是 `target="_blank"`,而 `on_new_window` 回调如果在主线程里等待,点击后会有明显卡顿才交给系统浏览器。1.0.5 在页面加载完成后把聊天区链接改写成 `window.open`,并给导航兜底加独立线程,才让"点一下立刻打开"成立。

## 📦 跨平台构建与分发

| 平台 | 产物 |
|---|---|
| Windows 10/11 x64 | Inno Setup 安装器(无需管理员权限)+ 免安装版 |
| Ubuntu 22.04+ / Debian 12+ / UOS 1070 / deepin 23 | `.deb`(依赖 `libwebkit2gtk-4.1-0`、`libgtk-3-0`) |
| macOS(Apple Silicon) | `.dmg`(未签名,首次需右键打开) |

构建上的几个取舍:

- **静态链接 rustls**,Linux 包不依赖系统 OpenSSL;
- **pnpm 固定 11.x**:pnpm 12+ 会以 9 份各约 42MB 的重复二进制塞进包,把运行时从约 19MB 膨胀到约 398MB;
- `Cargo.toml` 的 release 配置:`strip = true` + `lto = true` + `codegen-units = 1`;
- 三平台 GitHub Actions 矩阵自动构建并上传产物。

## 🕰️ 1.0.x 版本速览

| 版本 | 关键变化 |
|---|---|
| 1.0.0 | 整体重写为 Rust + Tauri 2,首次跨平台;功能对齐 0.7.2;31 个单元测试 |
| 1.0.1 | 修复子进程控制台闪窗;支持跨盘复用旧安装 |
| 1.0.2 | 无条件使用 GUI 子系统,前台保证只有应用窗口 |
| 1.0.3 | 接管外链;原生菜单换成注入式毛玻璃悬浮工具栏 |
| 1.0.4 | 崩溃插件改为卸载 + 五类残留清理;删除"恢复"按钮 |
| 1.0.5 | 修复插件安装参数名与失败反馈;修复聊天链接点击 |

## 📥 上手

1. 在用户主目录创建 `.env`:`DEEPSEEK_API_KEY=sk-xxxx`
2. 到 [Releases](https://github.com/having5548/deepseek-harness-desktop/releases) 下载对应平台安装包
3. 双击打开,首次启动自动装好 dsh,之后当普通软件用

## 💭 一点感想

换成 Rust + Tauri,最直观的收益是**体积**和**跨平台**;但真正花时间的是平台无关的业务逻辑——鉴权 Cookie 的约束、npm 版本偏斜、符号链接缓存、进程树与窗口清理。这些问题不会因为换语言消失,反而因为"从零重实现一遍"被逼着彻底想清楚。

1.0.4 和 1.0.5 这种小版本更说明问题:大重构解决的是"能不能跨平台",而"点了没反应""崩了还崩"这类细节,只能靠真实使用一点点磨。现在这一版已在 Windows / Ubuntu / macOS 上跑通,欢迎下载试用、提 Issue。
