import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { DIFFICULTIES } from '@dap/engine';
import type {
  AdventureView,
  DirectCommandRequest,
  DrawerName,
  NarratorStatus,
  PlayerActionEvent,
  SkillCheckView,
} from '@dap/server/api';
import { getAdventure, markDrawerOpened, submitDirectCommand, submitPlayerAction } from './api.ts';
import { TradeSpread } from './Trade.tsx';
import { DiceLedger } from './DiceLedger.tsx';
import { CombatSpread } from './Combat.tsx';
import { EndingSection } from './Ending.tsx';
import { Drawers, RunningStats } from './Drawers.tsx';
import { ActionLine, Log, type Source } from './Log.tsx';
import { LIBRARY_HREF } from './routes.ts';

const ROMAN = ['i', 'ii', 'iii', 'iv'];

// What the Narrator has written so far: narration leading up to a Skill Check, the check, then the text after it.
interface Draft {
  leadIn: string;
  check: SkillCheckView | null;
  text: string;
}
const EMPTY_DRAFT: Draft = { leadIn: '', check: null, text: '' };

const STATUS_TEXT: Record<NarratorStatus, string> = {
  thinking: 'The Narrator is thinking…',
  retrying: 'The Narrator lost the thread and is starting over…',
  enteringChanges: 'Entering the changes…',
};

export function AdventurePage({ id }: { id: string }) {
  const [adventure, setAdventure] = useState<AdventureView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<NarratorStatus>('thinking');
  const [pendingAction, setPendingAction] = useState<{ text: string; source: Source } | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [custom, setCustom] = useState('');
  // The round count of a won or escaped Combat the Player has turned the page on.
  const [leftCombat, setLeftCombat] = useState<number | null>(null);
  const [tradingWith, setTradingWith] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getAdventure(id).then(setAdventure, (e: Error) => setError(e.message));
  }, [id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [adventure?.log.length, draft]);

  // The marker clears at once; a failed request only means it comes back on reload.
  const openDrawer = useCallback(
    (drawer: DrawerName) => {
      setAdventure((a) => a && { ...a, changedDrawers: a.changedDrawers.filter((d) => d !== drawer) });
      markDrawerOpened(id, drawer).then(
        (a) => a && setAdventure(a),
        () => {},
      );
    },
    [id],
  );

  const command = async (request: DirectCommandRequest): Promise<string | null> => {
    const result = await submitDirectCommand(id, request).catch((e: Error) => ({
      ok: false as const,
      message: e.message,
    }));
    if (!result.ok) return result.message;
    setAdventure(result.adventure);
    return null;
  };

  if (!adventure) return <div className="book">{error && <p className="slip">{error}</p>}</div>;

  const firstName = adventure.character.name.split(' ')[0];
  // Closes by itself once the merchant is no longer here.
  const trade = adventure.merchants.find((m) => m.merchant.id === tradingWith);
  const act = async (pending: { text: string; source: Source }, request: Parameters<typeof submitPlayerAction>[1]) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setStatus('thinking');
    setPendingAction(pending);
    setDraft(EMPTY_DRAFT);
    try {
      await submitPlayerAction(adventure.id, request, onEvent);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      setPendingAction(null);
      setDraft(EMPTY_DRAFT);
    }
  };

  const submitCustom = (e: FormEvent) => {
    e.preventDefault();
    const text = custom.trim();
    if (text) act({ text, source: 'custom' }, { kind: 'custom', text });
  };

  const onEvent = (event: PlayerActionEvent) => {
    switch (event.type) {
      case 'narratorStatus':
        if (event.status === 'retrying') setDraft((d) => ({ ...d, text: '' }));
        return setStatus(event.status);
      case 'narrationDelta':
        return setDraft((d) => ({ ...d, text: d.text + event.text }));
      case 'skillCheckAnnounced':
        return setDraft((d) => ({ leadIn: d.text, check: event.check, text: '' }));
      case 'skillCheckResolved':
        return setDraft((d) => ({ ...d, check: event.check }));
      case 'logEntry':
        // The log now holds everything the draft showed.
        if (event.entry.kind === 'action') {
          setPendingAction(null);
          setDraft(EMPTY_DRAFT);
        }
        return setAdventure((a) => a && { ...a, log: [...a.log, event.entry] });
      case 'stateApplied':
        setCustom('');
        return setAdventure(event.adventure);
      case 'error':
        return setError(event.message);
    }
  };

  const live = (
    <>
      {pendingAction && <ActionLine {...pendingAction} />}
      {draft.leadIn && <p className="p">{draft.leadIn}</p>}
      {draft.check && <DiceLedger check={draft.check} live />}
      {draft.text && <p className="p">{draft.text}</p>}
      {busy && <p className="status">✒ {STATUS_TEXT[status]}</p>}
    </>
  );
  const { combat } = adventure;
  // A won or escaped Combat stays on the spread until the Player turns back; an Ending closes it for good.
  const onSpread =
    !!combat &&
    !adventure.ending &&
    !(combat.outcome !== undefined && combat.outcome !== 'defeat' && leftCombat === combat.round);

  return (
    <div className="book">
      <header className="runhead">
        <a className="runhead-back" href={LIBRARY_HREF}>
          ← Library
        </a>
        <span className="runhead-title">
          <span className="sc">{adventure.title}</span> · {adventure.location}
        </span>
        <RunningStats adventure={adventure} />
      </header>
      {onSpread ? (
        <CombatSpread
          adventure={adventure}
          combat={combat}
          busy={busy}
          live={live}
          error={error}
          onChoose={(choice, text) => act({ text, source: 'combat' }, { kind: 'combat', choice })}
          onCustom={(text) => act({ text, source: 'custom' }, { kind: 'custom', text })}
          onLeave={() => setLeftCombat(combat.round)}
        />
      ) : (
        <article className="page">
          <div className="prose">
            <Log log={adventure.log} />
            {adventure.ending ? <EndingSection ending={adventure.ending} live={live} /> : live}
          </div>

          {!adventure.ending && (
            <section className={`choices ${busy ? 'is-busy' : ''}`} aria-label="What will you do?">
              <div className="choices-head">What will {firstName} do?</div>
              <ol>
                {adventure.suggestedActions.map((s, i) => (
                  <li key={s.label} className={s.locked ? 'is-locked' : undefined}>
                    <button
                      disabled={busy || s.locked}
                      onClick={() => act({ text: s.label, source: 'suggested' }, { kind: 'suggested', index: i })}
                    >
                      <span className="numeral">{ROMAN[i]}.</span>
                      <span className="choice-label">{s.label}…</span>
                      {s.check && (
                        <span className="choice-hint">
                          {s.locked
                            ? `🔒 ${s.check.attribute} already failed here`
                            : `${s.check.attribute} · ${s.check.difficulty} (${DIFFICULTIES[s.check.difficulty]})`}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ol>
              <form className="write" onSubmit={submitCustom}>
                <input
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                  disabled={busy}
                  placeholder="Or write your own…"
                  aria-label="Write your own action"
                />
                <button type="submit" disabled={busy || !custom.trim()}>
                  Do it ➝
                </button>
              </form>
              <div className="choices-extra">
                {adventure.rest && (
                  <button disabled={busy} onClick={() => act({ text: 'Rest', source: 'rest' }, { kind: 'rest' })}>
                    Rest{adventure.rest.lodging ? ` (${adventure.rest.lodging} crowns lodging)` : ''}
                  </button>
                )}
                {adventure.merchants.map((m) => (
                  <button key={m.merchant.id} disabled={busy} onClick={() => setTradingWith(m.merchant.id)}>
                    Trade with {m.merchant.name}
                  </button>
                ))}
              </div>
              {trade && <TradeSpread trade={trade} onCommand={command} onClose={() => setTradingWith(null)} />}
              {error && <p className="slip">{error}</p>}
            </section>
          )}
          <div ref={endRef} />
        </article>
      )}
      <Drawers
        adventure={adventure}
        busy={busy || (!!combat && !combat.outcome) || !!adventure.ending}
        onOpen={openDrawer}
        onCommand={command}
      />
    </div>
  );
}
