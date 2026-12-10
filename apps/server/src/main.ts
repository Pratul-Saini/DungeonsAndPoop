import { buildApp } from './app.ts';
import { ScriptedNarrator } from './narrator/scripted.ts';

// Until the Gemini adapter lands, dev play runs against a fake Narrator that echoes the action.
const narrator = new ScriptedNarrator(({ playerAction }) => ({
  narration: `You resolve to act: “${playerAction.text}”. The marsh holds its breath, and for a moment nothing answers but the distant bell.`,
  suggestedActions: [{ label: 'Listen for the bell again' }, { label: 'Wade toward the chapel' }],
}), { wordDelayMs: 40 });

const port = Number(process.env.PORT ?? 3000);
const app = buildApp({ narrator, logger: true });
await app.listen({ port, host: '127.0.0.1' });
