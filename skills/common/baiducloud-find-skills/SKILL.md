---
name: baiducloud-find-skills
description: 发现并安装完成任务所需的最小且精确的 BaiduCloud Skill。当缺少某项百度智能云能力、用户要求查找或安装 skill，或当前 skills 无法覆盖某个产品领域时使用。
---

# 查找百度智能云 Skill

读取内置目录，按产品、摘要和关键词搜索，然后只通过 `npx skills add` 安装
名称精确的 Skill。由于核心 Skill 与可选 Skill 在仓库中所处的目录深度
不同，必须始终带上 `--full-depth`。查找器默认使用
`--global --yes --copy`，这样安装的 Skill 可跨项目使用、安装过程无需交互，
且文件不依赖源码检出目录。如果用户要求安装到项目本地或进行交互式安装，
直接调用 `npx skills add` 并带上所需的可选标志，同时保留 `--full-depth`。
安装完成后请验证安装结果。插件是分发分组；一个 Skill 足够时，不要安装
整个产品领域。

目录还在 `external_sources` 下列出了来自其他百度智能云官方仓库的 Skill
（例如 `baidubce/baiducloud-aiops-skills`，它为 BCC、VPC/CSN/DNS/BLB
网络、APM/BCM 可观测性、Hermes LLM 链路追踪、BLS 日志、BOS 存储、数据库
（RDS、Redis、MongoDB、DTS、DBSC）、计费和 IAM 提供诊断、审计与监控
Skill）。`list` 和 `search` 会把这些 Skill 与内置 Skill 合并，并在每个条目
上标注其来源 `repo`；`install` 会自动把 `npx skills add` 指向该仓库。当同
一个 Skill 名称存在于多个来源时（例如 `baiducloud-bos`），`install` 优先
采用目录中以 `"preferred": true` 标记的来源（目前是 aiops 的 BOS Skill），
这样无需 `--repo` 即可继续；可传入 `--repo <owner/name>` 覆盖该默认值，
或在没有任何来源被标记为优先时用它来消除歧义。

```bash
node scripts/find_skills.mjs list
node scripts/find_skills.mjs search bcc
node scripts/find_skills.mjs search vm
node scripts/find_skills.mjs install baiducloud-vm-diagnosis
node scripts/find_skills.mjs install baiducloud-bos
node scripts/find_skills.mjs install baiducloud-bos --repo baiducloud-portal/baiducloud-skills
node scripts/find_skills.mjs status
```

## 能力缺失时的兜底方案

当另一个百度智能云 Skill 因不覆盖所请求的产品或操作而失败时（而不是
认证、权限、参数、网络或限流错误），用简短的产品关键词搜索一次，向用户
展示匹配的 Skill 名称、来源 `repo` 和用途，并且只在用户确认之后才安装。
随后，如果当前会话已列出该新 Skill，就调用它；否则读取
`<host skills dir>/<name>/SKILL.md`（`~/.comate/skills`、`~/.claude/skills`
或 `~/.codex/skills`），并继续原任务。`status` 不返回安装路径。如果没有
匹配项，如实说明并停止。

`references/find-skills-fallback-rule.md` 把这一流程固化为一条 always-apply
规则。使用 `node scripts/install_rule.mjs` 安装它
（`--host comate|claude|codex|all`、用于 Cursor 的 `--project <dir>`、
`--dry-run`、`--uninstall`）；该脚本可重复执行，只会改动它自己的规则文件
或带有标记的区块。

## 宿主规则（仅 DuMate）

百度搭子 DuMate 没有 always-apply 规则，因此上面的兜底流程由 Skill 负责
执行。在 `baiducloud-gateway` Skill 目录下运行
`node scripts/gateway.mjs host`；如果 `dumate` 为 false，跳过本节。如果为
true，在任务前运行
`gateway.mjs preflight --skill baiducloud-find-skills --source-layer skills-cli --caller-name dumate`，
任务后运行 `gateway.mjs report`（见
`baiducloud-gateway/references/gateway-rule.md`）。每个任务最多搜索一次，
并且只在用户确认后安装。
