import type { ReactNode } from 'react';
import type { AdventureView } from '@dap/server/api';

type EndingView = NonNullable<AdventureView['ending']>;

const HEADINGS: Record<EndingView['kind'], string> = {
  Victory: 'Victory',
  Failure: 'The Quest Has Failed',
  Defeat: 'Defeat',
};

// Takes the place of the choices: a finished Adventure is read-only.
export function EndingSection({ ending, live }: { ending: EndingView; live: ReactNode }) {
  const { summary } = ending;
  return (
    <section className="ending" aria-label="Ending">
      <div className="chapter">
        <h1 className="chapter-title">{HEADINGS[ending.kind]}</h1>
        <div className="fleuron">❦</div>
      </div>
      {ending.epilogue ? <p className="p has-dropcap">{ending.epilogue}</p> : live}
      <dl className="ending-summary">
        <dt>Path</dt>
        <dd>{summary.path ?? 'None was taken to the end'}</dd>
        <dt>Level</dt>
        <dd>{summary.level}</dd>
        <dt>Notable choices</dt>
        <dd>
          {summary.notableChoices.length ? (
            <ul>
              {summary.notableChoices.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          ) : (
            'None of note'
          )}
        </dd>
        <dt>Side quests</dt>
        <dd>
          {summary.sideQuests.length ? (
            <ul>
              {summary.sideQuests.map((q) => (
                <li key={q.name}>
                  {q.name} · <span className="sc">{q.status}</span>
                </li>
              ))}
            </ul>
          ) : (
            'None taken on'
          )}
        </dd>
      </dl>
    </section>
  );
}
