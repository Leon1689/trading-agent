/** Inspect structure before JSON.parse can erase repeated keys, or recurse in a reviver.
 * Retain the engine's original numeric lexemes for exact provider amounts and account IDs. */
type WireReviver = (key: string, value: unknown, context?: { source?: string }) => unknown;
export function parseWireJson(source: string, revive?: WireReviver): unknown {
  const scopes: (Set<string> | null)[] = [];
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') scopes.push(new Set<string>());
    else if (ch === '[') scopes.push(null);
    else if (ch === '}' || ch === ']') scopes.pop();
    else if (ch === '"') {
      const start = i++;
      while (i < source.length && source[i] !== '"') {
        if (source[i] === '\\') i++;
        i++;
      }
      let after = i + 1;
      while (after < source.length && ' \t\r\n'.includes(source.charAt(after))) after++;
      const keys = scopes.at(-1);
      if (keys && source[after] === ':') {
        const key: string = JSON.parse(source.slice(start, i + 1));
        if (keys.has(key) || key === '__proto__')
          throw new SyntaxError('Ambiguous JSON object member.');
        keys.add(key);
      }
    }
    if (scopes.length > 128) throw new SyntaxError('JSON nesting limit exceeded.');
  }
  const data: unknown = JSON.parse(source, revive);
  requireFiniteJson(data);
  return data;
}
export function requireFiniteJson(data: unknown, depth = 0): void {
  if (depth > 128) throw new SyntaxError('JSON nesting limit exceeded.');
  if (typeof data === 'number' && !Number.isFinite(data))
    throw new RangeError('Non-finite JSON number.');
  if (!data || typeof data !== 'object') return;
  if (Array.isArray(data)) {
    for (const item of data) requireFiniteJson(item, depth + 1);
    return;
  }
  for (const value of Object.values(data)) requireFiniteJson(value, depth + 1);
}
export function decodeWireJson(bytes: Uint8Array, revive?: WireReviver): unknown {
  return parseWireJson(new TextDecoder('utf-8', { fatal: true }).decode(bytes), revive);
}
