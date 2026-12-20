import { describe, expect, it } from 'vitest';
import {
  checkAvatarTags,
  checkTag,
  checkName,
  checkPack,
  checkTags,
  MAX_META_BYTES,
  MAX_PACK_BYTES,
  MAX_RIG_BYTES,
  MAX_STRUCT_DEPTH,
  MAX_STRUCT_NODES,
  parseImageDataUrl,
} from '../src/shared/validate';
import { pack, smallPack, tinyWebp } from './helpers';

describe('checkPack', () => {
  it('accepts the Nadeshiko sample pack', () => {
    const r = checkPack(pack());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.size).toBeLessThan(MAX_PACK_BYTES);
    expect(r.value.thumb).toBe(pack().layers.flat); // flat picture is the thumbnail
  });

  it('falls back to the face layer for the thumbnail', () => {
    const p = smallPack();
    delete p.layers.flat;
    const r = checkPack(p);
    expect(r.ok && r.value.thumb).toBe(p.layers.face);
  });

  it('allows null optional layers (the Maker writes eyes: null without an eye pair)', () => {
    const p = smallPack();
    p.layers.eyes = null;
    expect(checkPack(p).ok).toBe(true);
  });

  it('drops unknown top-level fields such as debug', () => {
    const r = checkPack({ ...smallPack(), debug: { big: 'x' } });
    expect(r.ok && 'debug' in r.value.pack).toBe(false);
  });

  it('rejects a pack over 1 MB', () => {
    const p = smallPack();
    // A valid WebP header followed by enough (well-formed base64) padding to cross the limit.
    p.layers.back = tinyWebp() + 'AAAA'.repeat(MAX_PACK_BYTES / 4);
    const r = checkPack(p);
    expect(r).toMatchObject({ ok: false, code: 'payload_too_large' });
  });

  it.each([
    ['wrong format', { format: 'something-else' }],
    ['wrong version', { version: 2 }],
    ['missing rig', { rig: undefined }],
    ['rig not an object', { rig: [1, 2] }],
    ['layers missing', { layers: undefined }],
  ])('rejects %s', (_, patch) => {
    const r = checkPack({ ...smallPack(), ...patch });
    expect(r).toMatchObject({ ok: false, code: 'invalid_pack' });
  });

  it('rejects a pack without a face layer', () => {
    const p = smallPack();
    (p.layers as Record<string, unknown>).face = null;
    expect(checkPack(p)).toMatchObject({ ok: false, code: 'invalid_pack' });
  });

  it.each([
    ['a remote URL', 'https://evil.example/track.png'],
    ['a protocol-relative URL', '//evil.example/a.webp'],
    ['an SVG data URL', 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4='],
    ['a javascript: URL', 'javascript:alert(1)'],
    ['a non-base64 data URL', 'data:image/png,%89PNG'],
    ['a data URL whose bytes are not the claimed type', `data:image/png;base64,${tinyWebp().split(',')[1]}`],
    ['a number', 42],
  ])('rejects a layer that is %s', (_, value) => {
    const p = smallPack();
    (p.layers as Record<string, unknown>).hair = value;
    expect(checkPack(p)).toMatchObject({ ok: false, code: 'invalid_pack' });
  });

  it.each(['palm', 'prop', 'hand'] as const)('validates and retains the %s layer', (key) => {
    const p = smallPack();
    p.layers[key] = tinyWebp();
    const result = checkPack(p);
    expect(result.ok && JSON.parse(result.value.json).layers[key]).toBe(p.layers[key]);
    p.layers[key] = 'https://example.com/remote.webp';
    expect(checkPack(p).ok).toBe(false);
  });

  it('rejects unknown layer keys', () => {
    const p = smallPack();
    (p.layers as Record<string, unknown>).extra = tinyWebp();
    expect(checkPack(p)).toMatchObject({ ok: false, code: 'invalid_pack' });
  });

  it('rejects deeply nested rig or meta objects', () => {
    let deep: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < MAX_STRUCT_DEPTH; i++) deep = { nested: deep };

    const badRig = smallPack();
    badRig.rig = deep;
    expect(checkPack(badRig)).toMatchObject({ ok: false, code: 'invalid_pack' });

    const badMeta = smallPack();
    badMeta.meta = deep;
    expect(checkPack(badMeta)).toMatchObject({ ok: false, code: 'invalid_pack' });
  });

  it('rejects rig or meta objects with excessive keys/elements', () => {
    const wide: Record<string, unknown> = {};
    for (let i = 0; i <= MAX_STRUCT_NODES; i++) wide[`k${i}`] = i;

    const badRig = smallPack();
    badRig.rig = wide;
    expect(checkPack(badRig)).toMatchObject({ ok: false, code: 'invalid_pack' });

    const badMeta = smallPack();
    badMeta.meta = { list: Array.from({ length: MAX_STRUCT_NODES + 1 }, (_, i) => i) };
    expect(checkPack(badMeta)).toMatchObject({ ok: false, code: 'invalid_pack' });
  });

  it('rejects oversized rig, meta, name, or created fields inside a <1MB pack', () => {
    const bigRig = smallPack();
    bigRig.rig = { junk: 'a'.repeat(MAX_RIG_BYTES + 1) };
    expect(checkPack(bigRig)).toMatchObject({ ok: false, code: 'invalid_pack' });

    const bigMeta = smallPack();
    bigMeta.meta = { junk: 'b'.repeat(MAX_META_BYTES + 1) };
    expect(checkPack(bigMeta)).toMatchObject({ ok: false, code: 'invalid_pack' });

    const bigName = smallPack();
    bigName.name = 'x'.repeat(200);
    expect(checkPack(bigName)).toMatchObject({ ok: false, code: 'invalid_pack' });

    const bigCreated = smallPack();
    bigCreated.created = '2026-01-01'.repeat(20);
    expect(checkPack(bigCreated)).toMatchObject({ ok: false, code: 'invalid_pack' });
  });
});

describe('parseImageDataUrl', () => {
  it('accepts WebP, PNG and JPEG with matching bytes', () => {
    const png = btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0));
    const jpg = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0));
    expect(parseImageDataUrl(tinyWebp())?.mime).toBe('image/webp');
    expect(parseImageDataUrl(`data:image/png;base64,${png}`)?.mime).toBe('image/png');
    expect(parseImageDataUrl(`data:image/jpeg;base64,${jpg}`)?.mime).toBe('image/jpeg');
  });
});

describe('metadata', () => {
  it('normalizes tags: trim, lower case, dedupe, whitespace to "-"', () => {
    expect(checkTags(['  Yuru Camp ', 'yuru-camp', 'OC', '', '原创'])).toEqual({ ok: true, value: ['yuru-camp', 'oc', '原创'] });
  });

  it('limits the number and length of tags', () => {
    expect(checkTags(Array.from({ length: 9 }, (_, i) => `t${i}`)).ok).toBe(false);
    expect(checkTags(['x'.repeat(25)]).ok).toBe(false);
    expect(checkTags(['<script>']).ok).toBe(false);
  });

  it('limits names by characters, not bytes', () => {
    expect(checkName('抚'.repeat(40)).ok).toBe(true);
    expect(checkName('抚'.repeat(41)).ok).toBe(false);
    expect(checkName('   ').ok).toBe(false);
  });
});

describe('avatar origin and tags', () => {
  const extras = Array.from({ length: 8 }, (_, i) => `t${i}`);
  const fan = { isOriginal: false, sourceTag: ' #Yuru Camp ', characterTag: '#Nadeshiko' };

  it('normalizes a leading hash and limits the normalized tag by Unicode code points', () => {
    expect(checkTags(['#Original', ' ＃ＯＲＩＧＩＮＡＬ ', '#Yuru-Camp'])).toEqual({
      ok: true, value: ['original', 'yuru-camp'],
    });
    expect(checkTag('#' + '𠮷'.repeat(24)).ok).toBe(true);
    for (const raw of ['𠮷'.repeat(25), 'a#b', '##tag', '#', 'a:b', 1, null]) {
      expect(checkTag(raw).ok).toBe(false);
      expect(checkTags([raw]).ok).toBe(false);
    }
    expect(checkTag('  ').ok).toBe(false);
  });

  it('requires a boolean even with an original tag', () => {
    for (const isOriginal of [undefined, null, 0, 1, 'false']) {
      expect(checkAvatarTags({ isOriginal, tags: ['original'] }).ok).toBe(false);
    }
  });

  it('reserves one slot for original and clears any source and character', () => {
    const original = { ...fan, isOriginal: true };
    const seven = extras.slice(0, 7);
    expect(checkAvatarTags({ ...original, tags: [...seven, '#Original'] })).toEqual({
      ok: true, value: { isOriginal: true, sourceTag: null, characterTag: null, tags: ['original', ...seven] },
    });
    expect(checkAvatarTags({ ...original, tags: extras }).ok).toBe(false);
  });

  it('validates both fan tags and reserves original in every position', () => {
    for (const field of ['sourceTag', 'characterTag']) {
      for (const value of [null, undefined, ' ', 'a#b', '#ORIGINAL', 'x'.repeat(25)]) {
        expect(checkAvatarTags({ ...fan, [field]: value }).ok).toBe(false);
      }
    }
    expect(checkAvatarTags({ ...fan, tags: ['#Original'] }).ok).toBe(false);
  });

  it('counts distinct identity and additional tags together, including namesake works', () => {
    const six = extras.slice(0, 6);
    expect(checkAvatarTags({ ...fan, tags: [...six, 'Yuru-Camp', 'nadeshiko'] })).toEqual({
      ok: true, value: {
        isOriginal: false, sourceTag: 'yuru-camp', characterTag: 'nadeshiko', tags: ['yuru-camp', 'nadeshiko', ...six],
      },
    });
    expect(checkAvatarTags({ ...fan, tags: extras.slice(1) }).ok).toBe(false);
    expect(checkAvatarTags({ ...fan, characterTag: 'yuru-camp', tags: extras.slice(1) })).toMatchObject({
      ok: true, value: { tags: ['yuru-camp', ...extras.slice(1)] },
    });
  });
});
