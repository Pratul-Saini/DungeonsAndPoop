import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';
import { ScriptedNarrator } from './narrator/scripted.ts';
import { AdventureStore, openDatabase } from './store.ts';

// Until the Gemini adapter lands, dev play runs against a fake Narrator that echoes the action.
const narrator = new ScriptedNarrator(({ playerAction }) => ({
  narration: `You resolve to act: “${playerAction.text}”. The marsh holds its breath, and for a moment nothing answers but the distant bell.`,
  suggestedActions: [{ label: 'Listen for the bell again' }, { label: 'Wade toward the chapel' }],
}), { wordDelayMs: 40 });

const port = Number(process.env.PORT ?? 3000);
const databasePath = process.env.DATABASE_PATH ?? fileURLToPath(new URL('../../../data/adventures.sqlite', import.meta.url));
const store = new AdventureStore(openDatabase(databasePath));
const app = buildApp({ narrator, store, logger: true });
await app.listen({ port, host: '127.0.0.1' });
