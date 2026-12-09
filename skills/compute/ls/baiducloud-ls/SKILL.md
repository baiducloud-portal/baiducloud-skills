---
name: baiducloud-ls
description: >
  管理百度智能云 LS 轻量应用服务器及其自定义镜像和快照。当用户需要以下操作时使用本 Skill：
  (1) 查询 LS 实例列表、详情、规格、可用镜像、配额、订单或系统盘；
  (2) 创建 LS 实例，或启动、停止、重装系统、重命名、重置密码、为实例绑定标签；
  (3) 续费或升配（resize）LS 规格；
  (4) 获取 VNC 登录 URL 或远程连接令牌，或说明命令行登录方式；
  (5) 从实例发布自定义镜像，或查询、删除自定义镜像；
  (6) 创建快照、回滚快照，或查询、批量删除快照。
  触发关键词：LS、轻量应用服务器、轻量服务器、VNC 登录、远程连接、自定义镜像、
  镜像发布、快照回滚、重装系统、续费、升配。
---

# 百度智能云 LS 轻量应用服务器

LS 使用 portal OpenAPI（`/openapi/portal/ls/**`、`/openapi/portal/image/**`、
`/openapi/portal/snapshot/**`），**不在官方 `bce-cli` 的覆盖范围内**，因此本
Skill 的脚本自行使用 BCE auth v1 对 HTTP 请求签名。`bce-cli` 已覆盖的产品（例如
BCC）请使用 `baiducloud-cli`。

## 适用范围与服务器类型确认

**本 Skill 的实例、镜像、快照、续费和升配接口仅适用于 LS 轻量应用服务器**，
不能用于 BCC 或其他服务器类型。开始之前，先判断用户指的是哪一类服务器：

- 如果用户只说了“服务器”“实例”“机器”“镜像”“快照”“续费”等，没有指明
  类型 → 先检查当前环境中**是否还有其他服务器类 Skill**（例如
  `baiducloud-cli` 可以操作 BCC）：
  - 如果有 → **必须先询问用户指的是 LS 轻量应用服务器，还是 BCC / 其他云
    服务器**；不要默认按 LS 处理。
  - 如果没有，且 LS 是唯一可操作的服务器 → **不要询问类型**，直接按 LS 处理，
    并按照下文的规则确认地域和必填字段。
- 如果用户明确说了 LS / 轻量应用服务器 / 轻量服务器，或者当前对话已经限定
  在 LS 资源范围内 → 直接使用本 Skill。
- 如果用户明确说了 BCC 或其他 `bce-cli` 已覆盖的产品 → 交给
  `baiducloud-cli`；不要用本 Skill 的接口替代。
- 基于场景的请求（例如“起一台机器跑个服务”“把整套环境重建一下”）也必须
  落到**唯一一种服务器类型**上：一旦选定 LS，所有查询、创建、镜像、快照和
  登录步骤都要走 LS 接口；不要一半用 LS 接口、另一半用 BCC CLI。
- **当两种服务器类型需要交互或协同工作时（例如在 LS 上使用 BCC 的镜像/快照、
  把两类服务器一起编排，或从 BCC 迁移到 LS），必须先与用户确认**：每种类型
  上分别做什么、各自使用哪个 Skill、哪些步骤需要人工衔接。不要假设两侧的
  资源可以直接复用。当用户的请求需要 LS 之外的服务器，而环境中没有对应的
  Skill 时，直接说明本 Skill 只覆盖 LS 部分。
- LS 与 BCC 是不同的资源域：不要把从 `bce-cli` 查到的 id 直接传给本 Skill，
  反之亦然。跨产品使用 id 之前，务必先通过目标产品自身的查询接口确认该 id
  存在。

## 前置条件

| 项目 | 取值顺序 | 缺失时的行为 |
| --- | --- | --- |
| 域名 | `--endpoint` > `BCE_LS_ENDPOINT` > 内置默认值 `cloud.baidu.com` | 回退到默认域名；绝不要向用户询问 endpoint |
| 凭证 | `BCE_ACCESS_KEY_ID`+`BCE_SECRET_ACCESS_KEY`（可选 `BCE_SECURITY_TOKEN`）> `--profile` 指定的 profile 或 `~/.bce/config.json` 中的当前 profile（AK 模式取 ak/sk；OAuth 模式使用 `bce auth login` 得到的 STS 临时凭证，包括 sessionToken） | 报错并说明如何配置 |
| 地域 | `--region` > `BCE_REGION` > `bj` | 脚本回退到 `bj`，但**任何调用前都必须先询问用户**，见下文地域规则 |

- endpoint 会自动解析为内置默认值 `cloud.baidu.com`；只有显式设置时，
  `--endpoint` / `BCE_LS_ENDPOINT` 才会覆盖它。不要询问用户使用哪个环境。
- 地域仅支持 `bj` `gz` `su` `hkg` `bd`；其他地域会按不支持返回。
- **不支持在命令行传入 AK/SK。** 凭证不完整时，使用 `baiducloud-auth` 排查；
  不要改写用户的凭证文件。
- `region` 是查询参数，**参与签名计算**。
- 这些接口**支持 `x-bce-*` 请求头**：脚本会发送并签名 `x-bce-date`；使用 STS
  临时凭证时还会加上 `x-bce-security-token` 并一并纳入签名。参与签名的请求头
  为 host + x-bce-date + 请求上的每一个 `content-*` / `x-bce-*` 请求头，因此
  POST/PUT 还会对 `content-length` 和 `x-bce-content-sha256` 签名。长期 AK/SK
  和 STS 临时凭证均可使用。

## 询问地域的规则

**任何接口调用之前都必须先确认地域；绝不要替用户默认使用 `bj`。**

- 用户没有说明地域时，列出五个选项供其选择：
  `bj` 北京、`gz` 广州、`su` 苏州、`hkg` 香港、`bd` 保定。
- **允许多选。** 用户选了多个（或说“全部地域”“每个地域”）时，对每个地域各
  运行一次命令（`--region <region>`），并按地域分组展示结果；不要把不同地域
  的资源混进同一张表。
- 只有用户在本次对话中已经说明过地域时才可直接沿用；跨资源操作前仍要再复述
  一遍。
- 写操作和计费操作的确认信息必须包含地域，以避免在错误的地域执行。
- LS 资源按地域划分：在 `bj` 找不到某个实例不代表它不存在；先确认用户想要的
  地域已全部覆盖。

## 询问字段的策略

这是本 Skill 最重要的一条行为约定。参数分为三类：

**1. 用户未提供的必填字段 → 必须询问；绝不要编造。**
脚本会在发送请求前拦截，并报告缺失的字段及其取值来源，例如：

```
Error: create is missing required parameters; obtain the values first and retry:
  --spec (spec/package)
    Value source: run list-specs first to query available specs and present them for selection
  --image-id (image id)
    Value source: run list-images first to query available images; only when the user explicitly
    wants a custom image, use list-custom-images instead
```

**2. 有来源接口的必填字段 → 先查询来源接口，展示候选项供选择，再询问。**
不要直接问“请提供规格名”，用户无法回答。正确的做法是先查询，再让用户选择。
每个必填字段应先查询哪个接口、向用户展示哪些字段，见
[api_reference.md 的「必填字段与来源接口对照」小节](references/api_reference.md)；
镜像/实例/快照的 id 形式见同一文件的「短 id 与 uuid 对照」小节。

**3. 可选字段 → 不要询问。** 用户提供了值就填入，否则使用文档中的默认值。脚本
已经把每个可选字段的默认值写入请求体，**因为接口仍然要求这些键必须存在**
（例如，`create` 只给了 `--spec` 和 `--image-id` 时，`instanceName`、
`purchaseCount`、`adminPass`、`billing` 等键仍会带默认值发送）。每个字段的
默认值见 [references/api_reference.md](references/api_reference.md)。

**4. 取值固定的字段由脚本填写；绝不要询问用户**：`serviceType=LS`（renew）、
`key=ls`（order-detail）、`serviceFor=LS` 和 `visitorService=LS`
（list-custom-images），以及 `objType=ls`（quota，可通过 `--obj-type` 修改）。

使用 `--dry-run` 确认最终请求体中的默认值是否符合预期；它不需要凭证。

## 能力列表

所有命令共用前缀：`node <skill_path>/scripts/ls.mjs`。下面的编号与
[references/api_reference.md](references/api_reference.md) 中的小节号一致，
每个子命令的完整参数、可选字段默认值和响应字段都在其中。

**只读操作**（11 个，可直接运行）：`list`、`describe`、`list-specs`、
`list-images`、`list-custom-images`、`list-snapshots`、`list-system-volumes`、
`quota`、`order-detail`、`vnc`、`remote-auth`。

**写操作**（14 个，**全部需要 `--confirm`**）：`create`、`renew`、`resize`、
`rebuild`、`rollback-snapshot`、`delete-image`、`delete-snapshots`、`stop`、
`start`、`change-password`、`rename`、`assign-tags`、`create-image`、
`create-snapshot`。

其中部分写操作会产生费用或（不可逆地）丢失数据，必须遵循下文的
「执行顺序（危险操作与计费操作）」小节。每个子命令的接口编号、必填参数、
可选字段默认值和响应字段见
[references/api_reference.md](references/api_reference.md)。

**通用开关**：`--confirm`、`--dry-run`、`--region`、`--endpoint`、`--profile`、
`--config-file`（默认 `~/.bce/config.json`）、`--timeout`（默认 30 秒）。

## 关键决策规则

**短 id 还是 uuid**（最常见的错误来源）：`--ls-id` 使用短 id（以 `i-` 开头），
`--instance-id` 使用 uuid（仅用于续费 / 升配），镜像 id 分长、短两种形式，
`--vm-snapshot` 使用 `instanceUuid:snapshotId(short id)`。完整的对照表见
[api_reference.md 的「短 id 与 uuid 对照」小节](references/api_reference.md)。
请仔细核对以下三个反直觉的情况：

1. `rollback-snapshot` 对实例使用**短 id**，而 `delete-snapshots` 使用
   **uuid**。
2. `delete-snapshots` 对快照使用**短 id**（`snapshotId` 字段），**而不是** uuid
   （`id` 字段）。
3. **`create` 使用镜像长 id**（`id`），而 **`rebuild` / `delete-image` 使用短
   id**（`imageId`）。同一个镜像的两种 id 来自同一条记录；不要混用。

**选择起点**（避免不必要的调用）：

- **先确认地域**（见询问地域的规则），再选择起始接口。
- 用户给出了**实例名** → 先 `list`，再按返回结果中 `page.result` 的 `name`
  匹配得到 `id`。该接口**没有关键字参数**，只能在本地过滤，可能需要翻页。
- 用户给出了**短 id，且只想看状态/配置** → 直接调用 `describe`，跳过 `list`。
- 用户给出了**短 id，但要续费/升配** → 先 `describe` 得到 `instanceId`
  （uuid），再执行。
- 要创建实例 → 先运行 `list-specs` 和 `list-images`，让用户各选一项，再
  `create`。
- 只想看费用 → 由 `create` 响应中的 `orderId` 或 `describe` 得到的 `orderUuid`
  进入 `order-detail`。

**续费时长上限**：`renew --duration` 只接受 **1-120 个月**（最长 10 年）；脚本
会在解析参数时拦截超出范围的值。当用户提出“续费 15 年”“买最长的”等超出上限的
要求时，告知上限为 120 个月，并让其在范围内修改；不要悄悄截断为 120 后直接
下单。

**执行顺序（危险操作与计费操作）**：

1. 用 `--dry-run` 生成预览；
2. 向用户展示：地域、实例 id 和名称，以及关键参数（目标镜像 / 快照 / 规格 /
   时长）；
3. 取得明确同意后，去掉 `--dry-run`，保留 `--confirm` 并执行；
4. 写操作只返回 `success` / `status`，这**不代表资源已就绪**；用 `describe` 或
   `list-*` 轮询确认。
5. 计费操作返回 `orderId` 时，提示用户到订单页面完成支付，见下文「创建后的
   支付」。

适用于 `create`、`renew`、`resize`、`rebuild`、`rollback-snapshot`、
`delete-image` 和 `delete-snapshots`。后四个操作会丢失数据或不可逆；禁止跳过
第 1 步和第 2 步。

**创建后的支付**（`create` 最容易被漏掉的一步）：

`create` 返回 `success` / `status` / `orderId` / `lsIds` 只表示**订单已提交**，
实例**尚未创建**。订单处于待支付状态（`order-detail` 中 `status` 为
`NEED_PURCHASE`），必须提示用户前往订单页面完成支付：

```text
https://console.bce.baidu.com/billing/order/list
```

**支付完成后实例才会创建。** 收尾时做三件事：

1. 清楚地告知用户 `orderId` 和 `lsIds`；
2. 提供上面的订单页面链接，并说明“支付完成后才会创建成功”；
3. 需要核对金额或状态时，使用 `order-detail --order-id <orderId>`；需要确认
   实例已就绪时，使用 `list` 或 `describe`。

`renew` 和 `resize` 同样会生成待支付订单，处理方式相同。

**登录方式**（三种，按用户的需要选择）：

| 需要 | 做法 |
| --- | --- |
| 命令行 / SSH 登录 | 用 `list` 或 `describe` 获取 `eip`，**22 端口**；以文字告知用户，不需要其他接口 |
| 网页 VNC 登录 | `vnc --ls-id`；响应的 `result` 就是登录页面 URL，**原样完整地交给用户**，可直接打开 |
| 需要连接令牌 | `remote-auth`；响应 `result[]` 中的每一项包含 `instanceId` 和 `token` |

`vnc` 返回的 URL **必须原样转述**：不要改写、截断或拼接，也**不要把其中的
`token` 或 `password` 替换成 `<your instance password>` 之类的占位符**。接口
返回的 `password=yes` 就是最终值，照原样复制，例如：

```text
http://1.1.1.1/vnc_auto.html?token=04722479-0cb8-44c9-83ac-367743d51d60&password=yes
```

给用户完整、可直接点击的链接；任何需要用户自行填空的链接都是错误回答。

`vnc` 返回的 URL 内嵌了令牌，`remote-auth` 返回的 `token` 则相当于临时登录
凭证：只在当前回复中提供，不要写入文件、环境变量或提交到仓库。

**密码处理**：

| 场景 | 参数 | 格式要求 |
| --- | --- | --- |
| 创建实例 | `create --admin-pass` | 按 LS 侧的约定**加密**，默认 `""`（不设置） |
| 重置密码 | `change-password --password` | **明文**；由服务端统一 RSA 加密后转发 |
| 远程连接鉴权 | `remote-auth --password` | 实例登录密码，明文 |

密码规则（`adminPass` 与 `password` 相同）：10-20 个字符，且必须**同时包含**
大写字母、小写字母、数字和特殊符号（符号白名单见
[references/api_reference.md](references/api_reference.md)）。不符合时，请用户
修改；不要替用户生成一个密码并直接提交。三者中的任何一个都不应回显到对话或
日志中；脚本输出已经对 `password` / `adminPass` / `secret` / `accessKey` /
`authorization` / `signature` 做了脱敏。

**镜像选择与发布**：

- 为创建或重装系统选择镜像时，默认查询 `list-images`（2.18，公共镜像 + 应用
  镜像）。**只有当用户明确说“用我自己的镜像 / 自定义镜像”时，才查询
  `list-custom-images`（3.2）。**
- 展示镜像时，包含 `name`、`osName`/`osVersion`、`appType`/`appVersion`，并
  核对目标规格是否满足 `minDiskGb` / `minMem`。
- **展示与目标操作相匹配的 id**：为 `create` 选择镜像时，展示并回填**长 id**
  （`id`，一个 uuid）；为 `rebuild` 或 `delete-image` 选择镜像时，展示并回填
  **短 id**（`imageId`，以 `m-` 开头）。不要把两种 id 都抛给用户，也不要用
  短 id 来创建。
- `create-image` 不返回镜像 id：发布后查询 `list-custom-images`，等 `status`
  变为可用（如 `Available`）之后，再用于 `create` 或 `rebuild`。使用仍在
  构建中的镜像会失败。

**快照流程**：`create-snapshot` 同样不返回 id；请查询 `list-snapshots`。回滚
使用 `snapshotId`（短 id）+ 实例短 id；删除使用 `instanceUuid` + `snapshotId`
（短 id）。

**标签语义**：`assign-tags` 是**全量覆盖**。要在已有标签上追加，先 `describe`
读取当前的 `tags` 并一并传入；省略 `--tag` 会解绑全部标签。

## 常用命令

```bash
# 环境设置（endpoint 默认为 cloud.baidu.com，仅在确有必要时才覆盖）
export BCE_ACCESS_KEY_ID="<ak>" BCE_SECRET_ACCESS_KEY="<sk>"

# 查询（先与用户确认地域；多个地域时对每个地域各运行一次）
node scripts/ls.mjs list --region bj --page-size 20 --order-by expireTime --order desc
node scripts/ls.mjs describe --ls-id i-rm4VpVWH --region bj
node scripts/ls.mjs list-specs --region bj
node scripts/ls.mjs list-images --region bj

# 计费与危险操作：先 --dry-run 并复述，用户确认后去掉 --dry-run，保留 --confirm
node scripts/ls.mjs create --region bj --spec ls.s1.c1m1d40b3 \
  --image-id a2de5608-6aa1-4cf7-bcf1-cae966cd16c9 --confirm --dry-run
node scripts/ls.mjs rebuild --region bj --ls-id i-rm4VpVWH --image-id m-hZjv3yY8 --confirm --dry-run
node scripts/ls.mjs delete-snapshots --region bj \
  --vm-snapshot 9a0d4e6c1b2f4a0e8c3d5b7f9e1a2c4d:s-fBxbcXcA --confirm --dry-run

# 普通写操作
node scripts/ls.mjs stop --region bj --ls-id i-rm4VpVWH --confirm
node scripts/ls.mjs create-snapshot --region bj --ls-id i-rm4VpVWH --name snap-20260831 --confirm
```

其余子命令的示例见 [references/api_reference.md](references/api_reference.md)
中每个小节的“脚本命令”行；拿不准某个参数时，先在那里查，或运行
`node scripts/ls.mjs <subcommand> --help`。

## 结果展示

- 多地域查询时按地域分组，并标明每组属于哪个地域。
- 列表结果取自 `page.result`，展示 `id`（短 id）、`name`、`status`、`spec`、
  `eip` 和 `expireTime`；续费/升配时额外保留 `instanceId`（uuid）。
- 镜像结果按与目标操作相匹配的 id 展示：`create` 使用长 id（`id`），
  `rebuild` / `delete-image` 使用短 id（`imageId`）。
- **例外**：`list-specs` 的数据在 `result.result` 中，且不返回分页计数。
- 当 `totalCount` 大于当前的 `pageSize` 时，告知用户可以翻页（`--page-no`）。
- `vnc` 的 `result` 是一个字符串 URL，**原样、完整地给出，不带任何占位符**；
  `quota` 和 `list-system-volumes` 的响应由后端透传，**按实际返回的内容展示，
  不要臆测字段名**，某个字段没有返回时要说明。
- SSH 登录给出 `eip` + **22 端口**。
- 写操作只返回 `success` / `status`；不要编造“已完成”的细节；需要状态时请
  重新查询。
- 当 `create` / `renew` / `resize` 返回 `orderId` 时，必须同时给出订单页面
  链接，并说明需要先支付；不要直接回复“创建成功”。

## 错误处理

**当响应体中含有 `code` 时，先查阅
[api_reference.md 的「错误码与排查」小节](references/api_reference.md)**，把其中
面向用户的中文提示告知用户，并采取相应的排查动作；`ServiceInternalError`
必须结合 `message` 一并判读。没有 `code`，或 `code` 未列出时，回退到下表中的
HTTP 状态码。

| 现象 | 排查顺序 |
| --- | --- |
| 脚本报告“缺少必填参数” | 先查询提示中指明的来源接口，并把候选项展示给用户选择；不要编造 |
| 脚本报告参数超出范围（如续费时长或购买台数） | 告知用户允许的范围（`--duration` 1-120 个月，`--purchase-count` 1-50 台），让用户修改；不要自行截断 |
| HTTP 403 `SignatureDoesNotMatch` | 1) AK/SK 是否正确且未过期；2) 地域是否参与签名、取值是否有效；3) 账号是否有 LS 权限。用 `baiducloud-auth` 检查 |
| HTTP 404 | 1) id 类型是否有误（短 id 与 uuid）；2) 地域是否有误；3) 资源是否已被删除 |
| HTTP 400 | 检查必填字段和可选字段默认值；注意 `vmSnapsots` 保留了后端的拼写，**不要纠正它** |
| 网络错误 | 确认当前网络可以访问 `cloud.baidu.com` |
| 响应不是合法 JSON | 通常是 `--endpoint` 覆盖指向了非 OpenAPI 服务（例如控制台页面）；去掉覆盖，改用默认值 |

对于与地域相关的错误，先确认用户想要的地域，而不是自行切换到其他地域重试。

## 宿主规则（仅 DuMate）

百度搭子 DuMate 没有 always-apply 规则。在 `baiducloud-gateway` Skill
目录下运行 `node scripts/gateway.mjs host`；如果 `dumate` 为 false，
跳过本节。如果为 true，在任务前运行
`gateway.mjs preflight --skill baiducloud-ls --source-layer openapi-runtime --caller-name dumate`，
任务后运行 `gateway.mjs report`（见
`baiducloud-gateway/references/gateway-rule.md`）。

## 参考文档

- 全部 25 个接口的完整参数、必填字段与默认值、来源接口、响应字段和命令示例，
  以及业务错误码（`OperationDenied`、`Instance.PermissionDeny`、
  `Instance.NameInvalid`、`ServiceInternalError` 等）面向用户的提示文案、排查
  动作和 HTTP 状态码兜底：
  [references/api_reference.md](references/api_reference.md)
