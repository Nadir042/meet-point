'use strict';
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');

async function verifyFeedback(base) {
  const url = new URL(base);
  const options = () => ({ redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000) });
  const response = await fetch(new URL('/app.js', url), options());
  if (!response.ok) throw new Error(`无法读取 app.js（HTTP ${response.status}）`);
  const normalize = text => text.replace(/\r\n/g, '\n');
  const expected = fs.readFileSync(require.resolve('../app.js'), 'utf8');
  const actual = await response.text();
  if (normalize(actual) !== normalize(expected) || !actual.includes('data-feedback-id=') || !actual.includes('保存回复')) {
    throw new Error('线上 app.js 与本发布包不一致或缺少回复表单，请核对静态文件和缓存。');
  }

  // No credentials, no reply, no real feedback ID. A running pre-upgrade server returns 404.
  const probe = await fetch(new URL(`/api/admin/feedback/${randomUUID()}/reply`, url), {
    ...options(), method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{}'
  });
  const result = await probe.json().catch(() => null);
  if (probe.status !== 401 || result?.error !== '请先登录账号') {
    throw new Error(`回复接口未返回预期的登录提示（HTTP ${probe.status}），请核对 Node 服务版本、重启状态和代理配置。`);
  }
}

if (require.main === module) {
  verifyFeedback(process.argv[2] || 'http://127.0.0.1:3000')
    .then(() => console.log('通过：前端与发布包一致，回复接口已启用并要求登录。请继续用测试账号验证回复回显。'))
    .catch(error => {
      console.error(error.message, error.cause?.message || '');
      process.exitCode = 1;
    });
}
module.exports = { verifyFeedback };
