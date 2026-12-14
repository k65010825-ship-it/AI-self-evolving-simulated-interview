import { useEffect, useState } from 'react';
import type { RpgMeta } from '../../shared/bridge.ts';
import { COVER_CYAN_IMG } from '../lib/assets.ts';
import { sfx } from '../lib/sfx.ts';

export type ViewId =
  | 'home'
  | 'roles'
  | 'trial'
  | 'report'
  | 'history'
  | 'growth'
  | 'tasks'
  | 'lab'
  | 'codex'
  | 'arena'
  | 'trophy';

const PRIMARY_ITEMS = [
  { target: 'roles', code: '01', label: '开始面试 / NEW GAME' },
  { target: 'report', code: '02', label: '面试战报 / REPORT' },
  { target: 'history', code: '03', label: '历史档案 / ARCHIVE' },
  { target: 'growth', code: '04', label: '成长档案 / STATUS' },
  { target: 'tasks', code: '05', label: '修炼任务 / TRAINING' },
  { target: 'lab', code: '06', label: '进化实验室 / LAB' },
] as const;

const MENU_ITEMS = [
  ...PRIMARY_ITEMS,
  { target: 'codex', code: '07', label: '错题图鉴' },
  { target: 'arena', code: '08', label: '竞技场' },
  { target: 'trophy', code: '09', label: '成就殿堂' },
] as const;

export function HomePanel({
  active,
  menuEnabled,
  rpgMeta,
  equippedTitleName,
  level,
  streakDays,
  onNavigate,
}: {
  active: boolean;
  menuEnabled: boolean;
  rpgMeta: RpgMeta;
  equippedTitleName: string;
  level: number;
  streakDays: number;
  onNavigate: (target: ViewId) => void;
}) {
  const [selected, setSelected] = useState(0);

  useEffect(() => {
    if (!active || !menuEnabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const focused = document.activeElement;
      if (focused && focused !== document.body && !focused.closest('#mainMenu')) return;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        sfx.tick();
        setSelected((prev) => (prev + 1) % MENU_ITEMS.length);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        sfx.tick();
        setSelected((prev) => (prev - 1 + MENU_ITEMS.length) % MENU_ITEMS.length);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const item = MENU_ITEMS[selected];
        if (item) {
          sfx.confirm();
          onNavigate(item.target);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, menuEnabled, selected, onNavigate]);

  return (
    <section className={`panel${active ? ' active' : ''}`} id="home">
      <div className="screen-kicker">CHAPTER 01 / BEGIN YOUR JOURNEY</div>
      <div className="screen-title">
        <em>FACE YOUR</em>
        <em className="alt">FUTURE.</em>
      </div>
      <div className="hero">
        <img src={COVER_CYAN_IMG} alt="ABYSS 深蓝赛博面试向导" />
      </div>
      <div className="main-desc">
        <strong>每一次挑战，都是一次进化。</strong>
        <p>模拟真实技术面试，让每份回答都成为值得回顾的成长记录。</p>
      </div>
      <div className="rpg-home-hud">
        <span className="rpg-pill">
          {equippedTitleName} · Lv.{String(level).padStart(2, '0')}
        </span>
        <span className="rpg-pill gold">COINS {rpgMeta.coinsBalance}</span>
        {streakDays > 0 && <span className="rpg-pill">连胜 {streakDays} 天</span>}
      </div>
      <div className="menu" id="mainMenu">
        {MENU_ITEMS.map((item, idx) => (
          <button
            key={item.target}
            type="button"
            className={`${idx < PRIMARY_ITEMS.length ? 'menu-item' : 'menu-extra'}${selected === idx ? ' selected' : ''}`}
            onMouseEnter={() => {
              if (selected !== idx) sfx.tick();
              setSelected(idx);
            }}
            onFocus={() => setSelected(idx)}
            onClick={() => {
              sfx.confirm();
              onNavigate(item.target);
            }}
          >
            <small>{item.code}</small>
            <span>{item.label}</span>
          </button>
        ))}
      </div>
      <div className="menu-note">SELECT YOUR DESTINY　/　把准备变成一次真正的挑战</div>
    </section>
  );
}
