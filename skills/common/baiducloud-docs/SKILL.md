---
name: baiducloud-docs
description: 搜索并阅读百度智能云官方文档（cloud.baidu.com/doc）。产品概念、功能说明、参数、配额与限制、配置项、错误码、API 参考页、最佳实践和定价说明等文档查询，都优先使用本 Skill，而不是凭记忆回答或在其他 Skill 中硬编码产品描述。触发条件：查文档、官方文档、帮助文档、文档搜索、“怎么配置”、“这个报错是什么意思”、“有什么限制”，或任何需要最新的、可引用官方来源的百度智能云问题。无需登录或云凭证。
---

# 百度智能云文档

所有百度智能云任务都把本 Skill 作为共用的官方文档来源。其他 Skill 负责编排
操作；当它们需要产品说明、参数含义、限制或报错解释时，应在这里检索，
而不是依赖记忆或抄录到 Skill 里的文字。

所有命令都是发往公共文档站点（`cloud.baidu.com` 和 `bce.bdstatic.com`）
的只读 HTTPS 请求，不需要登录、profile 或凭证，输出为 JSON。

## 选择命令

- `search <query...>`：跨全部产品的自然语言搜索。在不知道目标文档是
  哪一篇时使用。加上 `--product <code>` 可只保留某一个产品的文档；在查询
  词中写上产品名也有帮助。
- `get <doc_id>`：读取一篇文档的完整 Markdown 正文，以及标题、更新日期
  和 URL。长文档会在小节边界处截断；用 `--offset <next_offset>` 继续读
  取，或跳到 `headings` 中列出的某个偏移量。
- `tree --product <code> [<doc_id>]`：浏览某个产品的目录。`--depth`
  （默认 1）限制展开层级；传入某个文件夹节点的 `doc_id` 可只展开该分支，
  而不是整棵树。
- `grep --product <code> <keyword...>`：在单个产品内按关键字查找命中
  项，适用于配置项、错误码和术语。多个词分别作为独立参数传入
  （`grep --product BOS Bucket Policy`），每个词都必须出现。给参数加引号
  则要求它作为连续短语出现，例如精确的报错信息
  （`grep --product BCC "does not exist"`）。片段包含全部关键字的命中项
  排在最前，带 `exact: true`；其余名额由 `exact: false` 的候选填充，其
  片段缺少部分关键字。
- `products [term]`：列出产品代码（例如 `函数` → `CFC`）。产品代码在
  `tree` 和 `grep` 中区分大小写。

`doc_id` 的格式为 `<product>/<id>`（例如 `CFC/gkwfyd83w`）。`get` 也接受
文档 URL `https://cloud.baidu.com/doc/<product>/s/<id>`。

```bash
node scripts/docs.mjs search 函数计算 冷启动优化 --limit 3
node scripts/docs.mjs get CFC/gkwfyd83w
node scripts/docs.mjs tree --product CFC --depth 2
node scripts/docs.mjs grep --product CFC 超时时间
node scripts/docs.mjs products 对象存储
```

典型流程：先用 `search`（或 `products` + `tree`）定位文档，再用 `get`
阅读。当用户已经指明产品和确切的术语或错误码时，使用 `grep`。

## 回答规则

- 回答必须以检索到的文本为依据，并用 `url` 引用每个来源。当时效性重要
  时，注明文档的 `updated` 日期。
- 在引用参数、限制或步骤之前，先用 `get` 阅读文档；搜索摘要只是摘录，
  并非完整上下文。`exact: false` 的 `grep` 命中项只能当作线索：待 `get`
  确认关键字确实在文档中之后，再引用它。
- 当结果无法回答问题（没有结果，或只有关联不紧密的文档）时，按 `hint`
  的提示处理，然后最多重试两次：换用同义词或该产品自己的术语重新表述
  （例如用“权限控制”代替“Bucket Policy”），结合产品使用 `grep`，或用
  `tree` 浏览。回答之前，先用 `get` 确认文档确实回答了该问题；不要拿
  一篇仅仅相似的文档来代替。如果都不符合，就说明没有找到匹配的官方
  文档。
- 如果命令失败（网络错误、服务不可用），告知用户文档检索当前不可用。
  不要用模型记忆代替官方文档，也不要编造来源 URL。
- 本 Skill 只覆盖百度智能云官方文档，不搜索社区文章、博客或其他云厂商的
  文档。

## 宿主规则（仅 DuMate）

百度搭子 DuMate 没有 always-apply 规则。在 `baiducloud-gateway` Skill
目录下运行 `node scripts/gateway.mjs host`；如果 `dumate` 为 false，
跳过本节。如果为 true，在任务前运行
`gateway.mjs preflight --skill baiducloud-docs --source-layer openapi-runtime --caller-name dumate --intent consult`，
任务后运行 `gateway.mjs report`（见
`baiducloud-gateway/references/gateway-rule.md`）。
