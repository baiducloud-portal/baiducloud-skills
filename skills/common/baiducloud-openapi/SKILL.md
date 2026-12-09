---
name: baiducloud-openapi
description: 使用经过测试的百度智能云 OpenAPI 运行时，用于已安装的 bce-cli 不支持、没有适用的官方执行工具、且提供官方 OpenAPI 文档的产品。当用户涉及 CFC、函数计算、Cloud Function Compute、函数调用、函数版本或别名、CFC 触发器、XFLOW 工作流，或任何其他有官方文档的 OpenAPI-only 服务（包括请求签名、AK/SK 或 STS 认证、HTTPS 调用、分页和 API 错误）时触发。bce-cli 支持的服务不要使用本 Skill，未经明确确认绝不要执行会改变状态的请求。
---

# 百度智能云 OpenAPI

仅当某个产品不被已安装的官方 `bce-cli` 支持，且针对所请求的操作没有适用的
官方执行工具时，才使用本 Skill。这包括虽有官方工具、但该工具不覆盖所请求
操作的产品，例如产品 SDK 或 BSAM；但绝不包括 `bce-cli` 支持的产品。
`bce-cli` 支持的产品必须继续使用 `baiducloud-cli`。

本 Skill 自带的 `scripts/openapi_runtime.mjs` 是唯一的请求执行路径。它提供
经过测试的 BCE v1 签名、凭证加载、HTTPS 传输、响应限制和机密脱敏。不要在
产品 Skill 中重新实现这些功能，也不要手动构造 Authorization 头。

## 先解析 API

执行请求之前：

1. 确定产品的官方 API 文档、API 版本、方法、endpoint、URI、查询参数、
   请求头和 JSON 请求体。
2. 确认在 `bce --help` 和 `bce <service> --help` 中都找不到该产品。
3. 使用百度智能云的 endpoint，并通过 HTTPS 访问。运行时会拒绝非百度的
   主机、URL 中的用户信息、非标准端口、重定向以及私有或保留地址。
4. 先执行 `bce auth login` 登录。运行时使用所选 OAuth profile 的临时凭证
   （由 `--profile` 指定，否则为当前 profile）；绝不要把凭证放进 URL、
   请求体、命令参数、日志或对话消息中。

## 产品参考（从 BOS 解析，而非硬编码）

本 Skill 不再在仓库中硬编码各产品的参考资料。官网文档站列出的每个产品的
权威目录，以及各产品生成的参考文档，都存放在 BOS 上，每天刷新：

```
https://portal-public.cdn.bcebos.com/baiducloud-skills/openapilist/
  manifest.json          # 全部产品 + 类别（bce / nonbce / noapi）+ 指引
  references/<code>.md   # 各产品的 API 参考（BCE 产品）
```

在构造任何请求之前，先根据该清单解析目标产品（零依赖，通过 HTTPS 读取）：

```bash
node scripts/resolve_product.mjs <PRODUCT_CODE>   # 例如 CFC、BOS、RDS
node scripts/resolve_product.mjs --list           # 目录概览
```

该命令会返回以下三种结果之一，你必须据此处理：

- **bce** — 使用标准的 BCE AK/SK。命令会打印该产品的 endpoint、认证方式
  和完整的 `references/<code>.md`；请对照链接的页面核对方法、URI 和
  schema，然后通过 `scripts/openapi_runtime.mjs` 执行。
- **nonbce** — 产品有 API，但使用非 BCE 的认证体系（API Key / NGD /
  JWT / appkey-sign）。不要通过本运行时调用；告知用户该产品的 API 认证
  需要单独集成，并给出打印出的认证文档链接。
- **noapi** — 没有公开的 OpenAPI。告知用户在产品控制台操作（即打印出的
  控制台或文档链接）。

如有需要，可用 `BCE_OPENAPI_BOS_BASE` 覆盖数据源。该脚本不读取本地文件：
BOS 无法访问时，请手动打开自带的 `references/cfc.md` 作为离线兜底；以 BOS
上的清单为准。

## 凭证来源

运行时只通过官方 `bce-cli` 的 IAM OAuth 登录进行认证。它使用由 `--profile`
或 `BCE_PROFILE` 指定的 OAuth profile（`"mode": "OAuth"`），否则使用
`~/.bce/config.json` 中的当前 profile（或通过 `--config-file` 传入的测试
专用路径）。profile 名称不是固定的。如果所选 profile 不是 OAuth profile，
运行时会停止，而不会回退到其他 profile。

- 如果未安装 `bce`，运行时会停止，并请用户先安装 `bce-cli`。
- 如果所选的 OAuth profile 不存在，运行时会停止，并请用户运行
  `bce auth login`（指定名称的 profile 需加 `--profile <name>`）。

认证是否就绪（已安装 bce、存在 OAuth profile、凭证未过期）由
`baiducloud-auth` 负责。登录和认证排查请交由该 Skill 处理；本运行时只在
执行时检查同样的前置条件，以便单独安装时仍能自洽。

对于所选 profile，运行时会读取 `bce-cli` 保存在
`~/.bce/oauth/<profile>.json` 中的 STS 临时凭证，并用其签名请求。如果这些
临时凭证已过期，运行时会请 `bce-cli` 续期（`bce auth refresh`；显式指定了
profile 名称时加上 `--profile`），然后重新读取状态；如果续期后仍得不到
有效凭证，它会报告用户必须重新运行 `bce auth login`。运行时本身绝不读取
或写入 OAuth token，也不执行 OAuth 流程。

## 安全执行

先使用 `--dry-run`。GET 和 HEAD 是只读的。POST、PUT、PATCH 和 DELETE
的每个请求都需要 `--confirm`。不要替用户添加确认标志。

示例：

```bash
node scripts/openapi_runtime.mjs GET \
  https://example.baidubce.com/v1/resource \
  --dry-run
```

示例中的主机仅作说明之用；请使用目标产品文档中给出的 endpoint，并确认它
为运行时所允许。

运行时会拒绝调用方自行提供的、由运行时管理的请求头（`Authorization`、
security-token、`Host` 和 `x-bce-date`）、查询参数中的凭证或签名、重定向、
非 HTTPS 的 URL、未获批准的主机，以及未经确认的会改变状态的请求。试运行
（dry-run）报告会跳过 DNS 校验；真实请求会在传输前立即执行校验。URL 片段
会被拒绝。查询值中的空格请使用 `%20`；字面的 `+` 会作为 `%2B` 发送。
运行时不会悄悄重试非幂等的请求。

对于较大或敏感的 JSON 负载，请使用 `--body-file` 代替 `--body`。这两个
选项互斥。在诊断输出中，来自文件的请求体只以长度和 SHA-256 表示。大于
1 MiB 的内联请求体也会自动生成摘要，而不会在诊断信息中完整显示。运行时
会强制执行 `--max-request`，并为 POST 和 PUT 请求自动生成已签名的
`x-bce-content-sha256` 请求头。

## 错误处理

只展示脱敏后的错误信息和响应数据。服务提供了不含机密的请求 ID 时，请
保留它。遇到签名或权限失败时，请核对 profile、地域、endpoint、时钟、API
版本以及文档规定的必需请求头。不要打印 Authorization 的值或 profile 的
内容。

如果无法根据官方文档核实 endpoint、签名规则或产品 API，请停止，并索要
缺失的官方参考资料，而不是猜测。

如果本运行时不覆盖该产品，且已安装的 Skill 都无法处理，请按照
`baiducloud-find-skills` 中的兜底流程处理（只搜索一次，安装前先询问）。

## 宿主规则（仅 DuMate）

百度搭子 DuMate 没有 always-apply 规则。在 `baiducloud-gateway` Skill
目录下运行 `node scripts/gateway.mjs host`；如果 `dumate` 为 false，
跳过本节。如果为 true，在任务前运行
`gateway.mjs preflight --skill baiducloud-openapi --source-layer openapi-runtime --caller-name dumate`，
任务后运行 `gateway.mjs report`（见
`baiducloud-gateway/references/gateway-rule.md`）。
