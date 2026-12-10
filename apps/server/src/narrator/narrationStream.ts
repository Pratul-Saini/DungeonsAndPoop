// Pulls the narration string out of a JSON response as it streams, so the Player reads it
// before the rest of the response has arrived. Relies on narration being the first key.
export class NarrationStream {
  private buffer = '';
  private cursor = -1;
  private done = false;

  push(chunk: string): string {
    this.buffer += chunk;
    if (this.done) return '';
    if (this.cursor < 0) {
      const opening = /^\s*\{\s*"narration"\s*:\s*"/.exec(this.buffer);
      if (!opening) return '';
      this.cursor = opening[0].length;
    }

    let out = '';
    while (this.cursor < this.buffer.length) {
      const char = this.buffer[this.cursor]!;
      if (char === '"') {
        this.done = true;
        break;
      }
      if (char !== '\\') {
        out += char;
        this.cursor++;
        continue;
      }
      const escape = this.buffer.slice(this.cursor, this.cursor + (this.buffer[this.cursor + 1] === 'u' ? 6 : 2));
      if (escape.length < 2 || (escape[1] === 'u' && escape.length < 6)) break;
      out += JSON.parse(`"${escape}"`) as string;
      this.cursor += escape.length;
    }
    return out;
  }

  get raw(): string {
    return this.buffer;
  }
}
