import { useState, type ReactNode } from 'react';
import type { AdventureView, CombatView, PlayerActionRequest } from '@dap/server/api';
import { Flash, Meter } from './Drawers.tsx';
import { Log } from './Log.tsx';
import { LIBRARY_HREF } from './routes.ts';

type Choice = Extract<PlayerActionRequest, { kind: 'combat' }>['choice'];
type Enemy = CombatView['enemies'][number];

interface Props {
  adventure: AdventureView;
  combat: CombatView;
  busy: boolean;
  // The Round being described while the Narrator writes it.
  live: ReactNode;
  error: string | null;
  onChoose: (choice: Choice, text: string) => void;
  onLeave: () => void;
}

// Combat replaces the reading page with a two-page spread: the field on the left, the account of it on the right.
export function CombatSpread({ adventure, combat, busy, live, error, onChoose, onLeave }: Props) {
  const [targeting, setTargeting] = useState(false);
  const { sheet, character } = adventure;
  const standing = combat.enemies.filter((e) => e.state === 'active');
  const start = adventure.log.findLastIndex((e) => e.kind === 'combatStarted');

  const strike = (enemy: Enemy) => {
    setTargeting(false);
    onChoose({ type: 'attack', targetId: enemy.id }, `Attack ${enemy.name}`);
  };

  return (
    <div className="spread">
      <section className="leaf is-left">
        <div className="leaf-head">
          <span className="sc">Combat</span>
          <span className="round-no">Round {combat.round + (combat.outcome ? 0 : 1)}</span>
        </div>
        <h2 className="leaf-title">The Enemies</h2>
        {targeting && <p className="targeting">☞ Choose a target, or pick Attack again to cancel.</p>}
        <ul className="enemies">
          {combat.enemies.map((enemy) => (
            <EnemyCard key={enemy.id} enemy={enemy} targetable={targeting && enemy.state === 'active'} onTarget={() => strike(enemy)} />
          ))}
        </ul>

        <h3 className="leaf-sub">{character.name}</h3>
        <div className="self">
          <div>
            <span className="stat-k">Health</span> <Meter value={sheet.health} max={sheet.maxHealth} kind="hp" /> <Flash value={sheet.health} /> /{' '}
            {sheet.maxHealth}
          </div>
          <div>
            <span className="stat-k">{character.resource}</span> <Meter value={sheet.resourcePoints} max={sheet.maxResourcePoints} kind="rp" />{' '}
            <Flash value={sheet.resourcePoints} /> / {sheet.maxResourcePoints}
          </div>
          <div className="small">
            Strikes for {sheet.attackDamage} · physical defence {sheet.physicalDefense}
          </div>
        </div>

        {combat.turnOrder.length > 0 && (
          <>
            <h3 className="leaf-sub">Turn order</h3>
            <ol className="turns">
              {combat.turnOrder.map((turn, i) => (
                <li key={turn.id} className={turn.isCharacter ? 'is-you' : undefined}>
                  <span className="turn-no">{i + 1}</span>
                  <span>{turn.isCharacter ? `${turn.name} (you)` : turn.name}</span>
                  <span className="turn-init">initiative {turn.initiative}</span>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>

      <div className="gutter" aria-hidden />

      <section className="leaf is-right">
        <div className="leaf-head">
          <span className="sc">An account of the Combat</span>
        </div>
        <div className="prose is-combat">
          <Log log={start >= 0 ? adventure.log.slice(start) : []} />
          {live}
        </div>

        {combat.outcome ? (
          <Outcome combat={combat} onLeave={onLeave} />
        ) : (
          <div className={`picker ${busy ? 'is-busy' : ''}`}>
            <div className="choices-head">Your turn: choose an action</div>
            <div className="acts">
              <button className={`act ${targeting ? 'is-pending' : ''}`} disabled={busy} onClick={() => setTargeting((t) => !t)}>
                <span className="act-label">
                  Attack <span className="act-tgt">☞</span>
                </span>
                <span className="act-desc">Strike one Enemy with your {sheet.equipped.weapon ?? 'bare hands'}.</span>
              </button>
              <button className="act" disabled={busy} onClick={() => onChoose({ type: 'defend' }, 'Defend')}>
                <span className="act-label">Defend</span>
                <span className="act-desc">Brace yourself: take half damage this Round.</span>
              </button>
            </div>
            {targeting && (
              <div className="target-row">
                Target:
                {standing.map((enemy) => (
                  <button key={enemy.id} className="btn is-small" disabled={busy} onClick={() => strike(enemy)}>
                    {enemy.name} ({enemy.health})
                  </button>
                ))}
                <button className="link-button" onClick={() => setTargeting(false)}>
                  cancel
                </button>
              </div>
            )}
            {error && <p className="slip">{error}</p>}
          </div>
        )}
      </section>
    </div>
  );
}

function EnemyCard({ enemy, targetable, onTarget }: { enemy: Enemy; targetable: boolean; onTarget: () => void }) {
  const down = enemy.state !== 'active';
  return (
    <li
      className={`enemy ${down ? 'is-down' : ''} ${targetable ? 'is-targetable' : ''}`}
      onClick={targetable ? onTarget : undefined}
      role={targetable ? 'button' : undefined}
      tabIndex={targetable ? 0 : undefined}
      onKeyDown={(k) => targetable && (k.key === 'Enter' || k.key === ' ') && onTarget()}
    >
      <div className="enemy-top">
        <span className="sc enemy-name">{enemy.name}</span>
        <span className="small">
          level {enemy.level} {enemy.type} · {enemy.behaviour} · hits for {enemy.attackDamage}
        </span>
      </div>
      {down ? (
        <div className="enemy-down">{enemy.state === 'fled' ? 'Fled the field' : 'Defeated'}</div>
      ) : (
        <div className="enemy-hp">
          <Meter value={enemy.health} max={enemy.maxHealth} kind="hp" />
          <span>
            <Flash value={enemy.health} /> / {enemy.maxHealth}
          </span>
        </div>
      )}
      {targetable && <div className="enemy-pick">☞ Strike this one</div>}
    </li>
  );
}

function Outcome({ combat, onLeave }: { combat: CombatView; onLeave: () => void }) {
  if (combat.outcome === 'defeat') {
    return (
      <div className="outcome is-defeat">
        <div className="outcome-title">Defeat</div>
        <p>Your health fell to nothing. This Adventure ends here.</p>
        <a className="btn" href={LIBRARY_HREF}>
          Return to the Library
        </a>
      </div>
    );
  }
  return (
    <div className="outcome is-victory">
      <div className="outcome-title">Victory</div>
      {combat.rewards.length ? (
        <>
          <p>Your spoils are entered in your sheets:</p>
          <ul>
            {combat.rewards.map((reward) => (
              <li key={reward}>{reward}</li>
            ))}
          </ul>
        </>
      ) : (
        <p>The field is yours, though no one stayed to be beaten.</p>
      )}
      <button className="btn is-primary" onClick={onLeave}>
        Turn back to the Adventure →
      </button>
    </div>
  );
}
