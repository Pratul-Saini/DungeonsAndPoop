import { useEffect, useState } from 'react';
import type { SkillCheckView } from '@dap/server/api';

const STAGES = ['announced', 'rolling', 'resolved'] as const;
const STAGE_MS = 900;

const DEGREE_CLASS: Record<NonNullable<SkillCheckView['degree']>, string> = {
  'Exceptional Success': 'exc',
  Success: 'suc',
  'Partial Success': 'par',
  Failure: 'fail',
  'Severe Failure': 'sev',
};

const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);

// The server announces and rolls in the same instant; a live ledger paces the stages so each one is seen.
export function DiceLedger({ check, live = false }: { check: SkillCheckView; live?: boolean }) {
  const rolled = check.degree !== undefined;
  const [step, setStep] = useState(live ? 0 : STAGES.length - 1);
  useEffect(() => {
    if (step === STAGES.length - 1 || (step === 1 && !rolled)) return;
    const t = window.setTimeout(() => setStep(step + 1), STAGE_MS);
    return () => window.clearTimeout(t);
  }, [step, rolled]);

  const stage = rolled ? STAGES[step]! : 'announced';
  const degree = stage === 'resolved' && check.degree ? DEGREE_CLASS[check.degree] : '';

  return (
    <aside className={`ledger ${degree && `deg-${degree}`}`} aria-live="polite">
      <div className="ledger-head">Skill Check</div>
      <div>
        <strong>{check.attribute}</strong> · {check.difficulty} ({check.threshold})
        <div className="ledger-target">against {check.targetId}</div>
        {check.reason && <div className="ledger-target">{check.reason}</div>}
      </div>
      {stage === 'announced' && <div className="ledger-wait">The die is taken up…</div>}
      {stage === 'rolling' && (
        <div className="ledger-roll">
          <RollingDie /> <span className="ledger-wait">rolling d20…</span>
        </div>
      )}
      {stage === 'resolved' && (
        <>
          <table className="ledger-sum">
            <tbody>
              <tr>
                <td>d20 roll</td>
                <td>
                  <span className="die">{check.roll}</span>
                </td>
              </tr>
              <tr>
                <td>{check.attribute} modifier</td>
                <td>{signed(check.attributeModifier)}</td>
              </tr>
              <tr>
                <td>Situational</td>
                <td>{signed(check.situationalModifier)}</td>
              </tr>
              <tr className="is-total">
                <td>Total</td>
                <td>{check.total}</td>
              </tr>
              <tr className="is-vs">
                <td>vs {check.difficulty}</td>
                <td>{check.threshold}</td>
              </tr>
            </tbody>
          </table>
          <div className={`degree deg-${degree}`}>{check.degree}</div>
        </>
      )}
    </aside>
  );
}

function RollingDie() {
  const [face, setFace] = useState(7);
  useEffect(() => {
    const t = window.setInterval(() => setFace(1 + Math.floor(Math.random() * 20)), 80);
    return () => window.clearInterval(t);
  }, []);
  return <span className="die is-rolling">{face}</span>;
}
