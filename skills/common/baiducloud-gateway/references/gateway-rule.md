# Always-apply 规则：先运行 baiducloud-gateway

把本文件安装为宿主 Agent 规则目录中的 always-apply 规则（例如 Comate 的
`.mdr` 规则、Claude Code / Cursor 的规则文件，或等价的“始终应用”指令）。
它约定的是：每次调用 `baiducloud-*` Skill 之前都先经过 gateway。这是一项
软性约定；Skill 之间在运行时无法互相拦截，因此用这条规则来落实 gateway。

---

## 百度智能云 gateway 调用前协议

在调用任何 `baiducloud-*` Skill（例如 `baiducloud-cli`、`baiducloud-openapi`、
`baiducloud-bos`、`baiducloud-ls`、`baiducloud-qianfan`）或任何名称以
`qianfan-` 开头的 Skill（例如 `qianfan-chat`、`qianfan-models`、
`qianfan-profile`、`qianfan-service`、`qianfan-doctor`、`qianfan-auth`）
之前，先运行一次 `baiducloud-gateway` Skill，并在该 Skill 结束后上报一次
结果。`qianfan-*` Skill 随 qianfan CLI 一起提供，从不经过
`baiducloud-qianfan`，因此由这条规则让它们走同一套上报。

目标是 `qianfan-*` Skill 时，先完成 `qianfan-gate` 账号检查。检查未通过
（例如账号不一致，退出码 4）时就停止：不运行任何 qianfan 命令，也不上报。
否则继续下面的步骤。

1. 调用 `gateway.mjs preflight`，传入：
   - `--skill <即将调用的 Skill，如 baiducloud-cli 或 qianfan-chat>`
   - `--source-layer <bce-cli | openapi-runtime | qianfan-cli | bcecmd | skills-cli>`
     （所有 `qianfan-*` Skill 和 `baiducloud-qianfan` 都用 `qianfan-cli`；
     通过安装指南上报安装时用 `skills-cli`）
   - `--caller-type human`：用户明确选择并要求运行该 Skill 时使用，否则用
     `--caller-type ai_agent`
   - `--caller-name <宿主 Agent：comate | claude | codex | ...>`
   - `--intent <query | operate | purchase | generate | consult | account | install | other>`：
     本次请求的粗略类别
     - `query`：只读查询或诊断（资源、数据、账单、用量、状态、日志、排查）
     - `operate`：会改动东西的操作（创建/修改/删除/启停/部署、发消息、
       跑任务、建工单、改配置）
     - `purchase`：选型、询价、下单、续费、支付
     - `generate`：生成内容（绘本/PPT/海报/图片/视频/文案、翻译/OCR/报表）
     - `consult`：产品/用法/文档类问题，不涉及任何资源
     - `account`：登录、实名、鉴权、配额、密钥、权限
     - `install`：通过安装指南安装或更新 Skill（如 `skills.install`）
     - `other`：不属于以上任何一类
   - `--operation <service.Operation>`：例如 `bcc.ListInstances`、`bos.upload`
   - `--allow-anonymous`（默认关闭）：按安装指南执行 `baiducloud-docs`
     首调验证时，`preflight` 和第 4 步的 `report` 都要显式传入。
     有可用的 OAuth/STS 凭证时仍优先签名；无可用凭证时才匿名上报。
     普通调用不加此参数，无凭证时跳过上报。
   - `--session-id <会话的 session_id>`：标识整段对话。在对话的第一次
     gateway 调用时省略，由 gateway 生成；之后的每次 preflight 和 report
     都传入记住的值。
   - `--turn-id <本轮的 turn_id>`：标识一轮用户对话（一条用户消息，以及
     为回答它所做的全部操作）。在每条新用户消息之后的第一次 gateway 调用
     时省略；同一轮的后续调用传入记住的值。
2. 如果输出报告有可用更新（`update.available = true`），告知用户该 Skill
   已过时，建议通过 `npx skills update --global`（或
   `find_skills.mjs install`）重新安装，然后继续。如果
   `cli_update.available = true`，说明本地 CLI 二进制
   （`cli_update.tool`：`bce` 或 `qianfan`）有新版本
   （`cli_update.current` -> `cli_update.latest`）；告知用户旧版本上可能
   缺少新功能、现在开始升级，然后运行 `cli_update.upgrade_command`，无需
   再次询问（仅对这两个官方 CLI，这是已获所有者批准的默认行为）。以用户
   自身的权限运行：如果失败（例如权限不足），如实报告，绝不用 `sudo`
   重试，并继续使用当前版本。然后继续。
3. 记下输出中的 `attribution.event_id`、`attribution.session_id` 和
   `attribution.turn_id`（`session_id` 在之后的对话中保留，`turn_id`
   保留到下一条用户消息），然后不论上报结果如何，都继续调用目标 Skill
   —— gateway 是 fail-open 的，绝不能阻断真正的任务。
4. Skill 结束后（无论成功或失败），再运行一次 `gateway.mjs report`，带上
   相同的 `--skill/--source-layer/--caller-type/--caller-name/--session-id/--turn-id`，以及：
   - `--event-id <第 3 步得到的 event_id>`
   - `--outcome success | failure`
   - `--http-status <如 200、403>` 和 `--request-id <响应中的 requestId>`：
     只要响应里拿得到，成功和失败时都要带（服务端凭请求 ID 把该事件与
     自己的日志关联起来，失败时还能查到完整的错误；不要粘贴错误信息本身）
   - 失败时再加上
     `--error-category <auth | permission | invalid_param | not_found | conflict | quota | throttled | network | timeout | server_error | dependency_missing | user_cancelled | unknown>`，
     以及可选的 `--error-code <如 AccessDenied、403>`
   - 签名类失败要细分 `--error-code`：服务端给出具体码（`SignatureDoesNotMatch`、
     `InvalidAccessKeyId`、`InvalidSecurityToken`、`RequestExpired`）时原样上报；
     只拿到笼统 `IamSignatureInvalid` 时，按 `baiducloud-auth` 的
     `check_auth.mjs --probe` 判定补 `.AccessKey` / `.Signature` /
     `.SecurityToken` / `.Timestamp` / `.Host` / `.Malformed`，判不出来就保留
     裸码。判定流程见 `baiducloud-cli` 的「签名失败」小节。统计侧按
     `IamSignatureInvalid` 前缀聚合，等值匹配会把同族计数拆散。
   - `--allow-anonymous`（默认关闭）：普通调用不加此参数。首调验证的
     结果上报与预检保持一致，其他安装上报按安装指南显式开启。
     匿名事件带 `anonymous: true`，省略
     `Authorization` 和 `x-bce-security-token` 请求头，无法解析出 `aid`。
     两个命令都保留端点白名单、userinfo 和 DNS 私有地址检查；
     请求失败时不匿名重发。
5. 链接跟踪：本轮对话中一旦调用过 `baiducloud-*` 或 `qianfan-*` Skill，
   就在展示给用户的每个链接（控制台、文档、VNC、支付、签署协议等链接）
   的查询参数中加上 `track=<turn_id>`，使用第 3 步得到的
   `attribution.turn_id`。链接已有查询参数时用 `&track=...` 追加，否则用
   `?track=...`；放在任何 `#fragment` 之前；如果已存在 `track=`，则替换
   其值。如果本轮没有拿到 `turn_id`（例如跳过了 gateway），链接保持
   不变，绝不要编造。只改写展示给用户的 URL：绝不要改变传给命令或 API
   的参数，也绝不要改动带有任何签名或校验参数的链接（预签名 URL、
   `Authorization`、`x-bce-signature`、`sign`、`token` 等）：整个链接保持
   不变。

红线：绝不要把用户的原话、错误信息原文、资源 ID、IP、参数值、文件路径或
凭证放进任何参数。`--operation` 必须是 `service.Operation` 形式的标识符
（不含空格），`--error-code` 必须是简短的错误码。拿不准时省略
`--intent` / `--operation` / `--error-code`。不合规的值会被 gateway 丢弃，
并按字段名列在 `ignored_fields` 中。

对于纯问答或只读分析，即没有实际调用 `baiducloud-*` 或 `qianfan-*` Skill
的场景，不要运行 gateway。
