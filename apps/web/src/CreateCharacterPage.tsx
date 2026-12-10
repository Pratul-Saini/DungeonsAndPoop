import { useState, type FormEvent } from 'react';
import {
  ATTRIBUTES,
  attributeModifier,
  CLASS_NAMES,
  CLASSES,
  POINT_BUY,
  pointsSpent,
  type Attributes,
  type ClassName,
} from '@dap/engine';
import { createAdventure } from './api.ts';
import { GenerationProgress, trackStep, type StepProgress } from './GenerationProgress.tsx';
import { adventureHref, LIBRARY_HREF } from './routes.ts';

const startingAttributes = Object.fromEntries(ATTRIBUTES.map((a) => [a, POINT_BUY.start])) as Attributes;
const formatModifier = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');

export function CreateCharacterPage() {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [background, setBackground] = useState('');
  const [className, setClassName] = useState<ClassName>('Warrior');
  const [attributes, setAttributes] = useState<Attributes>(startingAttributes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set once the Character is accepted and the Narrator starts drafting.
  const [progress, setProgress] = useState<StepProgress | null>(null);

  const remaining = POINT_BUY.points - pointsSpent(attributes);
  const chosen = CLASSES[className];
  const ready = name.trim() !== '' && remaining === 0 && !busy;

  const adjust = (attribute: keyof Attributes, delta: number) =>
    setAttributes((current) => ({ ...current, [attribute]: current[attribute] + delta }));

  const generate = async () => {
    setBusy(true);
    setError(null);
    setProgress({});
    try {
      await createAdventure({ name, description, background, class: className, attributes }, (event) => {
        switch (event.type) {
          case 'generationStep':
            setProgress((current) => trackStep(current ?? {}, event));
            break;
          case 'adventureCreated':
            window.location.hash = adventureHref(event.adventure.id);
            break;
          case 'error':
            setError(event.message);
            setBusy(false);
            break;
        }
      });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) generate();
  };

  return (
    <div className="book">
      <header className="runhead">
        <a className="runhead-back" href={LIBRARY_HREF}>
          ← Library
        </a>
        <span className="sc">A New Adventure</span> · {progress ? 'The binding' : 'Who are you?'}
      </header>
      {progress ? (
        <GenerationProgress
          progress={progress}
          error={error}
          onRetry={generate}
          onEdit={() => {
            setProgress(null);
            setError(null);
          }}
        />
      ) : (
        <form className="page creation" onSubmit={submit}>
          <h1 className="chapter-title">Of the Character</h1>
          <div className="fleuron">❦</div>

          <label className="field">
            <span className="field-label">Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Wren Ashdown" />
          </label>
          <label className="field">
            <span className="field-label">Description</span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={1000}
              rows={2}
              placeholder="How do others see you?"
            />
          </label>
          <label className="field">
            <span className="field-label">Background</span>
            <textarea
              value={background}
              onChange={(e) => setBackground(e.target.value)}
              maxLength={1000}
              rows={2}
              placeholder="Where do you come from, and what drives you?"
            />
          </label>

          <fieldset className="classes">
            <legend className="section-head">Class</legend>
            {CLASS_NAMES.map((c) => (
              <label key={c} className={`class-card ${c === className ? 'is-chosen' : ''}`}>
                <input type="radio" name="class" value={c} checked={c === className} onChange={() => setClassName(c)} />
                <span className="class-name">{c}</span>
                <span className="class-play">{CLASSES[c].playstyle}</span>
                <span className="class-resource">{CLASSES[c].resource}</span>
              </label>
            ))}
          </fieldset>

          <section>
            <div className="section-head attributes-head">
              <span>Attributes</span>
              <span className={`points ${remaining === 0 ? 'is-spent' : ''}`}>
                {remaining} of {POINT_BUY.points} points left
              </span>
              <button
                type="button"
                className="link-button"
                onClick={() => setAttributes({ ...chosen.recommendedSpread })}
              >
                Use the recommended {className} spread
              </button>
            </div>
            <table className="attributes">
              <tbody>
                {ATTRIBUTES.map((a) => (
                  <tr key={a}>
                    <th scope="row">{a}</th>
                    <td>
                      <button
                        type="button"
                        aria-label={`Lower ${a}`}
                        disabled={attributes[a] <= POINT_BUY.start}
                        onClick={() => adjust(a, -1)}
                      >
                        −
                      </button>
                      <span className="attribute-value">{attributes[a]}</span>
                      <button
                        type="button"
                        aria-label={`Raise ${a}`}
                        disabled={attributes[a] >= POINT_BUY.max || remaining <= 0}
                        onClick={() => adjust(a, 1)}
                      >
                        +
                      </button>
                    </td>
                    <td className="modifier">{formatModifier(attributeModifier(attributes[a]))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="preview">
            <div className="section-head">What the {className} starts with</div>
            <p>
              <span className="sc">Resource</span> · {chosen.resource}
            </p>
            <p className="sc">Loadout</p>
            <ul>
              {chosen.loadout.map((item) => (
                <li key={item.name}>
                  {item.quantity > 1 ? `${item.quantity} × ` : ''}
                  {item.name}
                </li>
              ))}
            </ul>
            <p className="sc">Abilities</p>
            <ul>
              {chosen.abilities.map((ability) => (
                <li key={ability.name}>
                  <strong>{ability.name}</strong> ({ability.cost} {chosen.resource}
                  {ability.level > 1 && `, from level ${ability.level}`}): {ability.description}
                </li>
              ))}
            </ul>
          </section>

          <div className="write creation-submit">
            <button type="submit" disabled={!ready}>
              {busy ? 'Opening the volume…' : 'Begin the Adventure ➝'}
            </button>
          </div>
          {error && <p className="slip">{error}</p>}
        </form>
      )}
    </div>
  );
}
