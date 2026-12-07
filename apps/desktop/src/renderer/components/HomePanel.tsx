import { useEffect, useState } from 'react';
import type { DesktopRuntimeStatus } from '../../shared/bridge.ts';

export type ViewId = 'home' | 'roles' | 'trial' | 'report' | 'history' | 'growth' | 'tasks' | 'lab';

const MENU_ITEMS: { target: ViewId; code: string; label: string }[] = [
  { target: 'roles', code: '01', label: '开始面试 / NEW GAME' },
  { target: 'report', code: '02', label: '面试战报 / REPORT' },
  { target: 'history', code: '03', label: '历史档案 / ARCHIVE' },
  { target: 'growth', code: '04', label: '成长档案 / STATUS' },
  { target: 'tasks', code: '05', label: '修炼任务 / TRAINING' },
  { target: 'lab', code: '06', label: '进化实验室 / LAB' },
];

export function HomePanel({
  active,
  runtimeStatus,
  onNavigate,
}: {
  active: boolean;
  runtimeStatus: DesktopRuntimeStatus | null;
  onNavigate: (target: ViewId) => void;
}) {
  const [selected, setSelected] = useState(0);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setSelected((prev) => (prev + 1) % MENU_ITEMS.length);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setSelected((prev) => (prev - 1 + MENU_ITEMS.length) % MENU_ITEMS.length);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const item = MENU_ITEMS[selected];
        if (item) onNavigate(item.target);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, selected, onNavigate]);

  return (
    <section className={`panel${active ? ' active' : ''}`} id="home">
      <div className="screen-kicker">CHAPTER 01 / BEGIN YOUR JOURNEY</div>
      <div className="screen-title">
        <em>FACE YOUR</em>
        <em className="alt">FUTURE.</em>
      </div>
      <div className="hero">
        <img src="./assets/cover-cyan.webp" alt="ABYSS 深蓝赛博面试向导" />
      </div>
      <div className="main-desc">
        <strong>每一次挑战，都是一次进化。</strong>
        <p>
          本地 Agent v{runtimeStatus?.profileSchemaVersion ?? 4} SQLite 权威存储，支持八轮双岗追问、每题两次提示与受控离线实验。
        </p>
      </div>
      <div className="menu" id="mainMenu">
        {MENU_ITEMS.map((item, idx) => (
          <button
            key={item.target}
            type="button"
            className={`menu-item${selected === idx ? ' selected' : ''}`}
            onMouseEnter={() => setSelected(idx)}
            onFocus={() => setSelected(idx)}
            onClick={() => onNavigate(item.target)}
          >
            <small>{item.code}</small>
            <span>{item.label}</span>
          </button>
        ))}
      </div>
      <div className="menu-note">SELECT YOUR DESTINY / ↑↓ 选择项目 · ENTER 进入 · ESC 返回主菜单</div>
    </section>
  );
}
