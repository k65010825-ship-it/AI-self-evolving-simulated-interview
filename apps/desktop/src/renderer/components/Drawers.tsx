import { useCallback, useEffect, useState } from 'react';
import type {
  AccountState,
  ContentPackCheckOutput,
  CredentialCapability,
  CredentialMeta,
  DesktopBridge,
  LocalProcessDiagnostics,
} from '../../shared/bridge.ts';
import type { RoleId } from '../../../../../packages/contracts/src/tools.ts';

export type DrawerKind = 'account' | 'vault' | 'diagnostics' | null;

export function Drawers({
  kind,
  bridge,
  onClose,
  onToast,
  onRuntimeChanged,
}: {
  kind: DrawerKind;
  bridge: DesktopBridge;
  onClose: () => void;
  onToast: (msg: string) => void;
  onRuntimeChanged: () => void;
}) {
  const [account, setAccount] = useState<AccountState | null>(null);
  const [apiUrl, setApiUrl] = useState('http://127.0.0.1:3100');
  const [email, setEmail] = useState('student@local.test');
  const [password, setPassword] = useState('');
  const [releaseMsg, setReleaseMsg] = useState('');
  const [packResult, setPackResult] = useState<ContentPackCheckOutput | null>(null);
  const [fbCategory, setFbCategory] = useState<'question_quality' | 'report_accuracy' | 'audio_quality' | 'agent_behavior' | 'other'>('question_quality');
  const [fbRating, setFbRating] = useState(5);
  const [fbMsg, setFbMsg] = useState('');

  const [vaultAvailable, setVaultAvailable] = useState(false);
  const [creds, setCreds] = useState<CredentialMeta[]>([]);
  const [credRef, setCredRef] = useState('llm-main');
  const [credLabel, setCredLabel] = useState('主模型 Key');
  const [credCap, setCredCap] = useState<CredentialCapability>('llm');
  const [credSecret, setCredSecret] = useState('');

  const [diag, setDiag] = useState<LocalProcessDiagnostics | null>(null);
  const [busy, setBusy] = useState(false);

  const loadDrawer = useCallback(async () => {
    if (kind === 'account') {
      const res = await bridge.getAccountState();
      if (res.ok) {
        setAccount(res.data);
        setApiUrl(res.data.apiUrl);
      }
    } else if (kind === 'vault') {
      const [avail, list] = await Promise.all([bridge.isVaultAvailable(), bridge.listCredentials()]);
      if (avail.ok) setVaultAvailable(avail.data.available);
      if (list.ok) setCreds(list.data);
    } else if (kind === 'diagnostics') {
      const res = await bridge.getDiagnostics();
      if (res.ok) setDiag(res.data);
    }
  }, [kind, bridge]);

  useEffect(() => {
    if (!kind) return;
    void loadDrawer();
  }, [kind, loadDrawer]);

  if (!kind) return null;

  const handleSaveApiUrl = async () => {
    const res = await bridge.setApiUrl(apiUrl);
    if (!res.ok) onToast(`${res.code}: ${res.message}`);
    else {
      onToast(`管理服务地址已更新为 ${res.data.apiUrl}`);
      await loadDrawer();
    }
  };

  const handleCheckHealth = async () => {
    const res = await bridge.getApiHealth(apiUrl);
    if (!res.ok) onToast(`${res.code}: ${res.message}`);
    else onToast(`连接正常：${res.data.service} (${res.data.stage})`);
  };

  const handleLogin = async () => {
    if (!password || password.length < 12) {
      onToast('密码长度须至少 12 位（遵循共享 LoginSchema）。');
      return;
    }
    setBusy(true);
    try {
      const res = await bridge.login({ email, password });
      setPassword('');
      if (!res.ok) {
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      setAccount(res.data);
      onRuntimeChanged();
      onToast(`已登录 ${res.data.user?.displayName ?? email}，本地档案已自动隔离切换。`);
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    try {
      const res = await bridge.logout();
      if (res.ok) {
        setAccount(res.data);
        onRuntimeChanged();
        onToast('已退出登录并切回 guest 本地档案。');
      } else {
        onToast(`${res.code}: ${res.message}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCheckRelease = async (roleId: RoleId) => {
    const res = await bridge.getLatestContentRelease(roleId);
    if (!res.ok) setReleaseMsg(`${roleId}: ${res.code} (${res.message})`);
    else setReleaseMsg(`${roleId} 最新已发布版本：${res.data.version} (${res.data.contentHash.slice(0, 18)}...)`);
  };

  const handleVerifyLocalPack = async (roleId: RoleId) => {
    const res = await bridge.pickAndVerifyContentPack(roleId);
    if (!res.ok) onToast(`${res.code}: ${res.message}`);
    else setPackResult(res.data);
  };

  const handleSubmitFeedback = async () => {
    const res = await bridge.submitFeedback({
      category: fbCategory,
      rating: fbRating,
      ...(fbMsg.trim() ? { message: fbMsg.trim() } : {}),
    });
    if (!res.ok) onToast(`${res.code}: ${res.message}`);
    else {
      setFbMsg('');
      onToast(`反馈已提交（ID: ${res.data.id}），不上传面试答案。`);
    }
  };

  const handleSaveCred = async () => {
    if (!credSecret.trim()) {
      onToast('请输入需要加密保存的密钥。');
      return;
    }
    setBusy(true);
    try {
      const res = await bridge.saveCredential({
        ref: credRef,
        label: credLabel,
        capability: credCap,
        secret: credSecret,
      });
      setCredSecret('');
      if (!res.ok) {
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      onToast(`已通过系统 safeStorage 加密保存 ${res.data.ref}（绝不回显明文）。`);
      await loadDrawer();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCred = async (ref: string) => {
    const res = await bridge.deleteCredential(ref);
    if (res.ok) {
      onToast(`已删除凭证 ${ref}`);
      await loadDrawer();
    }
  };

  const handleRestartAgent = async () => {
    setBusy(true);
    try {
      const res = await bridge.restartAgent();
      if (!res.ok) onToast(`${res.code}: ${res.message}`);
      else {
        onRuntimeChanged();
        onToast('本地 Agent 子进程已安全排空并重启。');
        await loadDrawer();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="drawer-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 12, borderBottom: '1px solid rgba(105, 255, 240, 0.22)' }}>
          <strong style={{ fontSize: 16, color: '#ffffff' }}>
            {kind === 'account' ? '账号与内容包' : kind === 'vault' ? '系统模型凭证 (DPAPI)' : '进程运行诊断'}
          </strong>
          <button type="button" className="util-btn" onClick={onClose}>
            ✕ 关闭
          </button>
        </div>

        {kind === 'account' && (
          <>
            <div className="drawer-section">
              <div className="field">
                <label htmlFor="apiUrlInput">中央管理服务地址（远程强制 HTTPS，本机允许 HTTP）</label>
                <input id="apiUrlInput" className="underline-input" value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} />
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
                <button type="button" className="btn secondary sm" onClick={() => void handleSaveApiUrl()}>
                  保存地址
                </button>
                <button type="button" className="btn secondary sm" onClick={() => void handleCheckHealth()}>
                  检查 /health
                </button>
              </div>
            </div>

            <div className="drawer-section">
              <div className="sec-title">
                <span>账号登录</span>
                <span className="sub-meta">Token 仅存主进程内存</span>
              </div>
              {account?.connected && account.user ? (
                <div>
                  <p className="tip">
                    当前账号：<strong>{account.user.displayName}</strong> ({account.user.email}) · 角色 {account.user.role}
                  </p>
                  <p className="sub-meta">登录不会上传本机答案或音频；各账号 SQLite 档案严格隔离。</p>
                  <button type="button" className="btn danger sm" disabled={busy} onClick={() => void handleLogout()}>
                    退出登录并切回 guest
                  </button>
                </div>
              ) : (
                <div style={{ display: 'grid', gap: 10 }}>
                  <div className="field">
                    <label htmlFor="accEmail">邮箱</label>
                    <input id="accEmail" className="underline-input" value={email} onChange={(e) => setEmail(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="accPwd">密码（本地演示学生密码：StudentDev123!）</label>
                    <input id="accPwd" className="underline-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
                  </div>
                  <button type="button" className="btn sm" disabled={busy} onClick={() => void handleLogin()}>
                    登录中央账号
                  </button>
                </div>
              )}
            </div>

            <div className="drawer-section">
              <div className="sec-title">
                <span>内容包与离线签名校验</span>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn secondary sm" onClick={() => void handleCheckRelease('java-backend')}>
                  查 Java 发布包
                </button>
                <button type="button" className="btn secondary sm" onClick={() => void handleCheckRelease('web-frontend')}>
                  查 Web 发布包
                </button>
                <button type="button" className="btn sm" onClick={() => void handleVerifyLocalPack('java-backend')}>
                  校验本地离线包
                </button>
              </div>
              {releaseMsg && <p className="tip">{releaseMsg}</p>}
              {packResult && !packResult.cancelled && (
                <p className="tip">
                  校验结果：{packResult.verified ? '通过' : `拒绝 (${packResult.verification?.failureCode})`} · 兜底保留：
                  {String(packResult.retainedFallback)}
                </p>
              )}
            </div>

            {account?.connected && (
              <div className="drawer-section">
                <div className="sec-title">
                  <span>最小化产品反馈</span>
                </div>
                <div style={{ display: 'grid', gap: 10 }}>
                  <div className="field">
                    <label htmlFor="fbCat">反馈类别</label>
                    <select id="fbCat" className="underline-select" value={fbCategory} onChange={(e) => setFbCategory(e.target.value as typeof fbCategory)}>
                      <option value="question_quality">题目质量</option>
                      <option value="report_accuracy">战报准确度</option>
                      <option value="audio_quality">语音体验</option>
                      <option value="agent_behavior">Agent 追问表现</option>
                      <option value="other">其他建议</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="fbRate">评分 (1–5)</label>
                    <input
                      id="fbRate"
                      className="underline-input"
                      type="number"
                      min={1}
                      max={5}
                      value={fbRating}
                      onChange={(e) => setFbRating(Math.max(1, Math.min(5, Number(e.target.value) || 5)))}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="fbText">意见说明</label>
                    <textarea id="fbText" className="underline-textarea" rows={2} value={fbMsg} onChange={(e) => setFbMsg(e.target.value)} />
                  </div>
                  <button type="button" className="btn sm" onClick={() => void handleSubmitFeedback()}>
                    提交产品反馈
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {kind === 'vault' && (
          <>
            <div className="drawer-section">
              <p className="tip" style={{ marginTop: 0 }}>
                系统加密状态：<strong>{vaultAvailable ? '已启用 (Windows DPAPI / safeStorage)' : '不可用'}</strong>
              </p>
              <p className="sub-meta">API Key 由主进程加密落盘并经私有 stdio 凭证帧按需提供，绝不写入 .env 或 SQLite。</p>
            </div>
            <div className="drawer-section" style={{ display: 'grid', gap: 10 }}>
              <div className="field">
                <label htmlFor="cRef">引用标识</label>
                <input id="cRef" className="underline-input" value={credRef} onChange={(e) => setCredRef(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="cLabel">显示备注</label>
                <input id="cLabel" className="underline-input" value={credLabel} onChange={(e) => setCredLabel(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="cCap">适用能力</label>
                <select id="cCap" className="underline-select" value={credCap} onChange={(e) => setCredCap(e.target.value as CredentialCapability)}>
                  <option value="llm">LLM 大模型</option>
                  <option value="asr">ASR 语音转写</option>
                  <option value="tts">TTS 语音播报</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="cSec">密钥明文（保存后立即清空，绝不回显）</label>
                <input id="cSec" className="underline-input" type="password" value={credSecret} onChange={(e) => setCredSecret(e.target.value)} />
              </div>
              <button type="button" className="btn sm" disabled={busy || !vaultAvailable} onClick={() => void handleSaveCred()}>
                加密保存至系统凭证库
              </button>
            </div>
            <div className="drawer-section" style={{ borderBottom: 0 }}>
              <div className="sec-title">
                <span>已保存凭证引用 ({creds.length})</span>
              </div>
              {creds.length === 0 ? (
                <p className="tip">尚未保存任何凭证。</p>
              ) : (
                creds.map((c) => (
                  <div key={c.ref} className="ruled-row" style={{ gridTemplateColumns: '1fr auto', padding: '8px 4px' }}>
                    <div>
                      <strong>{c.label}</strong> <span className="sub-meta">({c.ref}) · {c.capability.toUpperCase()}</span>
                    </div>
                    <button type="button" className="btn danger sm" onClick={() => void handleDeleteCred(c.ref)}>
                      删除
                    </button>
                  </div>
                ))
              )}
            </div>
          </>
        )}

        {kind === 'diagnostics' && (
          <>
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary sm" disabled={busy} onClick={() => void loadDrawer()}>
                刷新诊断快照
              </button>
              <button type="button" className="btn sm" disabled={busy} onClick={() => void handleRestartAgent()}>
                排空并重启 Agent
              </button>
            </div>
            <div>
              <p className="sub-meta">仅保留最近 64 条脱敏白名单事件（不含答案或凭证）。丢弃计数：{diag?.discarded ?? 0}</p>
              <div style={{ fontFamily: 'Consolas, monospace', fontSize: 12, maxHeight: 460, overflowY: 'auto' }}>
                {(diag?.events ?? []).length === 0 ? (
                  <div className="tip">暂无诊断事件。</div>
                ) : (
                  (diag?.events ?? []).map((ev) => (
                    <div key={`${ev.source}-${ev.seq}`} style={{ padding: '6px 0', borderBottom: '1px solid rgba(105, 255, 240, 0.14)' }}>
                      #{ev.seq} [{ev.source}/{ev.stage}] <strong>{ev.code}</strong>
                      {ev.method ? ` · ${ev.method}` : ''}
                      {ev.failureCode ? ` · fail=${ev.failureCode}` : ''}
                      {ev.exitCode !== undefined && ev.exitCode !== null ? ` · exit=${ev.exitCode}` : ''} (+{ev.elapsedMs}ms)
                    </div>
                  ))
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
