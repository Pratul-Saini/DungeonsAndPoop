import { describe, expect, it } from 'vitest';
import { NarrationStream } from './narrationStream.ts';

const narration = 'The ferryman says, "Café\\bell — toll."\nThen silence.';
// é kept escaped, as models often emit it, so a \uXXXX sequence can split across chunks.
const response = JSON.stringify({ narration, suggestedActions: [{ label: 'Pay' }] }).replace('é', '\\u00e9');

describe('streaming the narration out of a JSON response', () => {
  it.each([1, 2, 3, 5, 7, response.length])('yields exactly the narration when chunks are %i characters', (size) => {
    const stream = new NarrationStream();
    let streamed = '';
    for (let i = 0; i < response.length; i += size) streamed += stream.push(response.slice(i, i + size));

    expect(streamed).toBe(narration);
    expect(stream.raw).toBe(response);
  });
});
