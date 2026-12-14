import { normalizeTag } from './validate';

const MAX_QUERY_LENGTH = 200;
const MAX_TERMS = 8;

// Keep UTF-16 offsets for HTMLInputElement.selectionStart, including for unfinished phrases.
function* tokens(input: string) {
  for (const match of input.matchAll(/#?"[^"]*"?|[^\s+"]+/g)) {
    const raw = match[0];
    const exact = raw.startsWith('#');
    const body = exact ? raw.slice(1) : raw;
    const text = body.startsWith('"') ? body.slice(1).replace(/"$/, '') : body;
    yield { text, exact, start: match.index, end: match.index + raw.length };
  }
}

export function parseSearch(input: string) {
  const terms: { name: string | null; tag: string }[] = [];
  // Limit by Unicode code points without cutting a surrogate pair in half.
  const query = Array.from(input.slice(0, MAX_QUERY_LENGTH * 2)).slice(0, MAX_QUERY_LENGTH).join('');
  for (const { text, exact } of tokens(query)) {
    const tag = normalizeTag(text);
    if (exact ? !tag : !text) continue;
    terms.push({ name: exact ? null : text, tag });
    if (terms.length === MAX_TERMS) break;
  }
  return terms;
}

/** Selecting a suggestion consumes just the token at the caret and one adjacent separator run. */
export function searchCompletion(input: string, caret = input.length) {
  for (const { start, end, text } of tokens(input)) {
    if (caret < start || caret > end) continue;
    const before = input.slice(0, start);
    const after = input.slice(end).replace(/^[\s+]+/, '');
    return { text, remaining: after ? before + after : before.replace(/[\s+]+$/, '') };
  }
  return { text: '', remaining: input };
}
