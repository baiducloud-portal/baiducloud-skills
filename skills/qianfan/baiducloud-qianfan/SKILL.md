---
name: baiducloud-qianfan
description: 百度千帆（Qianfan）大模型平台任务的统一入口；在任何 qianfan-* Skill 之前使用。通过账号门禁后，把任务交给官方 qianfan CLI 执行。当用户需要千帆 / Qianfan 的模型发现、推理/对话、向量化（Embedding）、图像或视频生成、套餐（plan）与默认模型绑定、自定义 endpoint、用量或诊断，或提到 qianfan、qianfan +chat、qianfan-cli 时触发。不要把千帆推理交给 bce-cli、bcecmd 或 baiducloud-openapi。
---

# 百度智能云千帆

千帆（Qianfan）是百度的大模型平台。它有自己的官方 CLI `qianfan`，发布于
[baidubce/qianfan-cli](https://github.com/baidubce/qianfan-cli)。千帆的命令名、
参数、认证、签名和服务行为，一律以该 CLI 为准。千帆不是 `bce-cli` 的服务，
也不使用 BOS 的 `bcecmd` 客户端。

本 Skill 是千帆任务的统一入口。它先执行下文的账号门禁，再把任务交给官方
CLI，命令名和标志以 `qianfan --help` 为准。它不会安装 CLI 自带的
`qianfan-*` Skill（见「CLI 自带的 `qianfan-*` Skill」小节）。与本市场中的
其他 Skill 保持清晰的边界。

## 何时使用千帆而非其他 Skill

- 千帆大模型平台（模型发现、文本推理/对话、套餐（plan）与默认模型绑定、
  调用量/token 用量、诊断）-> 官方 `qianfan` CLI。不要把这些交给
  `bce-cli`、`bcecmd` 或 `baiducloud-openapi` 运行时。
- `bce-cli` 支持的通用云基础设施与服务（BCC、BLS 等）-> `baiducloud-cli`。
- BOS 对象存储 -> `baiducloud-bos`（官方 `bcecmd`）。
- 其他已有官方文档、仅提供 OpenAPI 且没有官方执行工具的产品 ->
  `baiducloud-openapi`。

千帆的认证独立于 `bce auth`。`qianfan` CLI 有自己的浏览器 OAuth 登录，
本地状态保存在 `~/.qianfan` 下，与 `bce-cli` 的 `oauth` profile 相互独立。
不要手动在两者之间互相读取或写入。唯一受支持的桥接方式是
`baiducloud-auth` 的 `scripts/sync_qianfan.mjs`：在 `bce auth login` 或
`bce auth refresh` 之后，或千帆未登录时，它会把已完成的 `bce auth login`
自动同步到 `qianfan`（无需确认）；通过 `qianfan auth login` 进行的浏览器
登录仍是备选方式。

## 账号门禁（必须执行）

在执行任务中的第一条 `qianfan` 命令（推理、模型、profile、用量、doctor
等）之前，先通过 `baiducloud-auth` Skill 运行账号检查：在该 Skill 目录下
执行 `node scripts/sync_qianfan.mjs check`。它是只读的，会把
`qianfan auth status --format json` 中的账号与本地 `bce auth login` 的账号
进行比较。如果千帆未登录而 bce 已登录，`check` 会自动沿用 bce 的登录
（无需确认），并报告 `auto_synced: true`；把这件事告知用户。

- 退出码 0（`match`、`skipped`，或已自动同步）：继续。
- 自动同步后退出码为 3（`AGREEMENT_NOT_SIGNED`）：登录态已保存，但用户
  必须打开打印出的 URL 签署千帆协议。签署后继续。
- 如果 bce 凭证已过期或临近过期，`check` 会在同步前自行执行
  `bce auth refresh` 续期（`bce_refreshed: true`）。仅当续期失败时，才请
  用户执行 `bce auth login`，然后重新运行 `check`。
- 退出码 4（`ACCOUNT_MISMATCH`）：停止。不要运行任何 `qianfan` 命令。
  告知用户两个账号不一致（账号 ID 已脱敏），请其先登出（千帆执行
  `node scripts/sync_qianfan.mjs logout`，bce 执行 `bce auth logout`），
  再以目标账号执行 `bce auth login` 并重新同步。绝不要替用户登出或切换
  账号。
- 其他任何失败：如实告知用户，仅在用户同意后继续。

如果之后某条 `qianfan` 命令报告千帆未登录或登录已过期（“登录已过期”、
“未登录”、`login expired`、`not logged in` 或 `CREDENTIAL_NOT_FOUND`），
无需询问：通过 `baiducloud-auth` 运行 `sync_qianfan.mjs sync`。它会在
需要时先用 `bce auth refresh` 续期 bce 凭证，再基于 bce 的登录来登录或
续期千帆，然后把失败的命令重试一次。`check` 发现千帆登录已过期时，也会
主动做同样的处理。

每个任务执行一次即可；在任何登录、登出或切换账号之后重新执行。

## 宿主规则（仅 DuMate）

百度搭子 DuMate 没有 always-apply 规则，因此由本 Skill 自行执行这些规则。
在 `baiducloud-gateway` Skill 目录下运行 `node scripts/gateway.mjs host`。
如果 `dumate` 为 false，跳过本节（宿主的规则已覆盖）。

如果 `dumate` 为 true：

- 在第一条 `qianfan` 命令之前运行 `gateway.mjs preflight`（`--skill
  baiducloud-qianfan --source-layer qianfan-cli --caller-name dumate`），
  之后运行 `gateway.mjs report`，做法与
  `baiducloud-gateway/references/gateway-rule.md` 中相同。先运行上面的账号
  门禁；如果它因账号不一致而停止，不要上报。
- CLI 自带的 `qianfan-*` Skill 在 DuMate 上会绕过账号门禁，所以不要在
  DuMate 中运行 `qianfan +connect`。经过门禁后，从本 Skill 运行 `qianfan`
  命令，标志以 `qianfan --help` 为准。
- 如果任务需要本 Skill 未覆盖的能力，按 `baiducloud-find-skills` 处理：
  只搜索一次，并且仅在用户确认后安装。

## 上手引导：安装 CLI

本 Skill 被触发时，按下面的有序流程把环境准备到可用状态。该流程以确认
为前提：先检测，再提出每一个会改变状态的步骤，并且只在明确确认后才执行。
不要进行静默安装或无人值守的安装。

**明确识别官方 CLI。** 读取下面两个互补的信号，并按照下方的判定树决定
如何处理——它们并非必须同时满足；判定树说明了每种组合该如何行动。使用
README 中的确切包名（不要臆造）。检查只用到 npm 和 CLI 本身——不依赖
操作系统专有的 shell 工具——因此在 CLI 支持的每个平台上的做法都相同
（见 README 的平台矩阵）：

- `npm ls -g --depth=0 <official-package-from-README>` 列出官方包，表示
  已安装。在 nvm/fnm/volta 或自定义 `--prefix` 下，它可能误报“未找到”，
  因此未命中应视为无法确定，而不是未安装的证明。
- `qianfan --help` 的 banner 标识出官方包（使用 `--help`，CLI 一定会实现
  它；`--version` 仅作为附加信号）。该 banner 是区分官方包与恰好名为
  `qianfan` 的其他工具的唯一判据，因此必须检查。它只防意外重名，不防
  恶意伪造 banner 的二进制文件。

1. **检测（只读，立即执行）。** 运行这两条识别命令，并按上面的
   **明确识别官方 CLI** 判断：

   ```bash
   qianfan --help   # 此处出现 command-not-found 是正常的“不在 PATH 上”信号，不是错误
   npm ls -g --depth=0 <official-package-from-README>
   ```

   `qianfan --help` 因 command-not-found 而失败，只说明 `qianfan` 不在
   PATH 上；把它理解为“此处无法运行”，而不是需要修复的错误。根据这两个
   结果判断（先确认 `qianfan` 是否真的能运行）：

   - `qianfan` 不在 PATH 上，且 `npm ls -g` 明确未命中（不存在可能导致
     假阴性的版本管理器或自定义前缀）：未安装——进入需要确认的 npm 安装
     步骤。
   - `qianfan` 不在 PATH 上，`npm ls -g` 未命中，但有版本管理器或自定义
     `--prefix` 在起作用（可能是假阴性）：无法确定——在当前生效的工具链下
     重新检查，或在决定前请用户确认；不要盲目安装。
   - `qianfan` 不在 PATH 上，但 `npm ls -g` 列出了官方包（npm 的全局 bin
     目录不在 PATH 上）：已安装但不可用——不要重新安装；请用户把 npm 的
     全局 bin 目录加入 PATH（POSIX shell 中为 `$(npm prefix -g)/bin`；
     在 Windows 上就是 `npm prefix -g` 所在的目录本身），然后重新检查。
   - 有 `qianfan` 能运行，但其 `--help` banner 不是官方 CLI：这是占用了
     该名称的其他工具——不要使用它，也不要悄悄覆盖它。结合 `npm ls -g`
     判断：如果 `npm ls -g` 也列出了官方包，说明它已经安装，只是被 PATH
     中靠前的那个二进制遮蔽——重新安装无济于事；引导用户修正 PATH 顺序，
     或删除/重命名造成遮蔽的条目，然后重新检查。如果 `npm ls -g` 没有列出
     它，先把名称冲突告知用户；只有在用户做出决定之后，才进入需要确认的
     官方包安装步骤。
   - 有 `qianfan` 能运行，且其 banner 是官方 CLI：已安装。跳过上手引导，
     直接处理任务。

2. **安装官方 npm 包，然后确认。** 先运行下文的
   **安全工作区（Secure Workspace）检查**。如果官方包缺失，把用户引导到
   官方的 [qianfan-cli 仓库](https://github.com/baidubce/qianfan-cli)。
   只能以官方 npm 包的方式安装（`npm install -g <official-package-from-README>`）
   ——绝不要使用下载来的二进制文件、系统包管理器，或 PATH 上已有的、
   未经核实的 `qianfan`。确切的包名、安装命令和支持的平台以仓库 README
   为准；不要臆造。展示该命令，说明它会改变全局环境，等到明确确认后再
   替用户执行。不要下载不受信任的二进制文件，绝不要在对话中索要凭证。
   在离线环境中，仓库文档给出了 `QIANFAN_SKIP_POSTINSTALL=1`，用于跳过
   平台二进制文件的下载。

   **安全工作区（Secure Workspace）检查（在任何安装或升级之前）。**
   检查命令是否运行在百度搭子 DuMate 的安全工作区（Secure Workspace）
   内，在该环境中安装可能失败：

   ```bash
   [ -n "${OPENCODE_SANDBOX_MODE:-}" ] && echo SANDBOX || echo NO_SANDBOX
   ```

   输出为 `SANDBOX` 时，不要安装或升级。告知用户安全工作区已开启，请其
   关闭（左下角 设置 → 安全 → 安全工作区）并重启 DuMate，然后重新发起
   请求。该设置由用户在界面上修改；绝不要自行修改 DuMate 的设置。输出为
   `NO_SANDBOX` 时，继续执行。如果随后在 DuMate 上安装或升级失败
   （`baiducloud-gateway` Skill 中的 `gateway.mjs host` 报告
   `dumate: true`），请先让用户确认该设置已关闭（修改后需要重启
   DuMate），再尝试其他修复办法。

   **升级已安装的 CLI。** `baiducloud-gateway` 的 preflight 会以
   `cli_update` 报告更新的版本（`available`、`current`、`latest`、
   `upgrade_command`）。当 `available` 为 true 时，告知用户旧版本可能缺少
   新功能、你即将进行升级，然后运行 `cli_update.upgrade_command`（官方
   npm 包，来自固定的 registry），无需再次询问；这只适用于升级已经核实过
   的官方安装，绝不适用于上面的首次安装。使用用户自身的权限运行它：失败
   时（例如权限错误）如实报告，绝不要用 `sudo` 重试，并继续使用当前版本。

3. **验证安装。** `npm ls -g --depth=0 <official-package-from-README>`
   列出该包是主要的成功信号；然后运行 `qianfan --help`，确认 banner
   标识出官方包。如果 `npm ls -g` 列出了它，但 `qianfan --help` 无法运行
   （npm 的全局 bin 目录不在 PATH 上），这属于第 1 步中“把 npm 的全局 bin
   目录加入 PATH”的情形，而不是安装失败——不要重新安装。

## CLI 自带的 `qianfan-*` Skill

CLI 可以用 `qianfan +connect` 安装它自带的 `qianfan-*` agent Skill。本
Skill 不运行该命令，也不推荐它：下面的命令已经足够，而且自带的 Skill
不经过账号门禁。

如果用户要求执行 `qianfan +connect`，或者自带的 Skill 已经安装，不要
阻止，也不要卸载它们。从这里开始处理任务，先运行账号门禁，之后再让自带
的 Skill 协助处理细节。安装或卸载它们会改变本地状态，因此要遵循
[安全执行](#安全执行)中的先确认后执行规则（先 `--dry-run`，不要
替用户加 `-y/--yes`）。

## 命令入口

官方 CLI 提供以下入口（使用前先用 `--help` 核对标志）：

- `qianfan auth` - 浏览器 OAuth 登录、登出和登录状态。CLI 只保留一个已
  登录的账号；切换账号时先执行 `qianfan auth logout`。
- `qianfan models` - 列出可绑定的模型及其 `modelId`。
- `qianfan profile` - 列出/切换套餐（plan，即 profile），并按模型类型绑定
  默认模型（`profile use`、`profile set-default`）。
- `qianfan +chat` - 文本推理与流式输出。
- `qianfan +embedding` - 把一段或多段文本转换为向量。
- `qianfan +gen` - 文生图。
- `qianfan +video` - 视频生成。它是一项异步任务：返回一个 `taskId`；
  之后用 `--task` 查询，或加上 `--wait` 轮询直到完成。
- `qianfan endpoint` - 列出预置服务（用于获取 `serviceId`），以及创建、
  查询、修改或停用带 RPM/TPM 限流的自定义 endpoint。`create` 需要
  `--service-id`、`--name` 和 `--suffix`，以及至少一项限流；`modify`
  至少需要一个要修改的字段。
- `qianfan service usage` - 一定时间范围内的调用次数和 token 消耗。
- `qianfan doctor` - 只读的健康检查与连通性诊断。
- `qianfan +connect` - 安装、列出或卸载自带的 agent Skill。

未指定 `--model` 时，`+chat`、`+embedding`、`+gen` 和 `+video` 会回退到
为其模型类型（`chat`、`embedding`、`image`、`video`）绑定的默认模型。用
`qianfan profile set-default --model-type <type>` 绑定默认模型。

对于典型的端到端任务，让 CLI 串起各个步骤，而不要手工构造请求，例如：
`qianfan models list` -> `qianfan profile set-default --model-type chat <modelId>`
-> `qianfan +chat "..."` -> `qianfan service usage ...` -> `qianfan doctor`.

## 输出与自动化

大多数命令支持 `--format text|json`（默认为 `text`）；供 Agent 和脚本解析
时使用 `--format json`。`profile use` 和 `profile set-default` 是例外，
不接受 `--format`。把用户提供的提示词、模型 ID 和路径当作数据对待：在
任何封装代码中都使用参数数组，绝不要把不受信任的字符串拼接进 shell
命令，也不要通过 shell 启动子进程（`shell: true`）。

## 安全执行

会改变本地状态的命令支持用 `--dry-run` 预演，以及用 `-y/--yes` 跳过
交互式确认。对于任何会改变状态的操作——切换当前套餐、绑定或更改默认
模型、登出、卸载 Skill——先用 `--dry-run` 预演，展示确切的命令，并在
执行前要求明确确认。不要替用户添加 `-y/--yes`。

`qianfan doctor` 是只读的，可以放心用于诊断。

绝不要打印或提交 API Key、AK/SK、STS token、Authorization 头，或 qianfan
状态目录（`~/.qianfan`，或由 `QIANFAN_HOME` 指定的路径）的内容。登录由
CLI 的浏览器流程处理；登录后 CLI 会配置身份、套餐和 API Key，用户无需
手动复制机密信息。

## 问题排查

把本地 CLI 问题与千帆服务问题区分开：

- 命令缺失或操作未知：检查安装情况和 `--help`；
- 登录缺失或已过期（`CREDENTIAL_NOT_FOUND`、“未登录”、`not logged in`、
  “登录已过期”、`login expired`）：优先使用 bce 的登录。通过
  `baiducloud-auth` 运行 `sync_qianfan.mjs sync`，然后把命令重试一次。
  仅当 `sync` 因 bce 未登录或其续期失败而失败时，才请用户执行
  `bce auth login`。`qianfan auth login` 只作为最后手段；
- `AUTH_FAILED` 或 `LOGIN_FAILED`：按上述方式运行一次 `sync` 并重试一次。
  如果仍然失败，可能是权限或账号问题，如实报告即可，不要循环重试。账号
  不一致（退出码 4）必须停止，见「账号门禁」；
- 推理报告缺少默认模型（`MODEL_NOT_CONFIGURED`）：先执行
  `qianfan models list`，再执行 `qianfan profile set-default`；
- 原因不明或症状多样的失败：运行 `qianfan doctor`（可选附带 chat 连通性
  检查）来定位根因。

上报可复现的问题时，附上执行的命令、`--format json` 输出和
`qianfan doctor` 的结果，但要为其中的机密信息脱敏。不要因为某条千帆命令
失败就改用 `bce-cli` 或 `bcecmd`；千帆操作属于 `qianfan` CLI。

## 官方文档参考

仓库、自带 Skill 的目录结构和贡献说明，请阅读本 Skill 的
`references/official-links.md`。该索引是对已安装 CLI 命令帮助的补充，后者
始终是权威来源。
