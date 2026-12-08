'use strict';
if (process.env.NODE_ENV === 'production') throw new Error('拒绝在生产环境生成测试数据');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../core');
const { openStore } = require('../shared-store');
const { buildDemoActivities } = require('../demo-data');

// Each run creates a separate account, preserving existing accounts and activities.
const username = `ui_preview_${Date.now().toString(36)}`;
const password = 'MeetPointPreview2026!';
const marker = 'meetpoint-ui-preview-v1';
const entries = buildDemoActivities();
const voting = entries.find(entry => entry.activity.status === 'voting');
function copyVoting(title) {
  const entry = structuredClone(voting);
  entry.activity.id = M.uid();
  entry.activity.code = M.uid().slice(0, 6).toUpperCase();
  entry.activity.title = title;
  return entry;
}
const pending = copyVoting('重新推荐申请 · 等待发起者审批');
pending.activity = M.act(pending.activity, pending.activity.members[1].id, 'request', { reason: '测试：希望换一组候选地点' });
entries.push(pending);
const history = copyVoting('第二轮投票 · 可查看历史轮次');
history.activity = M.act(history.activity, history.activity.members[1].id, 'request', { reason: '测试：调整集合地点' });
history.activity = M.act(history.activity, history.activity.hostId, 'review-request', { requestId: history.activity.requests.at(-1).id, decision: 'approved' });
entries.push(history);
const member = copyVoting('普通成员视角 · 投票与隐私');
member.viewerId = member.activity.members[1].id;
entries.push(member);
for (const entry of entries) {
  entry.activity.demoSeed = marker;
  entry.activity.warnings = ['本地 UI 测试：候选地点、路线耗时和评分为模拟数据，上传的图片为项目示例插画。'];
}

const store = openStore();
try {
  store.replaceDemoAccount({ marker, username, password, entries });
  const { token } = store.login({ username, password });
  const memories = entries.find(entry => entry.activity.status === 'completed');
  for (const name of ['landing-city-paris.png', 'landing-city-sydney.png', 'members-meeting.png']) {
    store.uploadPhoto(memories.activity.id, token, { id: M.uid(), name: `示例插画-${name}`, mime: 'image/png',
      base64: fs.readFileSync(path.join(__dirname, '..', 'assets', name)).toString('base64') });
  }
  const activities = store.listAccountActivities(token).activities;
  if (activities.length !== 11) throw new Error('测试活动数量不完整');
  const manifest = { username, password, activities: activities.map(a => ({ id: a.id, title: a.title, status: a.status,
    paused: a.paused, round: a.round, photos: a.journal.photos.length, viewerRole: a.viewerId === a.hostId ? '发起者' : '成员' })) };
  const output = path.join(__dirname, '..', 'data', 'ui-preview-account.json');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify(manifest, null, 2));
} finally {
  store.close();
}
