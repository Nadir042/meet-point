# 私密日记接口

手账包含照片、公开留言、私密日记。旧 `journal.feelings` 继续作为公开历史在留言中展示，不自动迁移为私密内容。旧接口保持兼容。

## 读写

`GET /api/activities/{activityId}/private-diary`

`PUT /api/activities/{activityId}/private-diary`

两者要求 `Authorization: Bearer <活动成员或账号令牌>`。服务端按令牌确定成员，不接受成员 ID 选择目标。管理员身份不提供越权访问；管理员未加入目标活动时返回 403。

PUT JSON 请求：`{"text":"写给自己的记录"}`。正文去除首尾空白，最多 2000 字；空文字保存会删除该成员在该活动的正文。已取消活动允许本人读取原记录，写入返回 403。

成功返回：

```json
{"success":true,"data":{"text":"写给自己的记录","updatedAt":1796718569000}}
```

无记录/清空后：`{"success":true,"data":{"text":"","updatedAt":null}}`。响应使用 `Cache-Control: no-store`。失败沿用服务端错误响应，非法正文 400、无效凭证 401、无权访问/取消后修改 403、活动不存在 404（需有效成员关系）。

## 数据对应

- `private_diaries` 独立表以 `(activity_id, member_id)` 为主键；字段为正文 `text`、更新时间 `updated_at`。
- 活动 JSON、活动列表、投票历史、管理员巡查数据不包含私密正文。
- 活动删除时级联删除日记；其他成员不能通过指定成员 ID 读写该记录。
- 前端私密草稿仅在当前手账会话中保留，未保存时不会写入数据库或公共活动缓存。身份变更后关闭并清除会话。
- 日历仍读取共享活动的日期、状态及公开照片；不显示私密日记正文。

验证：`node --test tests/private-diary.test.js`；浏览器流程见 `docs/qa/verify-journal-detail.cjs` 与 `docs/qa/verify-calendar-database.cjs`。
