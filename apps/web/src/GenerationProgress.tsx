import type { AdventureCreationEvent, GenerationStep } from '@dap/server/api';

const ROMAN = ['i', 'ii', 'iii', 'iv'];

// In the order the server runs them.
const STEP_LABELS: Record<GenerationStep, string> = {
  world: 'Mapping the locations and how they connect',
  quest: 'Drafting the main quest and choosing the boss',
  npcs: 'Casting the Significant NPCs',
  opening: 'Writing the opening page',
};

type StepEvent = Extract<AdventureCreationEvent, { type: 'generationStep' }>;
export type StepProgress = Partial<Record<GenerationStep, Pick<StepEvent, 'status' | 'reveal'>>>;

export function trackStep(progress: StepProgress, { step, status, reveal }: StepEvent): StepProgress {
  return { ...progress, [step]: { status, reveal } };
}

export function GenerationProgress({
  progress,
  error,
  onRetry,
  onEdit,
}: {
  progress: StepProgress;
  error: string | null;
  onRetry: () => void;
  onEdit: () => void;
}) {
  return (
    <div className="page creation">
      <div className="chapter">
        <div className="sc">The binding</div>
        <h1 className="chapter-title">The Narrator is drafting your Adventure</h1>
        <div className="fleuron">❦</div>
      </div>
      <ol className="gen">
        {(Object.keys(STEP_LABELS) as GenerationStep[]).map((step, i) => {
          const { status, reveal } = progress[step] ?? {};
          const failed = error !== null && status !== undefined && status !== 'done';
          const state = failed ? 'failed' : (status ?? 'pending');
          return (
            <li key={step} className={`is-${state}`}>
              <span className="gen-mark">{state === 'done' ? '✓' : state === 'failed' ? '✗' : ROMAN[i]}</span>
              <div>
                <div className="gen-label">
                  {STEP_LABELS[step]}
                  {(state === 'working' || state === 'retrying') && '…'}
                </div>
                {state === 'retrying' && (
                  <div className="gen-note">The Narrator lost the thread and is trying again.</div>
                )}
                {state === 'done' && reveal && <div className="gen-reveal">{reveal}</div>}
              </div>
            </li>
          );
        })}
      </ol>
      {error && (
        <>
          <p className="slip">{error}</p>
          <div className="write creation-submit">
            <button type="button" onClick={onEdit}>
              Change the Character
            </button>
            <button type="button" onClick={onRetry}>
              Try again ➝
            </button>
          </div>
        </>
      )}
    </div>
  );
}
