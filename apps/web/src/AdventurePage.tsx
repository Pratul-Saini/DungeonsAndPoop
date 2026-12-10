import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { DIFFICULTIES } from '@dap/engine';
import type {
  AdventureView,
  DirectCommandRequest,
  DrawerName,
  LogEntry,
  NarratorStatus,
  PlayerActionEvent,
  SkillCheckView,
} from '@dap/server/api';
import { getAdventure, markDrawerOpened, submitDirectCommand, submitPlayerAction } from './api.ts';
import { DiceLedger } from './DiceLedger.tsx';
import { Drawers, RunningStats } from './Drawers.tsx';
import { LIBRARY_HREF } from './routes.ts';

const ROMAN = ['i', 'ii', 'iii', 'iv'];
type Source = Extract<LogEntry, { kind: 'action' }>['source'];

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
      markDrawerOpened(id, drawer).then((a) => a && setAdventure(a), () => {});
    },
    [id],
  );

  const command = async (request: DirectCommandRequest): Promise<string | null> => {
    const result = await submitDirectCommand(id, request).catch((e: Error) => ({ ok: false as const, message: e.message }));
    if (!result.ok) return result.message;
    setAdventure(result.adventure);
    return null;
  };

  if (!adventure) return <div className="book">{error && <p className="slip">{error}</p>}</div>;

  const firstName = adventure.character.name.split(' ')[0];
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
      <article className="page">
        <div className="prose">
          <Log log={adventure.log} />
          {pendingAction && <ActionLine {...pendingAction} />}
          {draft.leadIn && <p className="p">{draft.leadIn}</p>}
          {draft.check && <DiceLedger check={draft.check} live />}
          {draft.text && <p className="p">{draft.text}</p>}
          {busy && <p className="status">✒ {STATUS_TEXT[status]}</p>}
        </div>

        <section className={`choices ${busy ? 'is-busy' : ''}`} aria-label="What will you do?">
          <div className="choices-head">What will {firstName} do?</div>
          <ol>
            {adventure.suggestedActions.map((s, i) => (
              <li key={s.label} className={s.locked ? 'is-locked' : undefined}>
                <button disabled={busy || s.locked} onClick={() => act({ text: s.label, source: 'suggested' }, { kind: 'suggested', index: i })}>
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
          {error && <p className="slip">{error}</p>}
        </section>
        <div ref={endRef} />
      </article>
      <Drawers adventure={adventure} busy={busy} onOpen={openDrawer} onCommand={command} />
    </div>
  );
}

function Log({ log }: { log: LogEntry[] }) {
  let sceneOpened = false;
  return log.map((entry, i) => {
    switch (entry.kind) {
      case 'scene':
        sceneOpened = true;
        return (
          <div key={i} className="chapter">
            <h1 className="chapter-title">{entry.title}</h1>
            <div className="fleuron">❦</div>
          </div>
        );
      case 'narration': {
        if (entry.refusal) {
          return (
            <div key={i} className="refusal">
              <div className="refusal-cap">✠ The world will not have it · nothing has changed</div>
              <p>{entry.text}</p>
            </div>
          );
        }
        const dropCap = sceneOpened;
        sceneOpened = false;
        return (
          <p key={i} className={`p ${dropCap ? 'has-dropcap' : ''}`}>
            {entry.text}
          </p>
        );
      }
      case 'action':
        return <ActionLine key={i} text={entry.text} source={entry.source} />;
      case 'skillCheck':
        return <DiceLedger key={i} check={entry.check} />;
      case 'stateChange':
        return (
          <div key={i} className="state-change">
            <div className="state-change-cap">✒ Entered in your sheets</div>
            <ul>
              {entry.changes.map((change, j) => (
                <li key={j}>{change}</li>
              ))}
            </ul>
          </div>
        );
    }
  });
}

function ActionLine({ text, source }: { text: string; source: Source }) {
  return (
    <p className="action">
      <span className="action-dash">—</span> <em>{text}</em>
      <span className="margin-note">{source === 'custom' ? 'in your own words' : 'your choice'}</span>
    </p>
  );
}
