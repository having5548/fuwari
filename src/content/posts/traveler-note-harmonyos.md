---
title: 从 Kotlin 到 ArkTS：旅行者便签的鸿蒙移植手记
published: 2026-12-05T20:00:00
updated: 2026-12-05T20:00:00
description: '把 TravelerNote 的 Android 版搬到 HarmonyOS 的完整记录：hap 工程怎么搭、ArkTS 收掉了哪些自由度、5003 从哪来、@Builder 为什么不刷新，以及还没接通的自动签到。'
image: '/images/covers/traveler-note-harmonyos.webp'
tags: [HarmonyOS, ArkTS, TravelerNote, 原神, 开源]
draft: false
lang: ''
---
# 从 Kotlin 到 ArkTS：旅行者便签的鸿蒙移植手记

> 项目开源地址（欢迎 Star ⭐）：

::github{repo="having5548/TravelerNote"}

> 鸿蒙工程在仓库的 [hap/ 目录](https://github.com/having5548/TravelerNote/tree/main/hap)。Android 版已经单独写过一篇（[旅行者便签：把原神签到和实时便签塞进手表](/posts/traveler-note)），这篇只讲鸿蒙端。

安卓版跑了半年多，功能基本齐了，手边又正好有台鸿蒙设备，于是动了移植的念头。真正动手才发现，「把 Kotlin 翻译成 ArkTS」这件事，难点不在语法，而在 ArkTS 故意收掉的那部分自由度：没有 `any`、没有对象字面量类型、没有 data class 的 `copy`，连 `JSON.stringify` 一个 `Map` 都不行。

这篇按实际动手的顺序记一遍：工程怎么搭、哪些地方被编译器按着头改、5003 是怎么来的、界面为什么不刷新，以及哪些功能到现在还没接通。

## 🧱 先让骨架能构建，再搬逻辑

我把移植拆成了两步，提交记录里也看得到：第一个提交 `db8db83` 只做一件事——让一个空壳 hap 能构建、能装、能打开；第二个提交 `f3c4983` 才把核心逻辑和界面整块搬进来。

这么拆不是因为优雅。鸿蒙的构建链和安卓差得足够多，先确认「能出包」再写业务，能省掉大量把构建报错和业务 bug 混在一起猜的时间。

工程本身很素。`oh-package.json5` 的 `dependencies` 是空的，整个 hap 没有引入任何第三方库；`build-profile.json5` 里 `compatibleSdkVersion` 是 `5.0.0(12)`，`runtimeOS` 为 HarmonyOS，`strictMode` 开了 `caseSensitiveCheck` 和 `useNormalizedOHMUrl`；`module.json5` 的 `deviceTypes` 只有 `phone`，权限只申请了一个 `ohos.permission.INTERNET`。

技术栈的替换大致是这样：

| 安卓版 | 鸿蒙版 |
| --- | --- |
| Kotlin + View/XML | ArkTS + ArkUI 声明式 |
| OkHttp / Retrofit | `@kit.NetworkKit` 的 `http.createHttp()` |
| Gson + org.json | 自己写的 `J` 取值工具 |
| SharedPreferences | `preferences`（一个文件一个实例） |
| WorkManager 定时任务 | `workScheduler`（还没接通，见后文） |
| WebView + JS 注入 | `Web` 组件 + `javaScriptProxy` |
| zxing 渲染二维码 | ArkUI 自带的 `QRCode` 组件 |
| 第三方 RSA 库 | `cryptoFramework` |

最后规模是 37 个 `.ets` 文件，一万行出头：`core/` 15 个、`pages/` 12 个、`store/` 8 个，再加一个 `EntryAbility`。最大的三个文件是 `Models.ets`（1067 行）、`Index.ets`（971 行）、`GachaPage.ets`（821 行）。

## 🧩 ArkTS 收掉的那些自由度

`core/Models.ets` 有 1067 行，里面大概一半在做同一件事：从接口返回的 JSON 里把字段一个个取出来。原因是 ArkTS 不允许 `any`，也不允许拿对象字面量当类型，所以既不能像 Kotlin 那样 `gson.fromJson(json, Foo::class.java)` 一步到位，也不能写 `JSON.parse(str) as Foo`。

于是照着 org.json 的 `opt*` 语义写了个小工具 `J`：`J.root(s)` 负责解析，`J.obj(node, 'data')` 取对象，`J.arr(node, 'list')` 取数组，取不到就给默认值。整条数据层都靠它撑着。

被收掉的还有这几样：

- **data class 的 `copy`**：角色详情要把列表接口和详情接口的两份数据合并，只能手工 new 一个对象，把字段一个个填过去（`core/Characters.ets` 里留了注释说明）。
- **`JSON.stringify(Map)`**：设备指纹注册要传 `ext_fields`，只能手工拼 JSON 字符串（`core/DeviceFp.ets`）。
- **同步阻塞**：Kotlin 那边一个 object 一路同步调下去很舒服，ArkTS 这边所有网络方法都得是 `async`；`Thread.sleep` 式的重试也改成 `Promise + setTimeout`。`core/NetRetry.ets` 的退避是 400ms / 1200ms / 2500ms 三次，而且只对「连不上、超时、连接被重置」这类临时错误重试，别的错误直接失败——免得对着一个 5003 傻等三次。

正则这块是延续了安卓端踩过的坑。那次是量词修饰零宽断言的写法在桌面 JVM 上能编译（会误导排查），到 Android 上却不可靠；更要命的是正则写在 `object` 的初始化里，类初始化失败抛的是 `ExceptionInInitializerError`，`catch (Exception)` 接不住，整个 Activity 直接起不来。所以鸿蒙端沿用同一条规矩：正则用时才编译，每个 `replace` 都套 `try/catch`，失败就原样返回。公告正文里那些 `vertical-align:middle` 的内联样式和 rem 字号，都是这么处理的。

## 🔐 5003 从哪来：凭证、指纹、版本号

米游社的接口对「你像不像官方 App」查得很细。鸿蒙端踩的坑基本都落在这三处。

**凭证。** `store/CookieStore.ets` 有 574 行，核心是按账号隔离：每个账号一份 `session_<id>`，设备标识全局共用一份 `device`。`normalize()` 优先用 `login_ticket` 换 `stoken`，新接口 `exchangeTokenByStoken` 失败会回退到旧的 `fetchCookieTokenByStoken` / `fetchLtokenByStoken`——两个都留着，是因为不同时期注册的老账号走新接口会失败。`ensureFreshTokens()` 加了 2 小时节流，免得每次刷新首页都去换一遍 token。

**设备指纹。** 鸿蒙没有 `Build.MANUFACTURER` / `Build.MODEL` 这类字段，只能填占位品牌。流程和 Snap.Hutao 一致：本地随机生成 13 位 hex，去 `public-data-api/device-fp/api/getFp` 注册一次，结果缓存 7 天。没注册过的指纹会被判成异常，直接 5003。

**版本号。** `x-rpc-app_version` 必须和 UA 里声明的版本对得上，不然也是 5003。`core/ApiConst.ets` 里 BBS 是 2.106.2、passport 是 2.90.1、record 是 2.95.1，几个值各管各的接口，改的时候得一起看。

还有一个和风控直接相关的细节：工具页那个内嵌的米游社工具箱网页，必须把 UA 伪装成安卓米游社 App（`setCustomUserAgent` + 注入 cookie + 跑一段 SDK shim）。`pages/ToolsPage.ets` 里的注释写得很直白——暴露 HarmonyOS 标识会触发风控。

存储这块要说实话：鸿蒙端的凭证是**明文**存在 `preferences` 里的，安卓那边部分用了 EncryptedSharedPreferences。README 里标了这一点，介意的人自己权衡。

### 接口还会悄悄改：元素字段从数字变成英文名

某天角色卡上的元素图标突然全空，详情面板里的元素也不显示。翻接口返回才发现 `element` 字段从数字 id 变成了 `Cryo` / `Hydro` 这样的英文名——上游改回去了，文档一个字没提。

修法不是简单改成读字符串，而是加了一个 `elementCode()` 做归一化：数字和英文名都认，统一映射成内部 id。这种「两套输入都要认」的写法在第三方客户端里几乎是必修课，谁也不知道它什么时候又改回去。

## 🖥 界面与交互：三个查了很久的坑

**第一个是 `@Builder` 的值参数不参与差分。** 现象特别无辜：首页的实时便签、米游币、旅行日历怎么刷新都不变，日志也不报错。定位到 `dd5146e` 那个提交才明白——我把卡片抽成了 `@Builder` 方法，参数是值传递，而 ArkUI 的差分更新只跟踪状态变量本身，值参数不参与差分，所以父组件状态变了，Builder 里的 UI 也不会重建。改法就是把卡片内联回 `build` 里。记下来给后来人：「抽个 Builder 函数」这个直觉，在需要随状态刷新的地方会咬人。

**第二个是生命周期和单位。** 暗夜模式如果在 `onCreate` 里应用，会被系统忽略，结果设置页显示「已开启」而界面还是亮的；挪到 `onWindowStageCreate` 才正常（`139e667`）。同一个提交里还修了避让：全屏之后 `getWindowAvoidArea` 返回的是像素，布局要的是 vp，得除以 `display.getDefaultDisplaySync().densityPixels`，再写进 AppStorage 给各个页面用。

**第三个是背景图上的可读性。** 鸿蒙端没有安卓那套磨砂 / 亚克力材质，就是背景图加一层遮罩，所以遮罩取值要克制：`pages/Ui.ets` 里正文遮罩 `#8C000000`、底栏遮罩 `#59000000`；主题色在「跟随系统」时直接回落成蓝色（鸿蒙这边没做动态取色）。这几处都是对着真机一点点调的，不是算出来的。

人机验证的做法值得单独提一句。`CaptchaPage` 的 Web 初始 `src` 是 `about:blank`，挂上控制器之后才用 `loadData` 塞入极验页面，base URL 给米游社域名；`javaScriptProxy` 的名字仍然叫 `Android`，因为注入的那段 HTML 是按这个名字写的。返回值不靠回调层层传，而是用 `@StorageProp('captcha_validate')` 配 `@Watch`，把 `router.pushUrl` 包成一个 Promise，调用方 `await` 一下就能拿到 `validate`。geetest v4 和 v3 都兼容，靠 `challenge` 是否为空串区分。

登录页同理：扫码登录的二维码直接用 ArkUI 的 `QRCode` 组件渲染，不用引第三方库，`setInterval` 轮询状态；短信登录的密码加密走 `cryptoFramework` 的 RSA1024|PKCS1，公钥模数硬编码在 `core/Rsa.ets` 里。

## ⏰ 还没接通的部分：自动签到

这里得坦白一个现状：**鸿蒙端目前不会自动执行游戏签到。**

`core/MiyouApi.ets` 里的 `signLuna` 是完整实现了的，但整个工程没有任何 UI 调用点——首页只查状态（`event/luna/info`），显示今日已签还是未签；社区签到按老规矩只给一个手动按钮；补签是可用的，遇到极验会先尝试无感打码，失败再拉网页手验。

`store/BackgroundEngine.ets` 把 `workScheduler` 的调度也写好了（固定 `workId`、每天重复一次、`abilityName` 指向 `WorkSchedulerExtension`），但 `module.json5` 里没有声明 `extensionAbilities`，对应的 `WorkSchedulerExtensionAbility` 也没写，`schedule()` 至今没有调用点。首页那张签到卡上还挂着「自动」徽章，严格说现在是名不副实的。

下一步有两个选择：把扩展 Ability 补上，让它真的能在后台跑；或者先把徽章摘掉，别让人以为它在自己签。我倾向前者，但得先把鸿蒙后台任务的电量策略摸清楚再动手。

## 📦 打包、签名与鸿蒙端现状

出包流程 README 里写了：`hvigorw assembleHap --mode module -p product=default --no-daemon`，产物是 `entry-default-unsigned.hap`，再用 `hap-sign-tool.jar` 本地签名（`-mode localSign -keyAlias app -signAlg SHA256withECDSA`），`hdc install -r` 装到机上。签名材料放在 `hap/sign/`，从 `b90c549` 那个提交起就不入库了。

版本号在 `hap/AppScope/app.json5`：`versionName 1.3.3`、`versionCode 31`，和安卓端保持同一个版本号——两边功能不对等，但版本号对齐，看版本就知道是不是同一批改动。

鸿蒙端现在有什么、缺什么：

| 功能 | 鸿蒙端状态 |
| --- | --- |
| 米游社登录（扫码 / 短信） | ✅ |
| 角色列表与详情面板 | ✅ |
| 实时便签（树脂 / 委托 / 派遣） | ✅ |
| 旅行日历（7 列签到格） | ✅ |
| 祈愿记录（SToken 增量 / 全量、UIGF 导入导出） | ✅ |
| 游戏资讯、B 站动态 | ✅ |
| 社区签到（手动）、补签 | ✅ |
| 游戏签到自动执行 | ❌ 调度未接通 |
| 旅行工具（内嵌工具箱） | ⚠️ 组件已移植，未挂入口 |
| 背景材质（磨砂 / 亚克力） | ❌ 只有背景图 + 遮罩 |
| 平板适配 | ❌ `deviceTypes` 只有 `phone` |
| 手表同步 | ❌ |

另外，首启引导的同意语鸿蒙端用的是短句「我同意上述条款」（安卓是完整长句），输入框用了 `$$` 双向绑定，免得输入法提交事件丢失。

## 🧭 写在最后

给想从安卓往鸿蒙搬的人几句实话：

1. 先让空壳能构建，再搬逻辑。鸿蒙的构建链和安卓差得比想象中多。
2. ArkTS 的限制会集中在数据层。开工前先写好一个取值工具（我这里是 `J`），后面几百个字段都靠它。
3. 别照抄 UA、版本号、设备指纹这些「看起来无关紧要」的常量，风控会教做人。
4. 生命周期和单位要重新学一遍：`onCreate` 不是 `onWindowStageCreate`，px 不是 vp。
5. 生态差距最直观的体现是第三方库：安卓端随手能用的东西，鸿蒙端常常得自己写——这次 37 个文件零依赖，一半是被逼出来的。

---

项目是 GPL-3.0，非官方第三方工具，与米哈游无任何关联；自动签到这类行为可能违反服务条款，风险自负。如果你也在做类似的多端移植，欢迎来仓库的 [hap/ 目录](https://github.com/having5548/TravelerNote/tree/main/hap)翻源码。
