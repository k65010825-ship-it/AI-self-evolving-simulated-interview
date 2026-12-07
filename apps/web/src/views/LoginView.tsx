import { useState } from 'react';
import type { AccountView } from '../../../../packages/contracts/src/management.ts';
import { AdminApiClient, AdminApiError } from '../lib/api.ts';

export function LoginView({
  api,
  onLoggedIn,
}: {
  api: AdminApiClient;
  onLoggedIn: (user: AccountView) => void;
}) {
  const [email, setEmail] = useState('admin@local.test');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (password.length < 12) {
      setError('密码长度须至少 12 位。');
      return;
    }
    setBusy(true);
    try {
      const res = await api.login(email.trim(), password);
      setPassword('');
      onLoggedIn(res.user);
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '登录请求失败，请检查管理服务端是否启动。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f4f7fb] px-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-widest text-cyan-700">Management Console</span>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">not_published</span>
        </div>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">AI 模拟面试工作台 · 中央管理端</h1>
        <p className="mt-1 text-sm text-slate-500">
          独立于学生桌面端的管理后台。仅限 <code className="rounded bg-slate-100 px-1 text-slate-700">admin</code> 角色访问。
        </p>

        <form className="mt-6 space-y-4" onSubmit={(e) => void handleSubmit(e)}>
          <div>
            <label htmlFor="adminEmail" className="block text-xs font-semibold text-slate-700">
              管理员邮箱
            </label>
            <input
              id="adminEmail"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="adminPassword" className="block text-xs font-semibold text-slate-700">
              密码
            </label>
            <input
              id="adminPassword"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="本地开发默认密码：AdminDev123!"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {busy ? '正在验证身份...' : '登录管理控制台'}
          </button>
        </form>

        <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          <div>本地 PGlite 联调账号（`bun run dev:api:local`）：</div>
          <div className="mt-1 font-mono text-slate-800">admin@local.test / AdminDev123!</div>
          <div className="mt-0.5 text-slate-500">令牌仅保存在页面内存，不写入 localStorage；student 账号登录将被 403 拦截。</div>
        </div>
      </div>
    </div>
  );
}
