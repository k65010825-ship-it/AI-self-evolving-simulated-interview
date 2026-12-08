import { useState } from 'react';
import type { DesktopBridge, RpgMeta } from '../../shared/bridge.ts';
import type { AchievementState, TitleDef } from '../lib/rpg-engine.ts';
import { sfx } from '../lib/sfx.ts';

export function TrophyPanel({
  active,
  bridge,
  rpgMeta,
  achievements,
  titles,
  streakDays,
  onMetaUpdated,
  onToast,
}: {
  active: boolean;
  bridge: DesktopBridge;
  rpgMeta: RpgMeta;
  achievements: AchievementState[];
  titles: (TitleDef & { unlocked: boolean })[];
  streakDays: number;
  onMetaUpdated: (meta: RpgMeta) => void;
  onToast: (msg: string) => void;
}) {
  const unlockedCount = achievements.filter((a) => a.unlocked).length;
  const [target, setTarget] = useState<{ kind: 'achievement' | 'title'; id: string }>({
    kind: 'achievement',
    id: achievements[0]?.id ?? 'ach-first-dive',
  });

  const inspected = (() => {
    if (target.kind === 'title') {
      const t = titles.find((item) => item.id === target.id) ?? titles[0];
      if (t) {
        return {
          title: t.name,
          desc: t.desc,
          condition: t.unlocked ? '★ 已解锁称号' : `条件：${t.unlockBy}`,
          rewardHint: undefined as string | undefined,
        };
      }
    }
    const a = achievements.find((item) => item.id === target.id) ?? achievements[0];
    return {
      title: a?.title ?? '成就徽章',
      desc: a?.desc ?? '',
      condition: a?.unlocked ? '★ 已达成' : a?.progressText ?? '',
      rewardHint: a?.rewardHint,
    };
  })();

  const handleEquipTitle = async (title: TitleDef & { unlocked: boolean }) => {
    setTarget({ kind: 'title', id: title.id });
    if (!title.unlocked) {
      onToast(`尚未解锁「${title.name}」：${title.unlockBy}`);
      return;
    }
    const res = await bridge.updateRpgPrefs({ equippedTitleId: title.id });
    if (!res.ok) {
      onToast(`${res.code}: ${res.message}`);
      return;
    }
    sfx.trophy();
    onMetaUpdated(res.data);
    onToast(`已佩戴称号「${title.name}」（主菜单即刻生效）`);
  };

  return (
    <section className={`panel${active ? ' active' : ''}`} id="trophy">
      <div className="page-head">
        <div className="page-head-left">
          <span className="page-num">09</span>
          <h1>成就殿堂</h1>
        </div>
        <div className="page-head-right">
          <span className="sub-meta" style={{ fontSize: 13 }}>
            成就 <strong style={{ color: '#ffe8a3' }}>{unlockedCount}/{achievements.length}</strong> · 称号{' '}
            <strong style={{ color: '#fff' }}>{titles.filter((t) => t.unlocked).length}</strong> · 连胜{' '}
            <strong style={{ color: '#8ef4ff' }}>{streakDays} 天</strong>
          </span>
        </div>
      </div>

      <div className="detail">
        <div className="scroll-box">
          <div className="sec-title">
            <span>身份称号装配</span>
            <span className="sub-meta">点击已解锁称号佩戴至主界面</span>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 22 }}>
            {titles.map((t) => {
              const equipped = rpgMeta.equippedTitleId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  className={`util-btn${equipped ? ' active' : ''}`}
                  style={{ opacity: t.unlocked ? 1 : 0.52, padding: '7px 14px', fontSize: 13 }}
                  onMouseEnter={() => setTarget({ kind: 'title', id: t.id })}
                  onClick={() => void handleEquipTitle(t)}
                >
                  {equipped ? `★ ${t.name}` : t.name}
                </button>
              );
            })}
          </div>

          <div className="sec-title">
            <span>12 项深潜成就墙</span>
            <span className="sub-meta">悬停或点选徽章查看详情</span>
          </div>
          <div className="medal-shelf">
            {achievements.map((a) => (
              <button
                key={a.id}
                type="button"
                className={`medal-cell${a.unlocked ? '' : ' locked'}${target.kind === 'achievement' && target.id === a.id ? ' active' : ''}`}
                onMouseEnter={() => setTarget({ kind: 'achievement', id: a.id })}
                onClick={() => setTarget({ kind: 'achievement', id: a.id })}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                  <span style={{ font: '700 12px Consolas, monospace', color: '#84ebff' }}>{a.code}</span>
                  <span style={{ fontSize: 12, fontWeight: 700, color: a.unlocked ? '#ffe8a3' : '#9ed2ee' }}>
                    {a.unlocked ? '★ 已达成' : a.progressText}
                  </span>
                </div>
                <strong style={{ fontSize: 15, color: '#ffffff' }}>{a.title}</strong>
              </button>
            ))}
          </div>

          <div className="quote-rule">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 15, color: '#ffffff' }}>{inspected.title}</strong>
              <span className="sub-meta" style={{ color: '#ffe8a3' }}>
                {inspected.condition}
              </span>
            </div>
            <div style={{ marginTop: 4 }}>{inspected.desc}</div>
            {inspected.rewardHint && (
              <div className="sub-meta" style={{ marginTop: 4 }}>
                解锁奖励：{inspected.rewardHint}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
