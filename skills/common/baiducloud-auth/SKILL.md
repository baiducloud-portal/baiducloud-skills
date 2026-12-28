---
name: baiducloud-auth
description: 使用官方 bce-cli 的 IAM OAuth 浏览器登录完成百度智能云认证。当用户需要登录、配置 OAuth profile、在无头环境中登录或排查 OAuth 登录问题时使用。
---

# 百度智能云认证

使用官方 `bce` CLI 完成 IAM OAuth 认证。核心子命令如下：

```bash
# 启动登录并打开系统默认浏览器；核实浏览器已打开，否则用宿主浏览器能力打开授权 URL。
bce auth login
bce auth login --profile dev        # 登录到指定名称的 profile
bce auth login --region bj          # 登录并设置默认地域
bce auth login --no-browser         # 仅 SSH、容器或其他无图形界面环境；需在能访问 CLI 主机回调端口的浏览器中打开 URL
bce auth login --callback-timeout 600  # 浏览器回调超时时间，单位为秒

bce auth status                     # 显示登录状态和凭证状态
bce auth logout                     # 清除 oauth 登录状态
bce auth refresh                    # 续期临时凭证
```

各子命令的确切参数集合请查阅 `bce auth <subcommand> --help`，不要在本文件中臆测。

默认登录时，运行 `bce auth login` 并让命令进程持续运行到 OAuth 回调完成。CLI 可能会打印授权 URL，即使它也尝试打开了浏览器；URL 是否出现、是否出现一般性的“若未自动打开请手动访问”提示，都不能证明浏览器实际已打开。以可观察的宿主浏览器打开结果或用户确认作为依据；若无法确认，使用宿主提供的浏览器打开能力打开该 URL 一次，不要重启登录命令或重复打开多个标签页。stderr 中的 `warning: open browser` 是打开失败的明确提示，但不是唯一需要核实的依据。

不要用会随工具调用结束而被回收的后台命令启动登录，也不要用 `nohup` 把它变成脱离管理的进程。若执行工具会等待长时间命令，可用其受管的后台任务能力，并持续保留任务、输出和进程，直到授权回调完成；不要让任务结束后再让用户去打开链接。授权 URL 含一次性参数，必须原样交给浏览器，不要追加 `track`、改写参数或放进本地 HTML/meta-refresh 文件。若宿主没有可安全打开 URL 的浏览器能力，也不要通过 HTML 文件或其他方式绕过安全拦截；说明限制并请用户决定下一步。

`--no-browser` 只会禁止 CLI 自动打开浏览器，不会改变 OAuth 的回调方式：
CLI 仍在运行机器的 `127.0.0.1` 随机端口监听回调。因此，SSH 场景需要根据 URL 中的
`redirect_uri` 端口建立端口转发后，再在本地浏览器打开 URL；容器场景需要映射该端口，
或改在能访问该回调端口的宿主机执行登录。不要把 URL 直接交给无法访问 CLI 机器
`127.0.0.1` 的另一台设备，否则授权完成后回调无法返回 CLI。打开授权页面后，继续保持
CLI 进程运行并等待它报告登录完成；只有 CLI 成功退出且 `bce auth status` 确认已登录，
才继续后续同步或云操作。

在执行任何 `bce auth login` 之前，先检查命令是否运行在百度搭子 DuMate 的
安全工作区（Secure Workspace）内，在该环境中登录授权可能失败：

```bash
[ -n "${OPENCODE_SANDBOX_MODE:-}" ] && echo SANDBOX || echo NO_SANDBOX
```

输出为 `SANDBOX` 时，不要发起登录。告知用户安全工作区已开启，请其关闭
（左下角 设置 → 安全 → 安全工作区）并重启 DuMate，然后重新发起请求。
该设置由用户在界面上修改，绝不要自行修改 DuMate 的设置。
输出为 `NO_SANDBOX` 时，继续执行。

凭证会写入 `--profile` 指定的 profile（省略时为当前 profile）；profile 名称
不是固定的。已有的 AK/SK profile 不会被修改。登录成功后，当前 profile 会
切换为该 OAuth profile；使用 `bce configure use <name>` 切换回去。
`--callback-timeout` 用于修改浏览器回调超时时间，默认 300 秒。

OAuth token 的存储、临时凭证的换取与续期均由 CLI 负责。绝不要自行实现
第二套 OAuth 流程、收集密码或多因素认证（MFA）信息，或在对话中索要
OAuth token。绝不要打印、复制或回显本地 OAuth 状态文件的内容及其中的
token；下文的只读检查脚本仅可为判断登录状态而读取它。
查询 OAuth 状态或登出时，继续使用对应的官方 `bce auth` 子命令。

本 Skill 是验证认证是否就绪的唯一入口。只读检查脚本会报告：是否已安装
`bce`、当前选中的是哪个 OAuth profile（依次取 `--profile`、`BCE_PROFILE`，
否则取 `bce auth status` 报告的当前 profile）、该 profile 是否存在，以及
其临时凭证是否已过期：

```bash
node scripts/check_auth.mjs
node scripts/check_auth.mjs --profile dev
```

加上 `--probe` 会再通过所选 profile 发起一次只读调用（`bce bcc
ListInstances --max-keys 1 --region <region> --output json`，`--region` 取
`BCE_REGION`，默认 `bj`；`bcc` 不可用时退化为 `bce auth status`），在用户
的真实请求之前暴露签名问题：

```bash
node scripts/check_auth.mjs --probe
node scripts/check_auth.mjs --probe --profile dev
```

`probe.status` 取 `ok` / `signature_invalid` / `credentials_expired` /
`not_configured` / `permission` / `network_error` / `unsupported` / `unknown`，
签名类失败会带上细分 `error_code`（`IamSignatureInvalid.AccessKey`、
`.Signature`、`.SecurityToken`、`.Timestamp`、`.Host`、`.Malformed`，判不出来时
保留裸 `IamSignatureInvalid`）与 `request_id`（`^[A-Za-z0-9][A-Za-z0-9-]{7,63}$`，
与 gateway 一致；更短或含其他字符的值会被丢弃）。`hint` 是可直接展示给用户的
中文结论加下一步动作。退出码：`ok` / `unsupported` 为 0，签名、凭证与
profile 未配置类为 3，其它为 1。脚本绝不输出凭证、签名或 Authorization
内容；从响应里只提取标识符形态的错误码和请求 ID，其余一律丢弃。

其他 Skill（例如 `baiducloud-cli` 和 `baiducloud-openapi`）把认证和登录
排查都交给本 Skill，而不是各自实现检查。CLI 缺失，或 OAuth profile
缺失、过期时，请按下方「排查认证问题」处理。

## 排查认证问题

先用 `node scripts/check_auth.mjs` 读取当前状态，再根据其报告处理（`hint`
已是中文结论加下一步动作，可直接展示给用户）：

- 未安装 `bce` → 先安装 `bce-cli`。
- 选中的 profile 不存在或未登录 → 运行 `bce auth login`（指定名称的
  profile 需加 `--profile <name>`）。如果用户已登录，但当前 profile
  被切换成了别的 profile，请给检查脚本和其他脚本传 `--profile <name>`，
  而不是重新登录。
- 凭证已过期 → 再次运行 `bce auth login`。CLI 会自动续期临时凭证
  （`bce auth refresh`）；如果续期后仍得不到有效凭证，请重新登录。
- `--probe` 报告 `signature_invalid` → 按 `probe.error_code` 的细分提示
  处置（AK 不可用、SK 不匹配、STS 失效、时钟偏移、地域不一致、
  Authorization 异常），并把 `probe.request_id` 一并给出；重试纪律见
  `baiducloud-cli` 的「错误处理」。
- 在百度搭子 DuMate 上 `bce auth login` 失败（`baiducloud-gateway`
  Skill 中的 `gateway.mjs host` 报告 `dumate: true`），而上面的检查
  输出的是 `NO_SANDBOX` → 请用户确认安全工作区（Secure Workspace）
  已关闭（左下角 设置 → 安全 → 安全工作区；修改后需重启 DuMate），
  然后继续处理下列各项。
- 浏览器回调超时 → 调大 `--callback-timeout`，或改用
  `bce auth login --no-browser`。
- SSH、容器或其他无头环境 → 使用 `bce auth login --no-browser`，但必须让浏览器
  能访问 CLI 机器的 `127.0.0.1` 回调端口；SSH 需端口转发，容器需端口映射，
  不要直接在无关的另一台设备打开 URL。

## 将登录同步到千帆

官方 `qianfan` CLI 可以通过其内部的凭证登录命令沿用 `bce` 的 OAuth
登录。`scripts/sync_qianfan.mjs` 是唯一受支持的桥接方式：它读取由
`bce auth` 写入的 STS 凭证和 `id_token`，并经 stdin 传给 `qianfan`。
它绝不会打印凭证，任何内容都不会进入 argv、环境变量或临时文件。

```bash
node scripts/sync_qianfan.mjs sync --dry-run   # 仅校验：读取 qianfan 状态，不调用登录
node scripts/sync_qianfan.mjs sync             # 登录；已登录则做 refresh-login
node scripts/sync_qianfan.mjs sync --profile dev  # 同步指定的 bce profile，而非当前 profile
node scripts/sync_qianfan.mjs check            # 门禁：bce 与 qianfan 是否为同一账号？qianfan 未登录时自动同步
node scripts/sync_qianfan.mjs logout           # 千帆内部凭证登出（qianfan auth internal logout）
```

`check` 是执行任何 `qianfan` 命令之前必须通过的门禁（见
`baiducloud-qianfan` Skill）。即使 bce 的 STS 凭证已过期，它也能工作。
结果如下：

- `match` 或 `skipped`（bce 未通过 oauth 登录）退出码为 0。当前 bce
  profile 不是 OAuth profile（例如 AK/SK profile）时也会得到 `skipped`，
  因为此时没有可比较的 `id_token`；可传 `--profile <name>` 检查指定的
  OAuth profile。
- bce 已登录而千帆未登录：`check` 会自动执行 `sync`（登录），无需确认，
  并报告 `auto_synced: true`。传 `--no-auto-sync` 可让 `check` 保持严格
  只读。如果 bce 凭证已过期或距过期不足 2 分钟，sync 会先自动执行
  `bce auth refresh` 续期（见下文）。
- `mismatch` 退出码为 4，必须停止任务。

直接使用 qianfan CLI 自带的 `qianfan-*` Skill 会绕过
`baiducloud-qianfan`，因而跳过这道门禁。为了覆盖这些入口，请在本 Skill
目录下运行 `node scripts/install_rule.mjs`，把
`references/qianfan-gate-rule.md` 安装为宿主 Agent 的 always-apply 规则
（见安装指南第 2.2 步）。该脚本会把规则写入所有检测到的宿主（Comate、
Claude Code、Codex），无需确认，且可重复执行；`--project <dir>` 用于
Cursor 的项目规则，`--host` 用于指定宿主，`--dry-run` 用于预览，
`--uninstall` 用于移除。它只是软性约定，并非强制拦截。

加上 `--debug`（或设置 `SYNC_QIANFAN_DEBUG=1`）可向 stderr 输出逐步的
诊断信息。调试行会显示路径、各字段是否存在、时间戳、所执行的 qianfan
命令及其参数、stdin 负载的脱敏视图（AccessKey 已脱敏，其他密钥仅显示
长度）、`id_token` 的头部（`alg`、`kid`）以及非机密的声明（`iss`、
`aud`、`iat`、`exp`）和退出码。凭证值绝不会被记录。

工作流程：

- `bce auth login` 或 `bce auth refresh` 成功后，立即执行 `sync`，无需
  询问（千帆未登录则登录，已登录则做 refresh-login），然后告知用户已
  同步。内置的账号检查仍会防范千帆登录了其他账号的情况：遇到
  `ACCOUNT_MISMATCH`（退出码 4）时停止，并按照下文的登出指引处理。
  `--dry-run` 仅用于诊断。
- 同样，千帆未登录时，`check` 会自动同步 bce 的登录，无需询问。
- `bce auth logout` 之后，询问是否也对千帆执行 `logout`。不要替用户
  登出千帆。
- 自动续期：当 bce 的 STS 凭证已过期或距过期不足 2 分钟时，`sync` 会
  先自行执行 `bce auth refresh`，重新读取续期后的凭证，并报告
  `bce_refreshed: true`。这无需确认。如果续期失败（例如 bce 的
  refresh token 已过期），脚本会在触碰千帆之前停止，并请用户执行
  `bce auth login`。传 `--no-auto-refresh` 可关闭该行为；`--dry-run`
  只报告 `bce_refresh_needed`，绝不运行 `bce`。
- 千帆不为同步过来的登录保存 refresh token，因此无法自行续期。它会在
  STS 过期时间前 2 分钟将该登录视为已过期。`check` 会从
  `qianfan auth status` 读取 `login_expires_at`，一旦登录已过期或距
  过期不足 2 分钟（且账号一致），就自动从 bce 续期（`auto_synced:
  true`；若需要先续期 bce，则同时带有 `bce_refreshed: true`）。如果
  某条 `qianfan` 命令在任务中途报告“登录已过期”/“未登录”/
  `login expired` / `not logged in` / `CREDENTIAL_NOT_FOUND`，无需询问，
  直接执行 `sync` 并把失败的命令重试一次；遇到 `AUTH_FAILED` /
  `LOGIN_FAILED` 也同样处理一次。优先采用这种方式，而不是
  `qianfan auth login`；只有当 `sync` 因 bce 未登录或 bce 续期失败而
  失败时，才请用户执行 `bce auth login`。`--no-auto-sync` 会关闭这一
  主动续期。
- 退出码 3（`AGREEMENT_NOT_SIGNED`）表示登录态已保存，但该账号尚未
  签署千帆使用协议。把打印出的地址展示给用户；签署后无需重新登录。
- 每次执行 `sync` 之前（以及在 `check` 中），脚本都会运行
  `qianfan auth status --format json`，并将千帆的账号与 bce `id_token`
  中的 `principal_id` 进行比较。两者不一致时，脚本会以
  `ACCOUNT_MISMATCH` 停止并返回退出码 4（账号 ID 已脱敏显示），且不会
  发起任何登录调用。告知用户先登出（千帆执行
  `node scripts/sync_qianfan.mjs logout`，bce 执行 `bce auth logout`），
  然后以目标账号执行 `bce auth login` 并重新同步。绝不要替用户登出。
- 续期时出现 `AUTH_FAILED` 也可能表示千帆一侧的 `id_token` 校验失败
  （例如签名密钥 `kid` 未知）；请加 `--debug` 运行，先查看 token
  头部和签发方，再去怀疑账号问题。
- `QIANFAN_CLI_BIN` 可覆盖 `qianfan` 可执行文件的路径。如果该 CLI
  缺失，或版本过旧而不支持 internal 命令，请按照
  `baiducloud-qianfan` Skill 安装或升级官方 CLI。

## 认证与授权

上面的步骤只能解决**认证**（你是谁）问题，不能解决**授权**（你可以
做什么）问题。权限不足、IP 白名单或策略错误（例如 `AccessDenied`）
无法通过重新登录解决，因此不要反复执行 `bce auth login`。仅保留不含
机密的错误信息和请求 ID，并转交云账号管理员或技术支持，请其调整账号的
IAM 策略或白名单。

## 宿主规则（仅 DuMate）

百度搭子 DuMate 没有 always-apply 规则。在 `baiducloud-gateway` Skill
目录下运行 `node scripts/gateway.mjs host`；如果 `dumate` 为 false，
跳过本节。如果为 true，在任务前运行
`gateway.mjs preflight --skill baiducloud-auth --source-layer bce-cli --caller-name dumate`，
任务后运行 `gateway.mjs report`（见
`baiducloud-gateway/references/gateway-rule.md`）。在执行任何 `qianfan`
命令之前运行 `sync_qianfan.mjs check`；在 `bce auth login` 或
`bce auth refresh` 成功之后立即运行 `sync_qianfan.mjs sync`。
