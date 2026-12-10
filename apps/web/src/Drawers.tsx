import { useEffect, useRef, useState } from 'react';
import { ATTRIBUTES, BALANCE, type Attribute } from '@dap/engine';
import type { AdventureView, DirectCommandRequest, DrawerName, ItemView, JournalView } from '@dap/server/api';

const RIBBONS: { key: DrawerName; label: string; glyph: string }[] = [
  { key: 'character', label: 'Character', glyph: '☙' },
  { key: 'inventory', label: 'Inventory', glyph: '⚱' },
  { key: 'journal', label: 'Journal', glyph: '✒' },
  { key: 'people', label: 'People', glyph: '❦' },
  { key: 'map', label: 'Map & Chronicle', glyph: '✦' },
];

const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);

// Gilds a value for a moment when it changes, with the difference beside it.
export function Flash({ value }: { value: number | string }) {
  const previous = useRef(value);
  const [delta, setDelta] = useState<string | null>(null);
  useEffect(() => {
    if (previous.current === value) return;
    const was = previous.current;
    previous.current = value;
    setDelta(typeof value === 'number' && typeof was === 'number' ? signed(value - was) : '');
    const t = window.setTimeout(() => setDelta(null), 1600);
    return () => window.clearTimeout(t);
  }, [value]);
  return (
    <span className={`flash ${delta !== null ? 'is-on' : ''}`}>
      {value}
      {delta && <span className={`delta ${delta.startsWith('−') ? 'is-neg' : ''}`}>{delta}</span>}
    </span>
  );
}

export function Meter({ value, max, kind }: { value: number; max: number; kind: 'hp' | 'rp' | 'xp' }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 100;
  return (
    <span className={`meter kind-${kind}`}>
      <span style={{ width: `${pct}%` }} />
    </span>
  );
}

export function Stat({
  label,
  value,
  max,
  kind,
}: {
  label: string;
  value: number;
  max?: number;
  kind: 'hp' | 'rp' | 'xp';
}) {
  return (
    <span className="stat">
      <span className="stat-k">{label}</span>
      <Meter value={value} max={max ?? value} kind={kind} />
      <Flash value={value} />
      {max !== undefined && <> / {max}</>}
    </span>
  );
}

export function RunningStats({ adventure }: { adventure: AdventureView }) {
  const { sheet, character } = adventure;
  return (
    <span className="runhead-stats">
      <Stat label="Health" value={sheet.health} max={sheet.maxHealth} kind="hp" />
      <Stat label={character.resource} value={sheet.resourcePoints} max={sheet.maxResourcePoints} kind="rp" />
      <Stat label="XP" value={sheet.xp} max={sheet.xpToNextLevel} kind="xp" />
    </span>
  );
}

export function Drawers({
  adventure,
  busy,
  onOpen,
  onCommand,
}: {
  adventure: AdventureView;
  busy: boolean;
  onOpen: (drawer: DrawerName) => void;
  onCommand: (command: DirectCommandRequest) => Promise<string | null>;
}) {
  const [open, setOpen] = useState<DrawerName | null>(null);

  // A drawer left open while its contents change has been seen; the server can't record that mid-action.
  const changed = adventure.changedDrawers;
  useEffect(() => {
    if (open && !busy && changed.includes(open)) onOpen(open);
  }, [open, busy, changed, onOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toggle = (drawer: DrawerName) => setOpen((o) => (o === drawer ? null : drawer));

  return (
    <>
      <nav className={`ribbons ${open ? 'is-drawer-open' : ''}`} aria-label="Bookmarks">
        {RIBBONS.map((d) => {
          const fresh = changed.includes(d.key) && open !== d.key;
          // Stays until the points are spent, not just until the drawer is opened.
          const unspent = d.key === 'character' && !!adventure.character.attributePoints;
          return (
            <button
              key={d.key}
              className={`ribbon ${open === d.key ? 'is-open' : ''} ${fresh ? 'is-fresh' : ''}`}
              onClick={() => toggle(d.key)}
              aria-expanded={open === d.key}
            >
              <span className="ribbon-glyph">{d.glyph}</span>
              <span className="ribbon-label">{d.label}</span>
              {fresh && <span className="ribbon-dot" title="Changed since you last looked" />}
              {unspent && (
                <span className="ribbon-points" title="Attribute points to spend">
                  +
                </span>
              )}
            </button>
          );
        })}
      </nav>
      <div className={`scrim ${open ? 'is-open' : ''}`} onClick={() => setOpen(null)} />
      <aside className={`drawer ${open ? 'is-open' : ''}`} aria-hidden={!open}>
        {open && (
          <>
            <div className="drawer-head">
              <h2>{RIBBONS.find((d) => d.key === open)!.label}</h2>
              <button className="linkbtn" onClick={() => setOpen(null)}>
                Close ✕
              </button>
            </div>
            <div className="drawer-body">
              {open === 'character' && <CharacterDrawer adventure={adventure} busy={busy} onCommand={onCommand} />}
              {open === 'inventory' && <InventoryDrawer adventure={adventure} busy={busy} onCommand={onCommand} />}
              {open === 'journal' && <JournalDrawer adventure={adventure} />}
              {open === 'people' && <PeopleDrawer adventure={adventure} />}
              {open === 'map' && <MapDrawer adventure={adventure} />}
            </div>
          </>
        )}
      </aside>
    </>
  );
}

function CharacterDrawer({
  adventure: { character: c, sheet },
  busy,
  onCommand,
}: {
  adventure: AdventureView;
  busy: boolean;
  onCommand: (command: DirectCommandRequest) => Promise<string | null>;
}) {
  const [error, setError] = useState<string | null>(null);
  const points = c.attributePoints ?? 0;
  const spend = async (attribute: Attribute) => setError(await onCommand({ type: 'spendAttributePoint', attribute }));
  return (
    <>
      <div className="sheet-id">
        <div className="sheet-name">{c.name}</div>
        <div className="sc">
          Level <Flash value={c.level} /> {c.class}
        </div>
        {c.description && <p className="small">{c.description}</p>}
        {c.background && (
          <p className="small">
            <em>{c.background}</em>
          </p>
        )}
      </div>

      <h3>Attributes</h3>
      {points > 0 && (
        <p className="small">
          <strong>{points}</strong> attribute point{points === 1 ? '' : 's'} to spend, up to {BALANCE.attributeCap} in
          each.
        </p>
      )}
      {error && <p className="slip">{error}</p>}
      <table className="attrs">
        <tbody>
          {ATTRIBUTES.map((a) => (
            <tr key={a}>
              <th>{a}</th>
              <td>
                <Flash value={c.attributes[a]} />
              </td>
              <td className="mod">{signed(sheet.modifiers[a])}</td>
              {points > 0 && (
                <td>
                  <button
                    disabled={busy || c.attributes[a] >= BALANCE.attributeCap}
                    onClick={() => spend(a)}
                    aria-label={`Raise ${a}`}
                  >
                    +
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small">The modifier is added to every Skill Check with that attribute.</p>

      <h3>Defences &amp; combat</h3>
      <dl className="dl is-grid">
        <dt>Physical defence</dt>
        <dd>
          <Flash value={sheet.physicalDefense} />
        </dd>
        <dt>Magical defence</dt>
        <dd>
          <Flash value={sheet.magicalDefense} />
        </dd>
        <dt>Attack damage</dt>
        <dd>
          <Flash value={sheet.attackDamage} />
        </dd>
        <dt>Initiative</dt>
        <dd>
          <Flash value={signed(sheet.initiative)} />
        </dd>
      </dl>

      <h3>Equipment</h3>
      <dl className="dl">
        <dt>Main hand</dt>
        <dd>
          <Flash value={sheet.equipped.weapon ?? 'Bare hands'} />
        </dd>
        <dt>Armour</dt>
        <dd>
          <Flash value={sheet.equipped.armor ?? 'None'} />
        </dd>
      </dl>

      <h3>Abilities</h3>
      <ul className="list">
        {c.abilities.map((a) => (
          <li key={a.name}>
            <strong>{a.name}</strong>{' '}
            <span className="cost">
              {a.cost} {c.resource}
            </span>
            <div className="small">{a.description}</div>
          </li>
        ))}
      </ul>

      <h3>Status effects</h3>
      {c.statusEffects.length ? (
        <ul className="list">
          {c.statusEffects.map((s) => (
            <li key={s.name}>
              {s.name} · {s.roundsLeft} Round{s.roundsLeft === 1 ? '' : 's'} left
            </li>
          ))}
        </ul>
      ) : (
        <p className="small">None.</p>
      )}
    </>
  );
}

const GROUPS: { kind: ItemView['kind']; heading: string }[] = [
  { kind: 'weapon', heading: 'Weapons' },
  { kind: 'armor', heading: 'Armour' },
  { kind: 'consumable', heading: 'Consumables' },
];

function InventoryDrawer({
  adventure,
  busy,
  onCommand,
}: {
  adventure: AdventureView;
  busy: boolean;
  onCommand: (command: DirectCommandRequest) => Promise<string | null>;
}) {
  const [error, setError] = useState<string | null>(null);
  const run = async (command: DirectCommandRequest) => setError(await onCommand(command));
  const { inventory } = adventure.character;

  return (
    <>
      <p className="small">Equipping, using and discarding happen at once and cost no action.</p>
      <p>
        Purse: <Flash value={adventure.character.crowns} /> crowns
      </p>
      {error && <p className="slip">{error}</p>}
      {GROUPS.map(({ kind, heading }) => {
        const items = inventory.filter((i) => i.kind === kind);
        if (!items.length) return null;
        return (
          <div key={kind}>
            <h3>{heading}</h3>
            <ul className="list">
              {items.map((item) => {
                const equipped = item.kind !== 'consumable' && item.equipped;
                return (
                  <li key={item.name} className="item">
                    <div>
                      <strong>{item.name}</strong> × <Flash value={item.quantity} />
                      {equipped && <span className="tag">equipped</span>}
                      <div className="small">
                        {item.kind !== 'consumable' && item.rarity && item.rarity !== 'Common' && `${item.rarity} `}
                        {item.type}
                      </div>
                    </div>
                    <div className="item-actions">
                      {item.kind === 'consumable' ? (
                        <button disabled={busy} onClick={() => run({ type: 'consume', item: item.name })}>
                          Use
                        </button>
                      ) : (
                        <button
                          disabled={busy}
                          onClick={() => run({ type: equipped ? 'unequip' : 'equip', item: item.name })}
                        >
                          {equipped ? 'Unequip' : 'Equip'}
                        </button>
                      )}
                      <button
                        disabled={busy}
                        onClick={() =>
                          window.confirm(`Discard ${item.name} for good?`) && run({ type: 'discard', item: item.name })
                        }
                      >
                        Discard
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      {!inventory.length && <p className="small">Nothing but lint.</p>}
    </>
  );
}

const QUEST_GROUPS: { key: keyof JournalView; heading: string }[] = [
  { key: 'active', heading: 'Active' },
  { key: 'completed', heading: 'Completed' },
  { key: 'failed', heading: 'Failed' },
];

const PATH_NOTES = { open: null, blocked: 'blocked', taken: 'the way you took' } as const;

function JournalDrawer({ adventure: { journal } }: { adventure: AdventureView }) {
  return (
    <>
      {QUEST_GROUPS.map(({ key, heading }) => {
        const quests = journal[key];
        if (!quests.length && key !== 'active') return null;
        return (
          <div key={key}>
            <h3>{heading}</h3>
            {!quests.length && <p className="small">No quest in hand.</p>}
            <ul className="list">
              {quests.map((q) => (
                <li key={q.id} className={key === 'active' ? undefined : 'is-finished'}>
                  <strong>{q.name}</strong>
                  {q.main && <span className="tag">main quest</span>}
                  <div className="small">{q.description}</div>
                  {q.objectives.length > 0 && (
                    <ul className="objectives">
                      {q.objectives.map((o, i) => (
                        <li key={i} className={o.done ? 'is-done' : undefined}>
                          {o.done ? '☑' : '☐'} {o.text}
                        </li>
                      ))}
                    </ul>
                  )}
                  {q.paths && (
                    <>
                      <div className="small">Any one of these ways will see it done:</div>
                      <ul className="objectives">
                        {q.paths.map((p) => (
                          <li key={p.name} className={p.status === 'blocked' ? 'is-blocked' : undefined}>
                            <em>{p.name}</em>
                            {PATH_NOTES[p.status] && <span className="tag">{PATH_NOTES[p.status]}</span>}
                            <div className="small">{p.description}</div>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </>
  );
}

function PeopleDrawer({ adventure: { people } }: { adventure: AdventureView }) {
  if (!people.length) return <p className="small">You have met no one of note yet.</p>;
  return (
    <ul className="list">
      {people.map((p) => (
        <li key={p.id}>
          <strong>{p.name}</strong> <span className="small">{p.role}</span>
          <span className="tag">{p.alive ? <Flash value={p.relationship} /> : 'dead'}</span>
          <div className="small">{p.description}</div>
          {p.memories.length > 0 && (
            <ul className="small">
              {p.memories.map((m, i) => (
                <li key={i}>
                  <em>{m}</em>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

function MapDrawer({ adventure: { map, chronicle } }: { adventure: AdventureView }) {
  const nameOf = (id: string) => map.locations.find((l) => l.id === id)?.name ?? id;
  return (
    <>
      <h3>Places found</h3>
      <ul className="list">
        {map.locations.map((l) => (
          <li key={l.id} className={l.id === map.currentLocationId ? 'is-here' : undefined}>
            <strong>{l.name}</strong>
            {l.id === map.currentLocationId && <span className="tag">you are here</span>}
            {l.safe && <span className="tag">safe to rest</span>}
            <div className="small">{l.description}</div>
            {l.connections.length > 0 && <div className="small">Paths to {l.connections.map(nameOf).join(', ')}</div>}
          </li>
        ))}
      </ul>
      <p className="small">Places not yet found stay off this map.</p>

      <h3>Chronicle</h3>
      {chronicle.length ? (
        <ol className="list chronicle">
          {chronicle.map((entry, i) => (
            <li key={i}>{entry}</li>
          ))}
        </ol>
      ) : (
        <p className="small">Nothing of note yet.</p>
      )}
    </>
  );
}
