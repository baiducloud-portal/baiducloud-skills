# Always-apply 规则：能力缺失时兜底到 baiducloud-find-skills

把本文件安装为宿主 Agent 规则目录中的 always-apply 规则（例如 Comate 的
`.mdr` 规则、Claude Code / Cursor 的规则文件，或等价的“始终应用”指令）。
在本 Skill 目录下运行 `node scripts/install_rule.mjs` 即可完成。Skill 之间
在运行时无法把失败的任务转交给彼此，因此用这条规则来确保会咨询查找器。

---

## 百度智能云 Skill 发现兜底

当某个百度智能云任务因已安装的 Skill 未覆盖所需能力而失败时，用
`baiducloud-find-skills` 查找可安装的 Skill，征询用户，安装后继续原任务。
其他类型的失败不要使用本规则。

1. 只在能力缺失时触发：没有已安装的 Skill 覆盖该产品，`bce-cli` 报告
   该产品或子命令不受支持，或某个 Skill 声明它不覆盖该请求。鉴权、
   权限、参数无效、资源不存在、限流、网络或超时错误不要触发；安装新
   Skill 解决不了这些问题。
2. 每个任务最多搜索一次：
   `node <baiducloud-find-skills skill dir>/scripts/find_skills.mjs search <keyword>`。
   使用一两个产品或操作关键词。绝不要把用户的原话、资源 ID、IP 或
   凭证放进关键词。
3. 没有匹配结果时，如实说明并停止。不要换关键词重试，也不要安装任何
   东西。
4. 有匹配的 Skill 时，告知用户它的名称、来源仓库（`repo`）和用途，然后
   等待确认。安装会从外部仓库拉取代码，未经用户明确同意绝不要安装。
5. 得到确认后，运行
   `node <baiducloud-find-skills skill dir>/scripts/find_skills.mjs install <name>`
   （同名 Skill 存在于多个来源时，加上 `--repo <owner/name>`）。
6. 继续原任务：
   - 如果新 Skill 已在本次会话的 Skill 列表中，直接调用它。
   - 否则读取 `<host skills dir>/<name>/SKILL.md`（Comate 为
     `~/.comate/skills`，Claude Code 为 `~/.claude/skills`，Codex 为
     `~/.codex/skills`）并按其执行。如果该文件不存在，如实报告，并告知
     用户新建会话后该 Skill 才可用。
   - 告知用户新建会话会自动加载该 Skill。
7. 调用新的 `baiducloud-*` 或 `qianfan-*` Skill 时，仍然要经过
   `baiducloud-gateway` 和 `qianfan-gate` 规则。

对于不执行任何 Skill 的纯问答，不要运行本规则。
