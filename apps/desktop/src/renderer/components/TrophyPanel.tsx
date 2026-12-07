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

  const handleEquipTitle = async (title: TitleDef & { unlocked: boolean }) => {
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
        <div className="over">HALL OF FAME / ACHIEVEMENTS & TITLES</div>
        <h1>成就殿堂</h1>
        <div className="sub">全部成就与称号均由本机 SQLite 真实独立战绩实时派生，绝不依赖刷次数或伪造数据</div>
      </div>

      <div className="detail">
        <div className="scroll-box">
          <div className="stat-row">
            <div className="stat">
              <strong>
                {unlockedCount} / {achievements.length}
              </strong>
              <p>已点亮深潜成就徽章</p>
            </div>
            <div className="stat">
              <strong>{titles.filter((t) => t.unlocked).length}</strong>
              <p>可用身份称号（点击下方任意已解锁称号佩戴）</p>
            </div>
            <div className="stat">
              <strong>{streakDays} 天</strong>
              <p>连续参战天数（按本地日历提交记录）</p>
            </div>
          </div>

          <div className="glass">
            <div className="micro">EQUIPPABLE TITLES / 身份称号装配</div>
            <div className="skill-tree-grid">
              {titles.map((t) => {
                const equipped = rpgMeta.equippedTitleId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`tree-node${equipped ? ' active' : ''}`}
                    style={{ opacity: t.unlocked ? 1 : 0.6 }}
                    onClick={() => void handleEquipTitle(t)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <strong>{t.name}</strong>
                      <span className={`rpg-pill${equipped ? ' gold' : ''}`}>
                        {equipped ? '已佩戴' : t.unlocked ? '可佩戴' : '未解锁'}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: '#bfe9fc' }}>{t.desc}</div>
                    <div style={{ fontSize: 11, color: '#7ce7ff', marginTop: 4 }}>条件：{t.unlockBy}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="glass">
            <div className="micro">ACHIEVEMENT MEDALS / 12 项成就进度</div>
            <div className="chapter-grid">
              {achievements.map((a) => (
                <div key={a.id} className={`chapter-card${a.unlocked ? '' : ' locked'}`}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="micro" style={{ marginBottom: 0 }}>
                        {a.code}
                      </span>
                      <span className={`rpg-pill${a.unlocked ? ' gold' : ''}`}>
                        {a.unlocked ? '★ 已达成' : a.progressText}
                      </span>
                    </div>
                    <strong style={{ display: 'block', marginTop: 6, color: '#fff' }}>{a.title}</strong>
                    <div style={{ fontSize: 12, color: '#c6eefc', marginTop: 4 }}>{a.desc}</div>
                  </div>
                  <div style={{ fontSize: 11, color: '#83ebff' }}>{a.rewardHint}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
