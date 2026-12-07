# 双端接口导航

版本 0.3。本文面向前端和后端联调；内部 Agent 工具、模型输出、调试与旧试点详情只在 feature/agent 维护。

## 1. 两条业务链路

| 链路 | 契约 / 状态 | 负责人 |
| --- | --- | --- |
| 学生桌面面试、报告、记忆、任务与预算 | [本地 stdio RPC](local-runtime-api.md)，实现和源 schema 在 feature/agent；主进程用 `@interview/local-agent-client` | 前端接主进程，Agent 提供运行时，后端接本地业务规则 |
| 学生录音、转写确认与题目播报 | 同一本地协议及[语音 schema](local-speech-schemas.json)；物理设备/安装需单独验收 | 前端采集/播放，Agent 校验/供应商适配 |
| 账号、管理查询/审核、知识分发、授权回传、评测任务 | [管理 HTTPS API](management-api.md) 与[管理 OpenAPI](management-openapi.yaml)；账号、审核、内容包、只读监控、评测集与受控实验已实现，正式策略发布仍为 501 | 后端维护 contracts/实现，前端据此接管理 Web |
| 旧 HTTP 面试/Agent 服务 | master 保留[历史 OpenAPI](openapi.yaml)，旧试点实现在 feature/agent | 仅回归，不继续作为新客户端主流程 |

管理 API 不承担新客户端正式会话的创建/答题/提交。服务器不能直接读取用户 SQLite；本地持久事件也不通过云端 SSE 续订。账号登录、供应商凭证授权、数据回传同意是三个独立动作。

## 2. 页面能力与本地接线

| 学生页面 | 当前可用入口（feature/agent） | 尚待补充 / 团队协同项 |
| --- | --- | --- |
| 关卡 | roles.list（六主技能＋独立collaboration，诚实draftCount）、session.create（含practiceMode与maxTurns=8） | 正式人工审核题库分发、桌面UI接线 |
| 试炼 | session.get/answers（澄清、弃评、逐轮反馈）、hint.status/hint.request（limited-hints-v1，默认已接入 `@interview/local-db` 本地持久仓储）及原命令/任务/语音 | 真实语音设备与桌面UI接线 |
| 战报 | session.report分页、session.get首屏，含有界原文证据、逐题分维评分、辅助作答标记和发布状态 | 跨量规统一汇总仍有意不提供 |
| 修炼 | learning.status/assignment.create/event.record/retest.plan/retest.pair（local-learning-v1，默认已接入 `@interview/local-db`） | verifyPractice 仅限宿主受信任路径；云端同步与桌面UI |
| 进化/面板 | profile.get、practice.recommendations、reflection.list（local-progress-views-v1）及 experiment.status/evaluate/rollback（local-experiments-v1，默认已接入 `@interview/local-db`） | 策略保持 not_published；云端管理台与桌面UI |

不能按原型假数据推断字段已开放。新增方法先确定输入/结果、状态、权限、幂等和错误，再改 contracts 和实现；renderer 不接收内部 workflow、rubric、来源全文或任意文件路径。

## 3. 管理 API 待定义资源

后端已提交的实现、鉴权、CAS/幂等与未实现边界见[管理 HTTP API](management-api.md)，机器可读契约为[管理 OpenAPI](management-openapi.yaml)。下表保留资源级设计范围；未列入实现文档的路径不视为可用，正式发布/回退固定返回 501：

| 资源 | 必须说明的契约 |
| --- | --- |
| 账号登录/续期/退出 | student/admin scope、令牌失效、撤销；账号/profile 切换不串本机数据 |
| 团队知识/rubric/资源与审核 | 分页/版本、审核者身份、内容和来源摘要、重复审核/旧版本冲突 |
| 内容包查询/下载 | manifest/摘要、发布状态、版本兼容、失败保留旧版、进行中面试固定版本 |
| 反馈/指标/样本导入 | 单独授权、最小字段、幂等键、来源/同源组、真人/合成、删除/撤回范围 |
| 监控查询 | 时间窗、岗位/策略、分子分母；只读，不触发模型、评测或策略变更 |
| 实验创建/运行/取消/查询/逐例结果 | 管理权限、冻结数据集/配置、单独预算、任务终态、失败与审计 |
| 将来正式发布/回退 | 权限、版本 CAS、幂等、事务审计、客户端安装/采用分别记录；未验收保持 not_published |

已实现路径、版本化 schema、错误/鉴权示例与时间/分页格式见[管理 HTTP API](management-api.md)。未实现明确返回未实现，不能用 mock 成功冒充交付。管理鉴权只在受信 API，网页隐藏按钮不能代替服务端检查。

## 4. 提示接口待定义约束

提示是本地Agent能力，不新增云端钱包或扣币API。初版每题2次有效提示；这里“题”指当前会话中的一次发题绑定，不能只按全局questionId计数，也不能因澄清、刷新、重启或再次确认转写重置。

新增契约至少覆盖：operationId、会话/当前题绑定与expectedRevision、提示状态/内容/版本、已用和剩余次数、任务与幂等回执、辅助作答状态。成功、运行中预占、失败释放、重复请求和超限要有明确状态及错误，具体方法名/字段由Agent提交contracts后生效，本文不声称已实现。

宿主在调用模型前校验当前题和原子预占，提交有效提示后计次。失败不返回伪提示；已提交但ACK丢失应查询/重放原结果。次数回退不清除供应商消耗，unknown继续阻断新派发。不得直接返回优秀答案或rubric全文；前端只展示提示及剩余次数，不自行改计数。

数据库负责人提供同一profile连接内的计数/预占/回执repository；Agent负责人实现RPC、提示生成/校验、任务生命周期与恢复，双方按[交接清单](database.md#8-数据库负责人交接清单)联调。

## 5. 共同约定

- 本地 operationId 标识业务幂等，jobId 标识异步任务，request.id 只关联一次 RPC；HTTP requestId 和幂等键另行定义，不能混用。
- 受理不是完成，以任务终态和正式快照判断；完成不等于策略已发布或客户端已采用。
- 过期 revision、取消/旧任务、同 ID 异内容应拒绝，不覆盖新状态。错误不返回 Key、供应商原文、堆栈或原始用户数据。
- 新管理 HTTP 使用 `application/problem+json`、`cursor/limit` 与 ISO-8601 时间，OpenAPI 由 `bun run openapi:generate` 生成；不能直接沿用旧学生试点字段。所有权见[架构](architecture.md)，分工见[协作](collaboration.md)。
