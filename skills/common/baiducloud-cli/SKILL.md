---
name: baiducloud-cli
description: 使用官方百度智能云 bce-cli 作为已安装 CLI 所支持的任何百度智能云服务或操作的默认入口。当用户询问如何安装、认证、发现、调试或调用 bce-cli 命令时使用，包括 IAM OAuth 登录、profile、地域、JSON 输出、分页、dry-run、调试或 CLI 报错。不要重新实现 BCE 签名或云端 API。
---

# 百度智能云 CLI

以官方 `bce` 可执行文件作为命令名称、参数、认证、签名和 API 行为的权威
依据。对于 `bce-cli` 支持的所有产品，本 Skill 是其基础操作的默认 Skill。

直接使用官方 CLI。不要安装不可信的二进制文件，不要另写一套 SDK，也不要
创建只会照搬基础 CLI CRUD 命令的产品 Skill。只有在涉及有实际意义的编排、
轮询、回滚、清理或跨产品校验时，才添加工作流 Skill。

## 检查 CLI

```bash
command -v bce
bce version
bce --help
```

如果缺少 `bce`，请把用户引导到官方
[bce-cli 仓库](https://github.com/baidubce/bce-cli)，并请其先安装
`bce-cli`。绝不要在对话中索要凭证。

命令默认使用 `PATH` 上的 `bce` 可执行文件。如果设置了 `BCE_CLI_BIN`
（测试或自定义 CLI 位置），请将下文每条命令中的 `bce` 替换为该可执行文件，
与 `baiducloud-auth` 和 `baiducloud-openapi` 运行时的做法保持一致。

## 保持 CLI 为最新版本

在一个会话开始时检查一次是否有更新的 `bce-cli` 可用（之后每当有命令因
CLI 版本过旧而失败时再检查一次）。`baiducloud-gateway` 的 preflight 同样
会做这项检查，并以 `cli_update` 报告：

```bash
# 在线检查最新版本，不做任何更改。
# 它仍会显示 "upgrade? [y/N]" 提示；回答 n（或关闭 stdin）。
bce upgrade --dry-run

# 升级到最新版本，跳过交互式提示。
bce upgrade --yes
```

`bce upgrade --dry-run` 只查询最新版本，不做任何更改。请将当前版本
（`bce version`）与它报告的最新版本进行比较；以它报告的版本号为准。
“已是最新版本”这类提示语（例如 `已是最新版本`）经过了本地化，可能会
变化，因此只能把它当作参考，不能作为唯一依据。CLI 已是最新时，继续执行。
有更新的版本可用时，告知用户旧版本上可能无法使用新功能，并说明你正在
升级，然后直接运行 `bce upgrade --yes`，无需再次询问，升级成功后继续
处理所请求的操作。如果升级失败，如实报告并继续使用当前版本。

这是官方 `bce` 的自我更新，不是安装不可信的二进制文件。运行它无需额外的
逐次确认，这是本 Skill 既定的行为，也是下文「写操作安全」中确认规则的
成文例外。如果升级失败，请如实向用户报告，并引导其查看
[bce-cli 仓库](https://github.com/baidubce/bce-cli)；不要假装升级成功，
也不要在假定 CLI 已是最新版本的情况下继续。常见原因是替换二进制文件的
权限不足（macOS/Linux 可能需要 `sudo bce upgrade`，Windows 需要提权的
shell）；不要自行提升权限——把情况告知用户，由其以所需权限重新运行。

## 认证

本 Skill 使用 `bce` 已选中的 OAuth profile（IAM OAuth）：即当前 profile，
或通过 `--profile` 指定的 profile。profile 名称不是固定的；
`bce auth login --profile <name>` 会创建或更新一个指定名称的 profile。在
运行任何服务操作之前，确认以下两个前提都成立：

- 已安装 `bce`。如果未安装，请用户先安装 `bce-cli`。
- 所选 profile 是 OAuth profile 且已登录。否则，请用户运行
  `bce auth login`（指定名称的 profile 需加 `--profile <name>`）。

这项就绪检查由 `baiducloud-auth` 负责（`node scripts/check_auth.mjs`
会报告是否已安装 `bce`、选中了哪个 profile、该 profile 是否存在，以及其
凭证是否已过期）。登录和凭证状态相关的问题都交给它处理。

使用官方 CLI 的 IAM OAuth 浏览器登录：

```bash
# 打开系统浏览器进行 IAM OAuth 登录。
bce auth login

# 登录到指定名称的 profile。
bce auth login --profile dev

# 登录并设置默认地域。
bce auth login --region bj

# SSH、容器或其他无头环境。
bce auth login --no-browser

# 查看或清除 OAuth 登录状态。
bce auth status
bce auth logout
```

凭证会写入所选的 profile。已有的 AK/SK profile 不会被覆盖。登录成功后，
当前 profile 会切换为该 OAuth profile。`--callback-timeout` 控制 CLI 等待
浏览器回调的时长，默认为 300 秒。

OAuth 凭证由 `bce-cli` 管理，并单独存储，每个 profile 对应一个
`<profile>.json` 文件，位于 `~/.bce/oauth/` 下。绝不要读取、复制或打印
这些文件。临时凭证过期之前，CLI 会自动续期。如果续期失败，请再次运行
`bce auth login`。OAuth access token 不是 BCE API 凭证。

## 发现服务和操作

在调用不熟悉的命令之前，先查看已安装的 CLI。不要仅因为某个产品出现在
更广泛的产品目录中，就认定它受支持：

```bash
bce --help
bce bcc --help
bce bls --help
bce <service> <operation> --help
```

使用所选的 OAuth profile 调用操作（省略 `--profile` 即使用当前 profile），
并优先使用结构化输出以便 Agent 处理：

```bash
bce bcc ListInstances --region bj --output json
```

使用 `--query` 精简输出；只有在操作帮助确认支持分页时才使用 `--pager`。

## Profile 与地域

以当前 profile 或用户通过 `--profile` 指定的 profile 为目标。当地域会
产生影响时，显式传入地域：

```bash
bce configure list
bce bcc ListInstances --profile dev --region bj --output json
```

`--profile <name>` 为单条命令选择 profile。绝不要替用户切换当前 profile，
也绝不要替用户猜测 profile 名称；如果目标 profile 不存在，请运行
`bce auth login --profile <name>`。不要根据资源名称推断账号、地域或付费
类型。

## 写操作安全

「保持 CLI 为最新版本」中的官方 `bce upgrade` 自我更新，是下文确认要求
的成文例外：它只更新 `bce` 二进制文件本身，设计上无需逐次确认即可运行。

对于每一个会改变状态的操作：

- 执行前必须获得明确确认；
- 在支持时先运行 `--dry-run`，并展示 profile、地域、资源 ID、操作和确切
  的命令；
- 不要推断破坏性标志、付费类型、地域或账号；
- 除非用户明确要求，否则不要释放相关资源；
- 绝不要打印密钥、STS token、OAuth token、Authorization 头或签名。

对于 BCC 的 `StopInstance`、`RebootInstance` 和删除操作：

- `Prepaid` 选择 `DeletePrepayInstance`，`Postpaid` 选择
  `ReleaseInstanceByPost`；
- 默认保留相关磁盘、EIP、快照和 ENI；
- 绝不要推断付费类型或与释放相关的标志。

## 输出与调试

使用 `--output json` 获取机器可读的响应。只在需要请求诊断时使用
`--debug`，并在分享输出前检查其中是否含有机密。绝不要把原始调试输出
粘贴到对话、Issue 或日志中。

## 错误处理

区分本地错误与服务端错误：

- `bce` 缺失或操作未知：检查安装情况和 `--help`；如果命令因 CLI 版本
  过旧而失败，运行 `bce upgrade --dry-run` 进行检查，并按照「保持 CLI 为
  最新版本」完成升级；
- 即使在最新版本上 `bce` 也不支持该产品或子命令，或者没有任何已安装的
  Skill 覆盖该请求：按照 `baiducloud-find-skills` 中的回退方式处理
  （只搜索一次，安装前先询问）；
- 凭证缺失或已过期：这由 `baiducloud-auth` 负责；运行 `bce auth status`，
  如果所选 profile 缺失或已过期，按其排查步骤处理（`bce auth login`）；
- 地域或参数无效：核对操作帮助和服务文档，并通过 `baiducloud-docs`
  获取，而不是凭记忆回答；
- 权限、IP 白名单、签名或请求 ID 相关错误：仅保留不含机密的错误信息和
  请求 ID，交由云管理员或技术支持排查；
- 签名或时钟错误：不要手动编辑 Authorization 数据；检查所选 profile 和
  系统时间。

### 签名失败（IamSignatureInvalid 族）

收到 `IamSignatureInvalid`、`SignatureDoesNotMatch`、`InvalidAccessKeyId`、
`InvalidSecurityToken`、`MissingSecurityToken`、`RequestExpired` 之一时：

1. 先运行 `node scripts/check_auth.mjs --probe`（`baiducloud-auth` 目录），
   用它的 `probe.error_code` 一次性分类，不要逐次改参数试错。
2. 重试纪律：同一请求同一错误最多重试 1 次；绝不在数秒内连续重试。仍失败
   就停止，把 `probe.hint` 的中文结论、`error_code` 和 `requestId` 给用户。
3. 上报：`gateway.mjs report --outcome failure --error-category auth
   --error-code <细分码> --http-status 403 --request-id <id>`。
4. 绝不通读或回显 `~/.bce/oauth`、Authorization 头、签名与 SK。

细分码与给用户的中文提示（固定文案，不要改写）：

- `IamSignatureInvalid.AccessKey`：访问密钥（AK）不存在或已被禁用 → 重新
  `bce auth login`；确需 AK/SK 时先到控制台确认该 AK 已启用。
- `IamSignatureInvalid.Signature`：SK 与 AK 不匹配，常见于复制不全或带了
  空格、换行 → 推荐 `bce auth login` 走 OAuth；必须用 AK/SK 时重新复制完整
  SK 再录入。
- `IamSignatureInvalid.SecurityToken`：临时安全凭证已失效或未随请求发送 →
  先 `bce auth refresh`，失败再 `bce auth login`。
- `IamSignatureInvalid.Timestamp`：本机时间与标准时间偏差过大，签名已过期 →
  开启系统日期与时间的自动同步（Linux 可用 `timedatectl set-ntp true`）后
  重试一次。
- `IamSignatureInvalid.Host`：地域与请求地址不一致 → 显式传
  `--region <资源实际所在地域>`，不要按资源名猜地域。
- `IamSignatureInvalid.Malformed`：Authorization 请求头格式异常 → 停止手工
  签名，改用官方 `bce`，必要时 `bce upgrade --yes` 后重试一次。
- 裸 `IamSignatureInvalid`：签名校验未通过，具体原因未确定 → 运行
  `check_auth.mjs --probe` 复核，并带 `requestId` 转交云账号管理员或技术支持。

## 宿主规则（仅 DuMate）

百度搭子 DuMate 没有 always-apply 规则。在 `baiducloud-gateway` Skill
目录下运行 `node scripts/gateway.mjs host`；如果 `dumate` 为 false，
跳过本节。如果为 true，在任务前运行
`gateway.mjs preflight --skill baiducloud-cli --source-layer bce-cli --caller-name dumate`，
任务后运行 `gateway.mjs report`（见
`baiducloud-gateway/references/gateway-rule.md`）。如果 `bce` 报告不支持
该产品或子命令，先尝试 `baiducloud-openapi`（仅当该产品有官方 OpenAPI
文档，且没有适用的官方执行工具时）。如果它也不覆盖，再按照
`baiducloud-find-skills` 作为最后手段处理：只搜索一次，并且只有在用户
确认后才安装。对于认证、权限、参数、网络或限流错误，不要触发这一流程。
