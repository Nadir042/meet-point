# Sprint 3 乙同学配套材料

## 统计口径
- 版本：83562a4135449c814a36f0467e2644c236b3220f，2026-12-07 核对。
- Sprint 2 PPT 记载 11 月 17—19 日收尾，暂按 11 月 20 日作为 Sprint 3 统计起点。若团队正式里程碑起点不同，应调整统计。
- 只统计已进入 main 的本轮记录。提交、PR、用户故事、验收用例各自独立计数，不累加成“贡献总分”。
- 源码提交只能证明代码进入版本，不能替代部署验收。未发现记录不等于没有贡献。

## 技术债务与状态
| 项目 | 原问题与处理 | 证据 | 验证边界 |
|---|---|---|---|
| 图片内容校验 | 拒绝残缺图片，补充内容验证 | PR #31，9b16ac8 | 已合并，需部署环境回归 |
| 预算兼容 | 旧 budget 映射至 0—上限，新区间检验交集 | PR #29、#30，tests/budget-range.test.js | 兼容和边界有用例 |
| 异常操作保护 | 预算审批失败保留原轮次、选票、申请 | docs/sprint3-map-optimization.md，budget-range 测试 | 当前版本有覆盖 |
| 权限控制 | 管理员查询、停用、巡查与反馈隔离 | PR #24—28、#34，tests/admin-accounts.test.js | 当前版本有覆盖 |
| 投票隐私 | 保持私密需求、路线等信息的访问边界 | tests/recommendation-filter.test.js 与地图优化文档 | 不将以前阶段完成的隐私实现重复算本轮新增 |
| Top3 | 取消跨组补位，各组保持原始 Top3 | 83562a4，tests/static-map.test.js | 已合并，不再列为待开发，线上回归待验 |
| 游客流程 | 权限与过期生命周期、登录退出后的待归入状态 | PR #32、#35 | 已合并，仍需双会话人工验收 |

## 遗留与后续规划
1. 部署验收：游客归入、反馈状态、Top3，记录环境、提交和日期。
2. 地图性能：已有缓存模拟实验不能证明真实线上时延，补测冷启动和消费覆盖率。
3. 独立管理员工作台、评分优化、新 UI：作为待确认需求，不断言它们属于未完成的 Sprint 3 承诺。
4. 管理改进：预算相关两个 PR 修改重叠，提前约定字段、验收案例和负责人；依赖 PR 依次合并；合并后统一回归。

## 本次自动化检查
- 在最新 main 的独立快照中执行，未访问生产数据。
- npm run check：通过。
- node --test tests/*.test.js：113 项，106 通过，7 失败。本机网络连接被运行环境以 EACCES 拒绝，不能据此判定系统缺陷，也不能宣称全部通过。
- 测试输出保存在本次工作目录，不随仓库提交；此处记录结果与环境限制。
- 未执行线上或人工验收，不提供虚构的验收通过率。

## 可核验的仓库记录
仓库：https://github.com/Nadir042/meet-point
提交链接格式：https://github.com/Nadir042/meet-point/commit/提交哈希
PR 链接格式：https://github.com/Nadir042/meet-point/pull/编号

```text
83562a4 | 2026-12-02 | biesahuang | fix: keep each recommendation group limited to its original top three
cf253e8 | 2026-12-02 | tongtong1922 | Merge pull request #35 from Nadir042/feat/sprint3-guest-account-flow
05d8bc9 | 2026-11-27 | tongtong1922 | Merge pull request #34 from Nadir042/feat/sprint3-admin-feedback-status
df8e1f0 | 2026-11-27 | tongtong1922 | Merge pull request #32 from Nadir042/feat/sprint3-guest-lifecycle
fca1d10 | 2026-11-27 | TongYuxuan | feat(admin): mark user feedback as processed
6f8c280 | 2026-11-27 | TongYuxuan | feat: preserve pending guest claims across login and logout
ece9045 | 2026-11-27 | TongYuxuan | feat: enforce guest activity permissions and recovery deadlines
b6c0c2d | 2026-11-26 | vernon-8ight | Merge pull request #24 from Nadir042/feat/sprint3-admin-auth-query
769c564 | 2026-11-26 | vernon-8ight | Fix admin journal test PNG fixture and integrate current main
55bca96 | 2026-11-26 | vernon-8ight | Merge pull request #25 from Nadir042/feat/sprint3-admin-journal-review
bd5b07a | 2026-11-26 | vernon-8ight | Merge pull request #26 from Nadir042/feat/sprint3-admin-account-status
558465a | 2026-11-26 | vernon-8ight | Merge pull request #27 from Nadir042/feat/sprint3-feedback-submit
24aecb9 | 2026-11-26 | vernon-8ight | Merge pull request #28 from Nadir042/feat/sprint3-admin-feedback-view
c450ad5 | 2026-11-26 | vernon-8ight | Merge pull request #31 from Nadir042/zqz/frontend
9b16ac8 | 2026-11-26 | Qiaozhuo Zhou | fix: reject incomplete photo uploads
71cd833 | 2026-11-26 | Qiaozhuo Zhou | docs: define photo content validation
b45e30d | 2026-11-26 | tongtong1922 | Merge pull request #30 from Nadir042/feat/requirements-preferences-budget
469cac8 | 2026-11-25 | Aochiii | Merge main into PR #30 and integrate custom venue preferences
0265e33 | 2026-11-25 | vernon-8ight | Merge pull request #29 from Nadir042/feat/cyy-sprint3-map-optimization
4c35918 | 2026-11-25 | biesahuang | feat: add budget ranges and prioritize matching venue prices
ed88845 | 2026-11-25 | Aochiii | feat: support custom preferences and per-person budget ranges
bea5309 | 2026-11-25 | biesahuang | feat: optimize map recommendations with caching and budget preference filters
474b044 | 2026-11-22 | TongYuxuan | Merge CI configuration for stacked pull requests
9dd0196 | 2026-11-22 | TongYuxuan | Merge CI configuration for stacked pull requests
56ce2e2 | 2026-11-22 | TongYuxuan | Merge CI configuration for stacked pull requests
ccba1c3 | 2026-11-22 | TongYuxuan | Merge CI configuration for stacked pull requests
81cafcc | 2026-11-22 | TongYuxuan | ci: run checks for stacked pull requests
e470232 | 2026-11-22 | TongYuxuan | Merge feedback submission prerequisite for admin review
01fd8f6 | 2026-11-22 | TongYuxuan | feat(feedback): save and list account feedback
50b26f1 | 2026-11-22 | TongYuxuan | Merge CI date test fix from account status branch
09ff3fc | 2026-11-22 | TongYuxuan | Merge CI date test fix from journal review branch
0aabaf9 | 2026-11-22 | TongYuxuan | Merge CI date test fix from admin query branch
9262e46 | 2026-11-21 | TongYuxuan | test: keep demo activities within account access window
713feb2 | 2026-11-21 | TongYuxuan | feat(admin): view submitted user feedback
c2f2a8f | 2026-11-21 | TongYuxuan | feat(admin): disable and restore ordinary accounts
f68cd29 | 2026-11-21 | TongYuxuan | feat(admin): review account activities and journal
cff3e3e | 2026-11-21 | TongYuxuan | feat(admin): authorize accounts and query users
```

## 全体成员贡献统计

| 成员 | 模块 | 完成内容 | 记录 | 量化成果 |
|---|---|---|---|---|
| 张尔彤 | 分支集成 | 合并预算、游客流程与反馈状态功能 | #30、32、34、35 | 4 次 PR 合并 |
| 丁天姿 | Apifox 与验收 | 接口测试与修改、评审协作、全流程回归 | PR #24—28 / Issue #70 等 | 5 个 PR 评审 / 6 类功能测试 |
| 钮雨朵 | 集成与测试 | 合并管理员等功能，修正图片测试样本 | #24—29、31 | 7 个 PR 集成 |
| 周巧卓 | 图片校验 | 拒绝残缺图片，补充规则说明与测试 | PR #31 | 1 项修复、1 份设计 |
| 佟宇璇 | 管理与身份流程 | 账号巡查、反馈闭环、游客生命周期 | #24—28 / #32、34、35 | 8 个功能 PR |
| 蔡钰瑶 | 地图推荐 | 增加缓存与预算过滤，修复 Top3 | #29、83562a4 | 1 个 PR + 1 项修复 |
| 李诗怡 | 偏好与预算 | 自定义偏好、人均预算区间及集成 | PR #30 | 1 个功能 PR |

账号对应关系由用户确认。丁天姿本轮贡献来自本人补充，其余结合 main 提交与合并记录。

### 丁天姿的具体贡献及证据口径
- Apifox 测试与修改，PR #24—28 的审查、合并协作。
- 功能测试覆盖地图、需求、预算、推荐、投票与导航，共 6 类功能，不等于 6 个测试用例。
- 重点关联 Issue #70、#89、#71、#88、#50，回归 #45；本人报告刚关闭 #37。
- Git 历史中 #24—28 的合并执行账号为 vernon-8ight（钮雨朵）。因此将丁天姿的评审与协作、钮雨朵的集成执行分别展示，不把一份功能重复计算。
- 当前无法读取这些 Issue 的在线正文或 Apifox 执行记录，未自行编造 Issue 标题、通过数量、评审意见或关闭理由。

## 本次补齐的材料
核对发现仓库中的 docs/meetpoint-sprint2.openapi.yaml 没有描述管理员、反馈接口。已提供 MeetPoint_Sprint3_Apifox补充.openapi.json，包含 6 条路径、8 个操作，可作为补充导入 Apifox。
依据最新 server.js、shared-store.js 整理账号令牌、原始对象响应、中文反馈状态、管理员权限和请求参数。补充契约只完成代码对照与结构检查，未连接 Apifox 执行，不计为已通过验收。

### 两页建议讲稿（各约 25 秒）
P4：本轮七位成员分别承担功能开发、接口验收与集成工作。管理员、反馈和游客流程由佟宇璇实现，推荐和预算由蔡钰瑶、李诗怡完善，周巧卓修复图片校验。丁天姿负责接口测试与评审，张尔彤和钮雨朵推进功能集成。表中开发、评审和合并分别归属。
P7：本轮补齐图片内容校验、预算兼容及异常状态保护，Top3 修复也已合入。下一步先验证部署环境，再测真实地图性能与消费数据覆盖。协作上提前统一接口和任务边界，按依赖合并，并在同一最终版本完成回归。
