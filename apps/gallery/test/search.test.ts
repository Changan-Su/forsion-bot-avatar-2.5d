import { describe, expect, it } from 'vitest';
import { parseSearch, searchCompletion } from '../src/shared/search';

describe('avatar search grammar', () => {
  it('splits only outside quotes and keeps unfinished phrases', () => {
    expect(parseSearch(' ++ A  +b+"a b"+"a+b" "a  b+c')).toEqual([
      { name: 'A', tag: 'a' },
      { name: 'b', tag: 'b' },
      { name: 'a b', tag: 'a-b' },
      { name: 'a+b', tag: 'a+b' },
      { name: 'a  b+c', tag: 'a-b+c' },
    ]);
  });

  it('distinguishes quoted hash signs from exact tags and skips empty terms', () => {
    expect(parseSearch('# ＋ #ＡＢＣ #"Yuru Camp" "#abc" "#" #"" "" ++')).toEqual([
      { name: '＋', tag: '+' },
      { name: null, tag: 'abc' },
      { name: null, tag: 'yuru-camp' },
      { name: '#abc', tag: 'abc' },
      { name: '#', tag: '' },
    ]);
    expect(parseSearch('# + #"" ++')).toEqual([]);
  });

  it('counts only usable terms and limits input to 200 code points', () => {
    expect(parseSearch('# a b c d e f g h i').map((term) => term.name)).toEqual([...'abcdefgh']);
    expect(parseSearch('星🌟'.repeat(101))[0].name).toBe('星🌟'.repeat(100));
  });

  it('uses the caret to remove one term without changing neighboring phrases', () => {
    expect(searchCompletion('🌟+#"Yuru Camp"  "C++"', 8)).toEqual({ text: 'Yuru Camp', remaining: '🌟+"C++"' });
    expect(searchCompletion('"C++" + #"Yuru Ca')).toEqual({ text: 'Yuru Ca', remaining: '"C++"' });
    expect(searchCompletion('word + ')).toEqual({ text: '', remaining: 'word + ' });
    expect(searchCompletion('#ri + camp', 2)).toEqual({ text: 'ri', remaining: 'camp' });
  });
});
