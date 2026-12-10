import type { LogEntry } from '@dap/server/api';
import { DiceLedger } from './DiceLedger.tsx';

export type Source = Extract<LogEntry, { kind: 'action' }>['source'];

const MARGIN_NOTES: Record<Source, string> = {
  custom: 'in your own words',
  suggested: 'your choice',
  combat: 'in Combat',
  rest: 'to rest',
};

export function Log({ log }: { log: LogEntry[] }) {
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
      case 'combatStarted':
        return (
          <p key={i} className="combat-start">
            ⚔ Combat against {entry.enemies.join(', ')}
          </p>
        );
      case 'round':
        return (
          <div key={i} className="round-ledger">
            <div className="round-ledger-head">Round {entry.round} · as the engine resolved it</div>
            <ol>
              {entry.events.map((line, j) => (
                <li key={j}>{line}</li>
              ))}
            </ol>
          </div>
        );
      case 'levelUp':
        return (
          <div key={i} className="state-change level-up">
            <div className="state-change-cap">✒ Entered in your sheets · Level {entry.level}</div>
            <ul>
              {entry.changes.map((change, j) => (
                <li key={j}>{change}</li>
              ))}
            </ul>
          </div>
        );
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

export function ActionLine({ text, source }: { text: string; source: Source }) {
  return (
    <p className="action">
      <span className="action-dash">—</span> <em>{text}</em>
      <span className="margin-note">{MARGIN_NOTES[source]}</span>
    </p>
  );
}
