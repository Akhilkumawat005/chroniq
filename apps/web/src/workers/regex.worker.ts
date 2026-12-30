// Dedicated Web Worker for user-supplied regex execution (prevents main-thread ReDoS freezes).
const scope = self as unknown as DedicatedWorkerGlobalScope;

interface RegexJob {
  readonly id: number;
  readonly pattern: string;
  readonly input: string;
}

interface RegexReply {
  readonly id: number;
  readonly ok: boolean;
  readonly output: string;
}

scope.addEventListener('message', (event: MessageEvent<RegexJob>) => {
  const { id, pattern, input } = event.data;
  try {
    const re = new RegExp(pattern, 'g');
    const matches: string[] = [];
    let count = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      count += 1;
      if (count <= 200) {
        matches.push(`#${count} @${m.index}: "${m[0]}"`);
      }
      if (m[0].length === 0) {
        re.lastIndex += 1;
      }
      if (count >= 1000) break;
    }
    const suffix = count > 200 ? `\n… (${count}+ matches, truncated at 200)` : '';
    scope.postMessage({
      id,
      ok: true,
      output: matches.length > 0 ? `${matches.join('\n')}${suffix}` : 'No matches found.'
    } satisfies RegexReply);
  } catch (err) {
    scope.postMessage({
      id,
      ok: false,
      output: `Error: ${err instanceof Error ? err.message : String(err)}`
    } satisfies RegexReply);
  }
});
