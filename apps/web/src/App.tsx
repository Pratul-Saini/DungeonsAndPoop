import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { AdventureView, LogEntry, NarratorStatus, PlayerActionEvent } from '@dap/server/api';
import { getAdventure, submitCustomAction } from './api.ts';

const ADVENTURE_ID = 'starter';
const ROMAN = ['i', 'ii', 'iii', 'iv'];
const STATUS_TEXT: Record<NarratorStatus, string> = {
  thinking: 'The Narrator is thinking…',
  enteringChanges: 'Entering the changes…',
};

export function App() {
  const [adventure, setAdventure] = useState<AdventureView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<NarratorStatus>('thinking');
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [streamed, setStreamed] = useState('');
  const [custom, setCustom] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getAdventure(ADVENTURE_ID).then(setAdventure, (e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [adventure?.log.length, streamed.length]);

  if (!adventure) return <div className="book">{error && <p className="slip">{error}</p>}</div>;

  const firstName = adventure.character.name.split(' ')[0];
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = custom.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    setStatus('thinking');
    setPendingAction(text);
    setStreamed('');
    try {
      await submitCustomAction(adventure.id, text, onEvent);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      setPendingAction(null);
      setStreamed('');
    }
  };

  const onEvent = (event: PlayerActionEvent) => {
    switch (event.type) {
      case 'narratorStatus':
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
        <span className="sc">{adventure.title}</span> · {adventure.location}
      </header>
      <article className="page">
        <div className="prose">
          <Log log={adventure.log} />
          {pendingAction && <ActionLine text={pendingAction} source="custom" />}
          {streamed && <p className="p">{streamed}</p>}
          {busy && <p className="status">✒ {STATUS_TEXT[status]}</p>}
        </div>

        <section className={`choices ${busy ? 'is-busy' : ''}`} aria-label="What will you do?">
          <div className="choices-head">What will {firstName} do?</div>
          <ol>
            {adventure.suggestedActions.map((s, i) => (
              <li key={s.label}>
                {/* Suggested actions become playable in a later ticket. */}
                <button disabled>
                  <span className="numeral">{ROMAN[i]}.</span> {s.label}…
                </button>
              </li>
            ))}
          </ol>
          <form className="write" onSubmit={submit}>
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

function ActionLine({ text, source }: { text: string; source: Extract<LogEntry, { kind: 'action' }>['source'] }) {
  return (
    <p className="action">
      <span className="action-dash">—</span> <em>{text}</em>
      <span className="margin-note">{source === 'custom' ? 'in your own words' : 'your choice'}</span>
    </p>
  );
}
