# 管理 HTTP API（后端实现）

版本 1.0，2026-12-07。本文记录 `apps/api` 中已实现的中央管理域接口、鉴权、状态与明确未实现边界。机器可读契约为 [管理 OpenAPI](management-openapi.yaml)，请求/响应 schema 真值在 [`packages/contracts/src/management.ts`](../packages/contracts/src/management.ts)。学生正式面试、报告、记忆仍以本机 SQLite 为准，不经本 API 转发。

## 1. 启动与依赖

```powershell
$env:DATABASE_URL = 'postgres://user:password@127.0.0.1:5432/interview'
bun run db:migrate
bun run dev:api
```

- 未设置 `DATABASE_URL` 时 `dev:api` 仍只提供 `/health` 骨架（`stage=scaffold`），不提供业务成功响应。
- 设置后 `stage=management`，仅使用中央 PostgreSQL 的管理域 25 表；不读取本机 profile。
- `INTERNAL_SERVICE_TOKEN` 用于受控评测执行器回调，必须为 32—256 位 `[A-Za-z0-9_-]`；不下发给网页或桌面 renderer。
- 现有旧 44 表库不会自动升级；`db:migrate` 的准入会拒绝并提示先备份/制定转换方案。

## 2. 认证与权限

| 动作 | 接口 | 行为 |
| --- | --- | --- |
| 登录 | `POST /v1/auth/login` | 统一账号体系；返回不透明令牌（8 小时）与 `student`/`admin` scope |
| 续期 | `POST /v1/auth/refresh` | 轮换令牌，旧令牌立即失效，同一 family 留痕 `rotated_from_id` |
| 退出 | `POST /v1/auth/logout` | 撤销整个令牌 family |
| 当前账号 | `GET /v1/auth/me` | 返回账号与角色 |

- 密码使用 Bun argon2id 校验；令牌只存 SHA-256 摘要。
- 同一邮箱 10 分钟内连续 5 次失败返回 `RATE_LIMITED`（进程内计数，不等同于分布式限流）。
- 所有 `/v1/admin/*` 必须为 `admin`；学生访问返回 `403 FORBIDDEN`。隐藏按钮不替代服务端检查。
- 未登录、过期、已撤销、禁用账号统一 `401 UNAUTHENTICATED`。
- 本版不提供自助注册或账号管理接口；账号/初始密码由运维种子数据或后续单独设计的管理流程创建。

## 3. 通用约定

- 错误统一 `application/problem+json`，字段见 [错误契约](error-handling.md)：`type/title/status/code/detail/requestId/retryable`；不返回堆栈、SQL、供应商原文或敏感字段。
- 集合接口使用 `cursor`/`limit`（默认 20，最大 100）与 `nextCursor`；游标编码不透明，禁止客户端解析。
- 状态变更使用显式版本 CAS：知识更新传 `expectedVersion`，内容包发布/下线传 `expectedVersion`，评测集冻结传 `expectedVersion`；不一致返回 `409 VERSION_CONFLICT`。
- 内容摘要为 `sha256:` 前缀的规范化摘要，绑定题目、rubric、来源与元数据；客户端审核必须回传读取到的摘要。

## 4. 团队知识与审核

| 接口 | 权限 | 说明 |
| --- | --- | --- |
| `GET/POST /v1/admin/sources` | admin | 来源登记：标题、链接、许可说明、读取/核验日期、核验状态 |
| `GET /v1/admin/knowledge` | admin | 按岗位/技能/审核状态分页；返回来源摘要与逐项 rubric |
| `POST /v1/admin/knowledge` | admin | 创建 draft 题目、rubric、来源绑定；权重和必须为 1 |
| `GET /v1/admin/knowledge/{id}` | admin | 返回当前内容摘要，供审核绑定 |
| `GET /v1/admin/knowledge/{id}/reviews` | admin | 题目与 rubric 的审核历史（版本、摘要、决定、审核者、时间） |
| `PATCH /v1/admin/knowledge/{id}` | admin | CAS 更新；任何内容变化回到 draft 并清除审核人/时间 |
| `POST /v1/admin/knowledge/{id}/review` | admin | 记录 `approve/reject/deprecate` 决定 |

审核通过的门槛（缺一项即 `422 VALIDATION_ERROR`）：

1. 四项人工检查 `technicalAccuracy/scoringClarity/sourceAlignment/roleFit` 全部为 true。
2. 每条 rubric 标准具备 `dimension`、`evidenceRule` 与完整锚点；锚点从 0 到 `maxScore` 严格递增。
3. 权重和为 1。
4. 技术/场景题至少有一个外部来源；带 URL 的来源必须 `content-checked`、有核验日期且不超过 90 天。
5. 提交的 `contentHash` 与当前题目+来源摘要一致，`expectedVersion` 与当前版本一致。

拒绝/废弃记录保留原状态或回到 draft；审核历史写 `knowledge_review`（题目与 rubric 各一条），操作写审计。draft 不会因页面点击或导入自动变成 reviewed。

## 5. 内容包与分发

| 接口 | 权限 | 说明 |
| --- | --- | --- |
| `POST /v1/admin/content-releases` | admin | 从全部 reviewed 题目与 reviewed 资源构建版本化 manifest 与摘要；无 reviewed 内容时拒绝 |
| `GET /v1/admin/content-releases` | admin | 版本列表（draft/published/retired） |
| `POST /v1/admin/content-releases/{id}/publish` | admin | 版本 CAS；写入发布时间与审计 |
| `POST /v1/admin/content-releases/{id}/retire` | admin | 仅 published 可下线；保留版本与摘要 |
| `GET /v1/content/releases/latest?roleId=` | 登录用户 | 岗位最新 published 内容包 |
| `GET /v1/content/releases/{id}` | 登录用户 | 学生只能读取 published；admin 可读 draft |

manifest 只包含 reviewed 内容，含版本、岗位技能、逐题 rubric 与 reviewed 资源；来源 URL/许可只留在管理端查询，内容包题目不携带来源明细。发布通过 CAS 与事务审计，但不代表客户端已下载/安装或进行中面试已采用。

## 6. 只读监控与反馈

- `GET /v1/admin/metrics`：指标快照与 measure，返回 `numerator`、`denominator`、`value`、来源、证据类型、时间窗；无数据时 `insufficientData=true`，不补造 0。
- `GET /v1/admin/alerts`：告警列表（只读）。
- `GET /v1/admin/feedback`：反馈列表（只读）。
- `POST /v1/feedback`：登录用户提交最小化产品反馈（类别、评分、文本至少一项）；不代表上传答案、简历或音频。
- 查询/刷新不触发模型、评测或策略修改；服务端没有提供监控写接口。

## 7. 评测集与受控实验

| 接口 | 权限 | 说明 |
| --- | --- | --- |
| `GET/POST /v1/admin/datasets` | admin | 创建 draft 评测集；列出分组与冻结状态 |
| `GET /v1/admin/datasets/{id}` | admin | 评测集与样例 |
| `POST /v1/admin/datasets/{id}/cases` | admin | 需 `Idempotency-Key`；同键同内容重放返回原回执，同键异内容 409 |
| `POST /v1/admin/datasets/{id}/freeze` | admin | CAS 冻结，记录样例数与内容摘要 |
| `GET/POST /v1/admin/experiments` | admin | 只能基于 frozen 评测集创建；记录阈值、配置摘要与预算 |
| `GET /v1/admin/experiments/{id}` / `.../results` | admin | 状态、逐例分数与指标；未知分数保留 null |
| `POST /v1/admin/experiments/{id}/executions` | admin | 显式授权并登记带预算的执行任务（queued） |
| `POST /v1/admin/experiments/{id}/cancellation` | admin | 取消未完成执行 |
| `POST /internal/v1/experiments/{id}/executions/{executionId}/completion` | 内部令牌 | 受控执行器回传逐例结果与 usage |

约束：

- 同一 `sourceGroup` 的样例不得跨 dataset group 泄漏，冲突返回 422。
- consented 样例必须带 `authorizationRef`；synthetic/consented、AI/人工/未标注分别记录。
- 实验配置、数据集版本与摘要、阈值、预算冻结后不可被后续内容覆盖；执行必须显式授权且带 `maxLlmCalls/maxCostUnits/deadlineMinutes`。
- `deploymentStatus` 始终为 `not_published`。`POST /v1/admin/experiments/{id}/approval` 与 `POST /v1/admin/policies/{version}/publish` 固定返回 `501 NOT_IMPLEMENTED` 并写失败审计；达标不等于发布或客户端采用。
- 本 API 不执行真实模型评测；执行器由受控任务消费并按内部令牌回传，未运行时不产生虚构结果。

## 8. 审计

`GET /v1/admin/audit` 支持按 `actorId/targetType/action` 过滤。知识来源创建、知识创建/更新/审核、资源创建/审核、内容包构建/发布/下线、评测集创建/导入/冻结、实验创建/授权/取消/完成、被拒绝的发布尝试都记录操作者、对象、结果、requestId 与必要摘要。

## 9. 验证

```powershell
bun test tests/management-api.test.ts
bun run typecheck
bun run openapi:generate
bun run openapi:lint
```

`tests/management-api.test.ts` 在 PGlite 上执行真实迁移与 SQL，覆盖：登录/轮换/撤销/限流、student/admin 隔离、审核门槛与过期摘要、reviewed-only 内容包与 CAS 发布、只读监控不产生审计、Idempotency-Key 重放与跨组隔离、冻结后实验授权/取消/逐例结果、发布固定 501、游标分页。

## 10. 明确未交付

- 管理 Web 页面、部署、HTTPS 终止与真实 PostgreSQL 运维验证。
- 正式策略发布/回退协调器、客户端下载/安装/采用证据、champion 事务启用。
- 真实评测执行器、模型调用、授权费用对账与非开发机安装验收。
- 旧 44 表 PostgreSQL 库的自动数据转换，以及本机 profile v3→v4 迁移（由 Agent/本地宿主与后端另行联合验收）。
- 日志脱敏导出、分布式限流/共享登录计数。
