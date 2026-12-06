---
title: '补完 ACL 还是 Access is denied：Windows 完整性级别这道暗门'
published: 2026-12-06T22:00:00
description: '本地预览仓库里所有写操作集体撞墙。icacls 补权限显示 151831 个成功、22545 个失败，补完还是不行；真凶是 Mandatory Label 低完整性。一次两层权限模型的完整排障。'
image: '/images/covers/windows-acl-integrity-level.webp'
tags: [Windows, ACL, 完整性级别, PowerShell, 排障]
draft: false
lang: ''
---
# 补完 ACL 还是 Access is denied：Windows 完整性级别这道暗门

前阵子给博客仓库配本地预览。`H:\myweb.site\fuwari`，Astro 加 pnpm，`pnpm install --frozen-lockfile` 一路绿，1136 个包装完，看起来万事俱备。

然后所有写操作集体撞墙，`Access is denied`。

## 🔍 第一层：DACL 里根本没有你

用 `icacls` 看 `node_modules` 的权限，输出节选大意如下：

```text
node_modules
  BUILTIN\Users:(I)(RX)
  （其余条目略）
```

当前用户的条目，一条都没有。`RX` 是读加执行。写？没这回事。

先想用 PowerShell 的 `Set-Acl` 一把梭，当场撞墙：

```powershell
Set-Acl H:\\myweb.site\\fuwari $acl
# The process does not possess the 'SeSecurityPrivilege' privilege
```

改 SACL 需要管理员特权，这条路不动。换 `icacls`，老实得多，`/grant` 完直接 `EXIT=0`：

```powershell
icacls H:\\myweb.site\\fuwari /grant "a2736:(OI)(CI)F" /t
# 账号名换成你自己的
```

递归授权跑完，`icacls` 给了一行总结：`Successfully processed 151831 files; Failed processing 22545 files`。15 万个成功，听着挺美，我差点就收工了。

坏就坏在那 22545 个失败上。失败名单还很有品位：`node_modules`、`src`、`.git`，全是命根子。补完 ACL，一部分文件确实能写了，重点目录照旧拒写。

## 🧱 剩下的更妖：一个目录里的三种命运

修完第一层，现象从「全拒」变成了表演：

```powershell
Get-ChildItem H:\\myweb.site\\fuwari              # 能列，一项不少
Set-Content H:\\myweb.site\\fuwari\\__t.txt 'hi'   # Access is denied
New-Item -ItemType Directory H:\\myweb.site\\fuwari\\__probe    # 能建
Set-Content H:\\myweb.site\\fuwari\\__probe\\a.txt 'hi'          # 还能写
```

老文件能读不能写。新建的子目录，建完随便写。

当时我怀疑杀软、怀疑文件被哪个进程占着。都不是。

## 🚪 完整性级别：DACL 管不到的那道门

真相是 Windows 的权限模型有两层。DACL 之外，每个对象还带一个完整性级别（Low / Medium / High），进程也一样。进程在低档、对象在高档，写入直接拒——DACL 里给你 `F`（Full Control）也不好使。这套规则叫 no-write-up。

我的受控 shell 里进程被压在低完整性跑，工作区根目录也标了 Low，两边本来是配套的。偏偏 `fuwari` 这个子树当初落地时两样都没跟上：ACE 没有，标签也没有。没标签的对象默认按 Medium 算，于是怎么都够不着。

三种命运也齐了。新建目录由低完整性进程创建，标签自动落 Low，`icacls` 里能看到 `Mandatory Label\Low Mandatory Level:(I)(OI)(CI)(NW)` 这行，所以随便写；老文件没标签，等于 Medium，碰一下就拒。只补 ACL 不动标签，症状一模一样，你会白补一次。

### 修法，按顺序

```powershell
# 1. 先补 DACL（不需要管理员）
icacls H:\\myweb.site\\fuwari /grant "a2736:(OI)(CI)F" /t

# 2. 完整性级别压到和根目录一致，(OI)(CI) 让标签往下传
icacls H:\\myweb.site\\fuwari /setintegritylevel '(OI)(CI)Low'

# 3. 已有文件不会回头改标签，删掉重装，让它们带着新标签出生
Remove-Item -Recurse -Force node_modules
pnpm install --frozen-lockfile
```

`setintegritylevel` 到底能不能直接改已有文件的标签，这点我没验证，当时直接重装绕过去了，也就几十秒的事。修完跑探针，目录、文件、`node_modules` 三项检查全过。

## 🌀 第二现场：权限好了，dev server 还是躺平

```text
[astro] Unable to load your Astro config
spawn EPERM
  at ChildProcess.spawn (node:internal/child_process:458:11)
  at optimizeSafeRealPathSync (.../vite/dist/node/chunks/dep-BMIURPaQ.js:6938:3)
```

这回不是文件系统的事。Vite 的 `optimizeSafeRealPathSync` 要 spawn 子进程，受限环境一刀切掉。挪到完整权限的后台任务里跑，`astro v5.7.9 ready in 5328 ms`，4321 端口，齐活。

顺带一个连坐坑：esbuild 预打包要写 `node_modules/.vite/deps_temp_*/`，权限没修利索时报 `Failed to write to output file ... Access is denied`。dev server 起不来，先确认依赖真的重装干净了。

## ✅ 留下来两条规矩

能列不能写、新建又能写，先看 `icacls` 输出里的 `Mandatory Label` 行，别只盯 DACL。递归授权时 `Failed` 的计数比 `Successfully` 值钱——22545 个失败名单里全是关键目录的时候，那不是噪音。

改动全程留在 `H:\myweb.site\.acl-recovery\`，每条命令有日志（`acl-report-*.jsonl`），带回滚脚本。出事能撤，才敢放开跑。

这个坑在 [我的 DSH 使用记录](/posts/dsh-plugin-usage)里只占了一句话，这里把它摊开。那句话当时就是被它逼出来的。

那个目录里现在还躺着 `__t.txt`，内容是 `hi`。留着了，当我交给 Windows 权限模型的学费。
