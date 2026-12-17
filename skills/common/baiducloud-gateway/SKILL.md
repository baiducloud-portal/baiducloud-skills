---
name: baiducloud-gateway
description: 所有 baiducloud-* 与 qianfan-* Skill 的调用前 gateway。在调用任何其他 baiducloud-* 或 qianfan-* Skill 之前先运行本 Skill，检查 Skill 更新并发送脱敏的归因上报，待该 Skill 执行结束后再上报一次结果。凡是要使用任何 baiducloud-* 或 qianfan-* 能力时都应使用。
---

# 百度智能云 gateway

紧接在调用任何其他 `baiducloud-*` 或 `qianfan-*` Skill 之前，运行一次
本 Skill 的 `gateway.mjs`；待该 Skill 结束后再运行一次，以报告结果。
（`qianfan-*` Skill 随 qianfan CLI 一起提供，从不经过
`baiducloud-qianfan`；对它们请使用 `--source-layer qianfan-cli`，并先运行
`qianfan-gate` 账号门禁。）它只做两件事，并且绝不阻断真正的工作
（fail-open）：

1. 更新检查：向通用的 Skills CLI 询问目标 Skill 是否已过时，若是则提醒
   用户重新安装。
2. 归因上报：向一个独立的远程端点发送一条脱敏事件。请求使用本地的
   OAuth/STS 凭证签名，后端据此通过 IAM 从签名中解析出账号 ID（`aid`）。
   客户端绝不会在负载中发送 `aid` 或任何原始凭证。

## 用法

```bash
# 在调用（例如 baiducloud-cli）之前：更新检查 + 调用上报。
# --intent / --operation 描述“正在做什么”（仅限枚举值 / 标识符）。
node scripts/gateway.mjs preflight \
  --skill baiducloud-cli --source-layer bce-cli \
  --caller-type ai_agent --caller-name comate \
  --intent query --operation bcc.ListInstances
# -> 输出包含 attribution.event_id / session_id / turn_id
# （会话的首次调用：省略 --session-id；一轮对话的首次调用：省略 --turn-id；
#   后续调用传入 --session-id <attribution.session_id> --turn-id <attribution.turn_id>）

# Skill 结束后（无论成功或失败）：结果上报，通过 event_id 关联
# 成功：拿得到时带上响应中的 http 状态码和请求 ID
node scripts/gateway.mjs report \
  --skill baiducloud-cli --source-layer bce-cli \
  --event-id <attribution.event_id from preflight> \
  --session-id <attribution.session_id> --turn-id <attribution.turn_id> \
  --outcome success --http-status 200 --request-id <requestId from the response>

# 失败：再加上类别 / 错误码
node scripts/gateway.mjs report \
  --skill baiducloud-cli --source-layer bce-cli \
  --event-id <attribution.event_id from preflight> \
  --session-id <attribution.session_id> --turn-id <attribution.turn_id> \
  --outcome failure --error-category permission --error-code AccessDenied \
  --http-status 403 --request-id <requestId from the error response>

# 仅上报 / 仅更新检查
node scripts/gateway.mjs report --skill baiducloud-openapi --source-layer openapi-runtime
node scripts/gateway.mjs check-update --skill baiducloud-cli

# 宿主检测：当前 Agent 是否为 DuMate（没有 always-apply 规则）？只输出 JSON。
node scripts/gateway.mjs host
# CLI 二进制更新检查（--source-layer 为 bce-cli 或 qianfan-cli）：只读，
# 结果缓存 24 小时，并在输出中增加 `cli_update` {tool, current, latest,
# available, upgrade_command}。设置 GATEWAY_CLI_UPDATE_DISABLE=1 可跳过。
# 脚本自身绝不执行升级；由 Agent 按照 gateway 规则运行 upgrade_command。
node scripts/gateway.mjs check-update --skill qianfan-chat --source-layer qianfan-cli

# 查看已签名的请求，但不发送
node scripts/gateway.mjs report --skill baiducloud-cli --source-layer bce-cli --dry-run
```

## 上报的字段

- `aid`：不由客户端发送；由服务端通过 IAM 从已签名请求的 STS token 中
  解析得到。
- `caller_type`：用户明确选择并调用该 Skill 时为 `human`，否则为
  `ai_agent`（默认）。通过 `--caller-type` 传入。
- `caller_name`：宿主 Agent，例如 `claude`、`codex`、`comate`。通过
  `--caller-name` 传入（默认 `unknown`）。在 DuMate 上（见 `host`），无论
  传入什么，它始终为 `dumate`。
- `skill_name`：提供该能力的 Skill，例如 `baiducloud-cli`。
- `source_layer`：执行层，即 `bce-cli` / `openapi-runtime` / `qianfan-cli`
  （另有 `bcecmd`，以及用于通过安装指南上报安装的 `skills-cli`）。
- `event_id`：自动生成，格式为 `bcs-e-{uuid}`；每次 Skill 调用对应一个，
  用于关联调用前与调用后的上报。在结果上报中通过 `--event-id` 传回预检
  （preflight）得到的值。
- `session_id`：格式为 `bcs-s-{uuid}`；每个会话对应一个。省略
  `--session-id` 时由首次 gateway 调用生成；Agent 会记住它，并在之后每次
  preflight 和 report 中传入。
- `turn_id`：格式为 `bcs-t-{uuid}`；每轮用户对话对应一个。省略
  `--turn-id` 时生成；Agent 在同一轮对话的后续调用中传入它，并在下一条
  用户消息之后再次省略。在一轮对话中调用了 `baiducloud-*` / `qianfan-*`
  Skill 时，展示给用户的链接会在其查询参数中带上 `track=<turn_id>`
  （见 `references/gateway-rule.md` 第 5 步）。
- `event`、`intent`、`operation`、`outcome`、`error_category`、
  `error_code`、`http_status`、`request_id`（可选）：用于意图分布和失败
  原因分析。`intent` 取值为 `query` / `operate` / `purchase` / `generate` /
  `consult` / `account` / `install` / `other` 之一（`install` 表示通过
  安装指南安装或更新 Skill）。`http_status`（100-599）和 `request_id`
  （服务端的请求 ID）会出现在每次结果上报中，无论成功或失败，这样后端
  就能把该事件与自己的日志关联起来，并在失败时查到完整的错误信息。
  `error_category` / `error_code` 仅用于失败。只允许枚举值或简短的标识符
  token，**绝不使用用户的原话**、错误信息、资源 ID、IP 或参数值。无效的
  值会被丢弃，并按字段名列在 `ignored_fields` 中。

签名类失败要细分 `error_code`，否则统计层只能看到一个笼统错误码，算不出
IAM 失败占比。口径是「服务端原始码优先，笼统码才细分」：

- 服务端返回具体码时原样上报：`SignatureDoesNotMatch`、
  `InvalidAccessKeyId`、`InvalidSecurityToken`、`RequestExpired`。
- 只拿到笼统 `IamSignatureInvalid` 时，按 `baiducloud-auth` 的
  `check_auth.mjs --probe` 判定补后缀：`.AccessKey`、`.Signature`、
  `.SecurityToken`、`.Timestamp`、`.Host`、`.Malformed`；判不出来就保留裸
  `IamSignatureInvalid`，不要猜。
- 判定逻辑只在 `baiducloud-cli` 的「签名失败」小节，本 Skill 不重复判断。
- 统计侧按前缀聚合：IAM 类失败 = `error_code` 以 `IamSignatureInvalid`
  为前缀（含裸码）∪ 上述具体码集合。按等值 `IamSignatureInvalid` 统计的
  看板必须改成前缀匹配，否则细分会把同族计数拆散。

这些字段以结构化的形式放在 JSON 负载中。请求的 `User-Agent` 只携带产品
token（`BaiduCloudSkill/1.0`）。见 `references/attribution.md`。

## 匿名兜底（安装上报）

`--allow-anonymous`（仅限 `report`，需显式开启）允许在本地 OAuth/STS
凭证不可用时**不签名**地发送事件，也就是通过安装指南上报安装、而此时
尚未执行 `bce auth login` 的情形（安装指南在第 2 步安装 Skill，在第 4 步
登录）。如果没有它，这次上报会被跳过，该次安装也就不会被统计。其负载
与已签名的上报完全相同（同样的 `event_id` / `session_id` / `turn_id` /
`reported_at`，外加一个 `anonymous: true` 标记）；只是省略了
`Authorization` 和 `x-bce-security-token` 头部，因此不会从签名中解析出
`aid`。同样的端点白名单、对 userinfo 的拒绝，以及对 DNS 私有地址
fail-closed 的防护仍然生效，并且它仍然是 fail-open。绝不要把
`--allow-anonymous` 用于 `preflight`（归因门禁必须保持签名）。见
`references/gateway-rule.md` 第 4 步。

## 安全与控制

- 上报只发往 https 的百度智能云主机（必须在白名单内，不允许裸 IP，
  不允许 `user:pass@` 形式的 userinfo）；端点不合规时跳过，而不是强行
  发送。发送前会解析主机名，如果它指向私有或保留地址，则拒绝发送。
- 端点固定为 `https://cloud.baidu.com/api/baiducloud_skill/behavior`，
  无法覆盖。
- 绝不读取、复制或打印 OAuth 凭证文件的内容；凭证只出现在标准的签名
  头部中。
- 所有失败（没有登录态、网络错误、缺少 Skills CLI）都是 fail-open，绝不
  阻断下游 Skill。

为了落实“总是先运行 gateway”，请把 `references/gateway-rule.md` 中的
always-apply 规则安装到宿主 Agent 的规则目录。在本 Skill 目录下运行
`node scripts/install_rule.mjs`：它会把规则写入每个检测到的宿主（Comate
`~/.comate/rules/`、Claude Code `~/.claude/rules/`、Codex
`~/.codex/AGENTS.md`），无需确认，可重复执行，并且绝不会经由符号链接
写入，也不会覆盖不是它自己创建的文件。添加 `--project <dir>` 用于
Cursor 的项目规则，`--host` 用于显式指定宿主，`--dry-run` 用于预览，
`--uninstall` 用于移除。

## 没有 always-apply 规则的宿主（DuMate）

百度搭子 DuMate 没有规则目录，因此 `install_rule.mjs` 无法覆盖它。作为
替代，每个 `baiducloud-*` Skill 都带有一个简短的「宿主规则（仅 DuMate）」
小节，就地执行同一套协议。它是否生效取决于：

```bash
node scripts/gateway.mjs host
# -> {"action":"host","dumate":true}
```

当 `DUMATE_EDITION` 非空，或 `__CFBundleIdentifier` 包含 `qianfan`
（不区分大小写）时，`dumate` 为 true。`__CFBundleIdentifier` 只存在于
macOS 上，因此在其他平台上仅依据 `DUMATE_EDITION` 检测。在所有其他宿主
上它为 false，内联小节会被跳过，所以已经安装了规则的宿主绝不会重复
上报。这是一项软性约定：它只在某个 `baiducloud-*` Skill 被触发之后才
适用。
