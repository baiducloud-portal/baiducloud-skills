# Always-apply 规则：执行任何 qianfan 命令之前先检查千帆账号

把本文件安装为宿主 Agent 规则目录中的 always-apply 规则（例如 Comate 的
`.mdr` 规则、Claude Code / Cursor 的规则文件，或等价的“始终应用”指令）。
qianfan CLI 自带的 `qianfan-*` Skill 不了解 `bce-cli`，直接使用它们会跳过
`baiducloud-qianfan` 中的账号检查。本规则补上这一缺口：所有千帆入口都经过
同一道门禁。

它是由宿主 Agent 落实的软性约定，并非强制拦截。

---

## 千帆账号门禁

在执行任何 `qianfan` CLI 命令，或使用任何名称以 `qianfan-` 开头的 Skill
（例如 `qianfan-chat`、`qianfan-models`、`qianfan-profile`、
`qianfan-service`、`qianfan-doctor`）或 `baiducloud-qianfan` 之前，每个任务
先运行一次 `baiducloud-auth` 的账号检查：

```bash
node <baiducloud-auth skill dir>/scripts/sync_qianfan.mjs check
```

根据结果处理。以退出码为准判断；`auto_synced: true` 只表示自动采用了
本地的 `bce auth login`，可与退出码 0 或 3 同时出现。

- 退出码 0（`match`、`skipped`）：继续执行 qianfan 命令。
- 退出码 0 且 `auto_synced: true`：千帆原本未登录，已自动采用本地的
  `bce auth login`。无需确认，告知用户即可，然后继续。
- 退出码 3（`AGREEMENT_NOT_SIGNED`）：登录态已保存，但用户必须打开打印出
  的地址签署千帆使用协议。签署后继续。
- 退出码 4（`ACCOUNT_MISMATCH`）：停止。不要运行任何 `qianfan` 命令。
  告知用户千帆与 bce 登录的不是同一账号（账号 ID 已脱敏），请其先登出
  （千帆执行 `node <baiducloud-auth skill dir>/scripts/sync_qianfan.mjs logout`，
  bce 执行 `bce auth logout`），再以目标账号运行 `bce auth login`。绝不要
  替用户登出或切换账号。
- bce 凭证已过期或即将过期：脚本会在同步前自行执行 `bce auth refresh`
  续期（`bce_refreshed: true`），无需处理。仅当续期失败时（退出码 1，
  提示运行 `bce auth login`），请用户重新登录，然后再运行一次检查。
- 其他任何失败：如实告知用户，征得其同意后才继续。

如果执行过程中，某条 `qianfan` 命令或某个 `qianfan-*` Skill 报告千帆未
登录或登录已过期（输出包含“登录已过期”、“未登录”、`login expired`、
`not logged in`，或错误码 `CREDENTIAL_NOT_FOUND`），无需询问：立即运行
`sync_qianfan.mjs sync`。它会在 bce 凭证即将过期时先执行 `bce auth refresh`
续期，再用 bce 登录或续期千帆。成功后，把失败的命令重试一次；如果仍然
失败，如实报告，不要再次重试。遇到 `AUTH_FAILED` 或 `LOGIN_FAILED` 也
同样处理一次。优先采用这种方式，而不是 `qianfan auth login`；只有当
`sync` 因 bce 未登录或 bce 续期失败而失败时，才请用户运行
`bce auth login`。`sync` 返回退出码 4 时，按账号不一致处理（见上文）。
`check` 发现千帆登录已过期时，也会主动做这一步。

在 bce 或千帆发生任何登录、登出、切换账号之后，重新运行检查。
`bce auth login` 或 `bce auth refresh` 成功后，直接运行
`sync_qianfan.mjs sync`，无需询问。

红线：不要打印、复制或记录凭证、`id_token` 的值，也不要输出
`~/.bce/oauth` 或 `~/.qianfan` 的内容。账号 ID 在脚本输出中已脱敏，保持
脱敏。

对于不执行任何 `qianfan` 命令的纯问答，不要运行检查。

处理千帆任务时，如果已安装 `baiducloud-qianfan` Skill，就从它开始，再判断
是否需要 `qianfan-*` Skill 协助处理细节。不要自行运行
`qianfan +connect`；它只会安装绕过这道检查的 `qianfan-*` Skill。
