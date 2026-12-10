import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { AdventureView, LogEntry, NarratorStatus, PlayerActionEvent } from '@dap/server/api';
import { getAdventure, submitPlayerAction } from './api.ts';
import { LIBRARY_HREF } from './routes.ts';

const ROMAN = ['i', 'ii', 'iii', 'iv'];
type Source = Extract<LogEntry, { kind: 'action' }>['source'];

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
  const [streamed, setStreamed] = useState('');
  const [custom, setCustom] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getAdventure(id).then(setAdventure, (e: Error) => setError(e.message));
  }, [id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [adventure?.log.length, streamed.length]);

  if (!adventure) return <div className="book">{error && <p className="slip">{error}</p>}</div>;

  const firstName = adventure.character.name.split(' ')[0];
  const act = async (pending: { text: string; source: Source }, request: Parameters<typeof submitPlayerAction>[1]) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setStatus('thinking');
    setPendingAction(pending);
    setStreamed('');
    try {
      await submitPlayerAction(adventure.id, request, onEvent);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      setPendingAction(null);
      setStreamed('');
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
        if (event.status === 'retrying') setStreamed('');
        return setStatus(event.status);
      case 'narrationDelta':
        return setStreamed((text) => text + event.text);
      case 'logEntry':
        if (event.entry.kind === 'action') setPendingAction(null);
        if (event.entry.kind === 'narration') setStreamed('');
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
        <span className="sc">{adventure.title}</span> · {adventure.location}
      </header>
      <article className="page">
        <div className="prose">
          <Log log={adventure.log} />
          {pendingAction && <ActionLine {...pendingAction} />}
          {streamed && <p className="p">{streamed}</p>}
          {busy && <p className="status">✒ {STATUS_TEXT[status]}</p>}
        </div>

        <section className={`choices ${busy ? 'is-busy' : ''}`} aria-label="What will you do?">
          <div className="choices-head">What will {firstName} do?</div>
          <ol>
            {adventure.suggestedActions.map((s, i) => (
              <li key={s.label}>
                <button disabled={busy} onClick={() => act({ text: s.label, source: 'suggested' }, { kind: 'suggested', index: i })}>
                  <span className="numeral">{ROMAN[i]}.</span> {s.label}…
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
