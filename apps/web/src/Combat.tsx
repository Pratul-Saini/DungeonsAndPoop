import { useState, type ReactNode } from 'react';
import type { AdventureView, CombatView, PlayerActionRequest } from '@dap/server/api';
import { Flash, Meter } from './Drawers.tsx';
import { Log } from './Log.tsx';
import { LIBRARY_HREF } from './routes.ts';

type Choice = Extract<PlayerActionRequest, { kind: 'combat' }>['choice'];
type Enemy = CombatView['enemies'][number];
type StatusEffect = Enemy['statusEffects'][number];
// An action waiting on the Player to name its target.
interface Pending {
  label: string;
  choose: (enemy: Enemy) => [Choice, string];
}

interface Props {
  adventure: AdventureView;
  combat: CombatView;
  busy: boolean;
  // The Round being described while the Narrator writes it.
  live: ReactNode;
  error: string | null;
  onChoose: (choice: Choice, text: string) => void;
  // A custom action takes the turn through a Skill Check.
  onCustom: (text: string) => void;
  onLeave: () => void;
}

// Combat replaces the reading page with a two-page spread: the field on the left, the account of it on the right.
export function CombatSpread({ adventure, combat, busy, live, error, onChoose, onCustom, onLeave }: Props) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [custom, setCustom] = useState('');
  const targeting = !!pending;
  const { sheet, character } = adventure;
  const standing = combat.enemies.filter((e) => e.state === 'active');
  const start = adventure.log.findLastIndex((e) => e.kind === 'combatStarted');

  const strike = (enemy: Enemy) => {
    if (!pending) return;
    setPending(null);
    onChoose(...pending.choose(enemy));
  };
  const toggle = (next: Pending) => setPending((p) => (p?.label === next.label ? null : next));
  const attack: Pending = { label: 'Attack', choose: (e) => [{ type: 'attack', targetId: e.id }, `Attack ${e.name}`] };

  return (
    <div className="spread">
      <section className="leaf is-left">
        <div className="leaf-head">
          <span className="sc">Combat</span>
          <span className="round-no">Round {combat.round + (combat.outcome ? 0 : 1)}</span>
        </div>
        <h2 className="leaf-title">The Enemies</h2>
        {pending && <p className="targeting">☞ Choose a target for {pending.label}, or pick it again to cancel.</p>}
        <ul className="enemies">
          {combat.enemies.map((enemy) => (
            <EnemyCard
              key={enemy.id}
              enemy={enemy}
              targetable={targeting && enemy.state === 'active'}
              onTarget={() => strike(enemy)}
            />
          ))}
        </ul>

        <h3 className="leaf-sub">{character.name}</h3>
        <div className="self">
          <div>
            <span className="stat-k">Health</span> <Meter value={sheet.health} max={sheet.maxHealth} kind="hp" />{' '}
            <Flash value={sheet.health} /> / {sheet.maxHealth}
          </div>
          <div>
            <span className="stat-k">{character.resource}</span>{' '}
            <Meter value={sheet.resourcePoints} max={sheet.maxResourcePoints} kind="rp" />{' '}
            <Flash value={sheet.resourcePoints} /> / {sheet.maxResourcePoints}
          </div>
          <div className="small">
            Strikes for {sheet.attackDamage} · physical defence {sheet.physicalDefense}
          </div>
          <Effects effects={character.statusEffects} />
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
              <button
                className={`act ${pending?.label === attack.label ? 'is-pending' : ''}`}
                disabled={busy}
                onClick={() => toggle(attack)}
              >
                <span className="act-label">
                  Attack <span className="act-tgt">☞</span>
                </span>
                <span className="act-desc">Strike one Enemy with your {sheet.equipped.weapon ?? 'bare hands'}.</span>
              </button>
              <button className="act" disabled={busy} onClick={() => onChoose({ type: 'defend' }, 'Defend')}>
                <span className="act-label">Defend</span>
                <span className="act-desc">Brace yourself: take half damage this Round.</span>
              </button>
              {combat.abilities.map((ability) => {
                const cost = `${ability.cost} ${character.resource}`;
                const use = () => {
                  if (ability.target === 'enemy') {
                    toggle({
                      label: ability.name,
                      choose: (e) => [
                        { type: 'ability', ability: ability.name, targetId: e.id },
                        `${ability.name} ${e.name}`,
                      ],
                    });
                  } else onChoose({ type: 'ability', ability: ability.name }, ability.name);
                };
                return (
                  <button
                    key={ability.name}
                    className={`act ${pending?.label === ability.name ? 'is-pending' : ''}`}
                    disabled={busy || !ability.affordable}
                    title={ability.affordable ? undefined : `Needs ${cost}; you have ${sheet.resourcePoints}`}
                    onClick={use}
                  >
                    <span className="act-label">
                      {ability.name} {ability.target === 'enemy' && <span className="act-tgt">☞</span>}
                      <span className="act-cost">{cost}</span>
                    </span>
                    <span className="act-desc">{ability.description}</span>
                  </button>
                );
              })}
              {combat.consumables.map((item) => (
                <button
                  key={item.name}
                  className="act"
                  disabled={busy || !item.usable}
                  title={item.usable ? undefined : 'It would do nothing for you now'}
                  onClick={() => onChoose({ type: 'consumable', item: item.name }, `Use ${item.name}`)}
                >
                  <span className="act-label">
                    {item.name} <span className="act-cost">×{item.quantity}</span>
                  </span>
                  <span className="act-desc">Use it, and your turn with it.</span>
                </button>
              ))}
              <button className="act" disabled={busy} onClick={() => onChoose({ type: 'flee' }, 'Flee')}>
                <span className="act-label">Flee</span>
                <span className="act-desc">
                  A Dexterity Skill Check, {combat.fleeDifficulty}. Fail and the Enemies still act.
                </span>
              </button>
            </div>
            {pending && (
              <div className="target-row">
                Target:
                {standing.map((enemy) => (
                  <button key={enemy.id} className="btn is-small" disabled={busy} onClick={() => strike(enemy)}>
                    {enemy.name} ({enemy.health})
                  </button>
                ))}
                <button className="link-button" onClick={() => setPending(null)}>
                  cancel
                </button>
              </div>
            )}
            <form
              className="write"
              onSubmit={(e) => {
                e.preventDefault();
                if (!custom.trim()) return;
                onCustom(custom.trim());
                setCustom('');
              }}
            >
              <input
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                placeholder="Or try something of your own (a Skill Check, which takes your turn)…"
                disabled={busy}
                maxLength={500}
              />
              <button type="submit" disabled={busy || !custom.trim()}>
                Try it
              </button>
            </form>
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
      {!down && <Effects effects={enemy.statusEffects} />}
      {targetable && <div className="enemy-pick">☞ Choose this one</div>}
    </li>
  );
}

function Effects({ effects }: { effects: StatusEffect[] }) {
  if (!effects.length) return null;
  return (
    <div className="effects">
      {effects.map((e) => (
        <span key={e.name} className="effect">
          {e.name} · {e.name === 'Stunned' ? 'next turn' : `${e.roundsLeft} Round${e.roundsLeft === 1 ? '' : 's'}`}
        </span>
      ))}
    </div>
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
  if (combat.outcome === 'escape') {
    return (
      <div className="outcome is-victory">
        <div className="outcome-title">Escape</div>
        <p>You got away, with nothing gained. Those you fled are still out there.</p>
        <button className="btn is-primary" onClick={onLeave}>
          Turn back to the Adventure →
        </button>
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
