// Validation rules shared by the Worker (enforced) and the front end (early feedback).
// Pure TypeScript, no Worker or DOM APIs beyond atob/TextEncoder, so both sides can import it.
import type { AvatarOrigin, AvatarPack, ReportReason } from './types';

/**
 * Largest pack accepted, in bytes of its JSON. The largest sample so far (Nadeshiko, in the
 * bot-avatar repository's avatars/nadeshiko.json) is about 199 KB, so this leaves 5x headroom.
 */
export const MAX_PACK_BYTES = 1024 * 1024;
/** Largest request body: one pack plus room for name, description and tags. */
export const MAX_BODY_BYTES = MAX_PACK_BYTES + 16 * 1024;

export const NAME_MAX = 40;
export const DESCRIPTION_MAX = 500;
export const TAGS_MAX = 8;
export const TAG_MAX = 24;
export const REPORT_DETAIL_MAX = 1000;
export const BAN_REASON_MAX = 500;
export const REPORT_REASONS: readonly ReportReason[] = ['copyright', 'inappropriate', 'other'];

/** Bounds on non-image JSON metadata inside a pack (`rig` and optional `meta`). */
export const MAX_RIG_BYTES = 32 * 1024;
export const MAX_META_BYTES = 16 * 1024;
export const MAX_STRUCT_DEPTH = 8;
export const MAX_STRUCT_NODES = 512;
export const PACK_NAME_MAX = 128;
export const PACK_CREATED_MAX = 64;

/** Layer keys a version-1 pack may carry; only `face` is required. */
export const LAYER_KEYS = ['face', 'back', 'hair', 'eyes', 'palm', 'prop', 'hand', 'flat'] as const;
type LayerKey = (typeof LAYER_KEYS)[number];

export type Checked<T> = { ok: true; value: T } | { ok: false; code: 'bad_request' | 'invalid_pack' | 'payload_too_large'; message: string };

const ok = <T>(value: T): Checked<T> => ({ ok: true, value });
const bad = (message: string): Checked<never> => ({ ok: false, code: 'bad_request', message });
const badPack = (message: string): Checked<never> => ({ ok: false, code: 'invalid_pack', message });

export const byteLength = (s: string): number => new TextEncoder().encode(s).length;
/** Length in code points, so a CJK name or an emoji counts as one character each. */
const charLength = (s: string): number => [...s].length;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

// Control characters other than tab and newline have no place in names or descriptions.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export function checkName(input: unknown): Checked<string> {
  if (typeof input !== 'string') return bad('name must be a string');
  const name = input.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!name) return bad('name is required');
  if (charLength(name) > NAME_MAX) return bad(`name must be at most ${NAME_MAX} characters`);
  if (CONTROL.test(name)) return bad('name contains control characters');
  return ok(name);
}

export function checkDescription(input: unknown): Checked<string> {
  if (input === undefined || input === null) return ok('');
  if (typeof input !== 'string') return bad('description must be a string');
  const text = input.normalize('NFC').replace(/\r\n?/g, '\n').trim();
  if (charLength(text) > DESCRIPTION_MAX) return bad(`description must be at most ${DESCRIPTION_MAX} characters`);
  if (CONTROL.test(text)) return bad('description contains control characters');
  return ok(text);
}

/** Normalizes one tag: NFKC, trimmed, lower case, inner whitespace turned into "-". */
export const normalizeTag = (input: string): string =>
  input.normalize('NFKC').trim().replace(/^#/, '').trimStart().toLowerCase().replace(/\s+/g, '-');

// Letters, digits and combining marks of any script, plus - _ .
const TAG_CHARS = /^[\p{L}\p{N}\p{M}_.-]+$/u;

export function checkTag(input: unknown): Checked<string> {
  if (typeof input !== 'string') return bad('tag must be a string');
  const tag = normalizeTag(input);
  if (!tag) return bad('tag is required');
  if (charLength(tag) > TAG_MAX) return bad(`each tag must be at most ${TAG_MAX} characters`);
  if (!TAG_CHARS.test(tag)) return bad(`tag "${tag}" may only contain letters, digits, "-", "_" and "."`);
  return ok(tag);
}

export function checkTags(input: unknown): Checked<string[]> {
  if (input === undefined || input === null) return ok([]);
  if (!Array.isArray(input)) return bad('tags must be an array of strings');
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== 'string') return bad('tags must be an array of strings');
    if (!raw.trim()) continue;
    const tag = checkTag(raw);
    if (!tag.ok) return tag;
    if (!out.includes(tag.value)) out.push(tag.value);
  }
  if (out.length > TAGS_MAX) return bad(`at most ${TAGS_MAX} tags`);
  return ok(out);
}

/** Ordered, unique identity tags. Legacy rows have no inferred identity. */
export function identityTags(origin: AvatarOrigin): string[] {
  if (origin.isOriginal === null) return [];
  if (origin.isOriginal) return ['original'];
  return [...new Set([origin.sourceTag, origin.characterTag].filter((v): v is string => !!v))];
}

type DeclaredOrigin =
  | { isOriginal: true; sourceTag: null; characterTag: null }
  | { isOriginal: false; sourceTag: string; characterTag: string };

export type CheckedAvatarTags = DeclaredOrigin & { tags: string[] };

/** Accept either additional tags or a full tag list, and always include the identity. */
export function checkAvatarTags(input: {
  isOriginal?: unknown;
  sourceTag?: unknown;
  characterTag?: unknown;
  tags?: unknown;
}): Checked<CheckedAvatarTags> {
  if (typeof input.isOriginal !== 'boolean') return bad('isOriginal must be a boolean');
  const extra = checkTags(input.tags);
  if (!extra.ok) return extra;

  let origin: DeclaredOrigin;
  if (input.isOriginal) {
    origin = { isOriginal: true, sourceTag: null, characterTag: null };
  } else {
    const source = checkTag(input.sourceTag);
    const character = checkTag(input.characterTag);
    if (!source.ok) return bad(`sourceTag: ${source.message}`);
    if (!character.ok) return bad(`characterTag: ${character.message}`);
    if ([source.value, character.value, ...extra.value].includes('original')) {
      return bad('only original characters may use #original');
    }
    origin = { isOriginal: false, sourceTag: source.value, characterTag: character.value };
  }
  const tags = [...new Set([...identityTags(origin), ...extra.value])];
  if (tags.length > TAGS_MAX) return bad(`at most ${TAGS_MAX} tags including identity tags`);
  return ok({ ...origin, tags });
}

export function checkReport(input: unknown): Checked<{ reason: ReportReason; detail: string }> {
  if (!isPlainObject(input)) return bad('body must be a JSON object');
  const reason = input.reason;
  if (typeof reason !== 'string' || !REPORT_REASONS.includes(reason as ReportReason))
    return bad(`reason must be one of ${REPORT_REASONS.join(', ')}`);
  const detail = input.detail ?? '';
  if (typeof detail !== 'string') return bad('detail must be a string');
  const text = detail.trim();
  if (charLength(text) > REPORT_DETAIL_MAX) return bad(`detail must be at most ${REPORT_DETAIL_MAX} characters`);
  return ok({ reason: reason as ReportReason, detail: text });
}

export function checkBanReason(input: unknown): Checked<string | null> {
  if (input === undefined || input === null) return ok(null);
  if (typeof input !== 'string') return bad('reason must be a string');
  const text = input.normalize('NFC').replace(/\r\n?/g, '\n').trim();
  if (!text) return ok(null);
  if (charLength(text) > BAN_REASON_MAX) return bad(`reason must be at most ${BAN_REASON_MAX} characters`);
  if (CONTROL.test(text)) return bad('reason contains control characters');
  return ok(text);
}

// ---- packs -------------------------------------------------------------------------------------

/**
 * Bounds the structural complexity and serialized byte size of untrusted JSON objects (`rig`,
 * `meta`) so callers cannot stuff deep or wide junk trees inside the 1 MB pack budget.
 */
function checkJsonStruct(
  root: Record<string, unknown>,
  label: string,
  maxBytes: number,
  maxDepth = MAX_STRUCT_DEPTH,
  maxNodes = MAX_STRUCT_NODES,
): Checked<true> {
  let nodes = 0;
  const stack: { val: unknown; depth: number }[] = [{ val: root, depth: 1 }];
  while (stack.length > 0) {
    const { val, depth } = stack.pop()!;
    if (depth > maxDepth) {
      return badPack(`${label} exceeds maximum nesting depth of ${maxDepth}`);
    }
    if (Array.isArray(val)) {
      nodes += val.length;
      if (nodes > maxNodes) {
        return badPack(`${label} exceeds maximum key/element count of ${maxNodes}`);
      }
      for (const item of val) {
        if (item !== null && typeof item === 'object') {
          stack.push({ val: item, depth: depth + 1 });
        }
      }
    } else if (isPlainObject(val)) {
      const entries = Object.entries(val);
      nodes += entries.length;
      if (nodes > maxNodes) {
        return badPack(`${label} exceeds maximum key/element count of ${maxNodes}`);
      }
      for (const [, child] of entries) {
        if (child !== null && typeof child === 'object') {
          stack.push({ val: child, depth: depth + 1 });
        }
      }
    }
  }
  let serialized: string;
  try {
    serialized = JSON.stringify(root);
  } catch {
    return badPack(`${label} is not JSON-serializable`);
  }
  if (byteLength(serialized) > maxBytes) {
    return badPack(`${label} exceeds maximum size of ${maxBytes} bytes`);
  }
  return ok(true);
}

const DATA_URL = /^data:(image\/(?:webp|png|jpeg));base64,/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** The first bytes each allowed image type must start with (the data URL's type must not lie). */
function sniff(mime: string, head: Uint8Array): boolean {
  const ascii = (from: number, to: number) => String.fromCharCode(...head.subarray(from, to));
  switch (mime) {
    case 'image/webp':
      return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
    case 'image/png':
      return head[0] === 0x89 && ascii(1, 4) === 'PNG' && head[4] === 0x0d && head[5] === 0x0a;
    case 'image/jpeg':
      return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    default:
      return false;
  }
}

/** A parsed layer data URL. */
export interface ImageDataUrl {
  mime: string;
  base64: string;
}

/** Checks one layer value: a base64 data URL of a WebP, PNG or JPEG image, and nothing else. */
export function parseImageDataUrl(value: string): ImageDataUrl | null {
  const m = DATA_URL.exec(value);
  if (!m) return null;
  const base64 = value.slice(m[0].length);
  if (base64.length < 16 || base64.length % 4 !== 0 || !BASE64.test(base64)) return null;
  let head: Uint8Array;
  try {
    head = Uint8Array.from(atob(base64.slice(0, 16)), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  return sniff(m[1], head) ? { mime: m[1], base64 } : null;
}

export interface CheckedPack {
  /** The pack with only the known fields kept (e.g. a Maker `debug` field is dropped). */
  pack: AvatarPack;
  /** `pack` serialized; this is what gets stored and served. */
  json: string;
  /** Bytes of `json`. */
  size: number;
  /** Data URL used as the thumbnail: the flat picture, or the face layer when there is none. */
  thumb: string;
}

/**
 * Validates a pack against the bot-avatar-pack v1 format (see the bot-avatar repository's
 * docs/en/maker.md, "Pack format"): format/version, a rig object, a `face` layer, every layer an
 * inline WebP/PNG/JPEG data URL (no remote URLs, no SVG), and at most MAX_PACK_BYTES in total.
 */
export function checkPack(input: unknown): Checked<CheckedPack> {
  if (!isPlainObject(input)) return badPack('pack must be a JSON object');
  if (input.format !== 'bot-avatar-pack') return badPack('pack.format must be "bot-avatar-pack"');
  if (input.version !== 1) return badPack('pack.version must be 1');
  if (!isPlainObject(input.rig)) return badPack('pack.rig must be an object');
  if (!isPlainObject(input.layers)) return badPack('pack.layers must be an object');
  if (input.meta !== undefined && !isPlainObject(input.meta)) return badPack('pack.meta must be an object');
  if (input.name !== undefined) {
    if (typeof input.name !== 'string') return badPack('pack.name must be a string');
    if (charLength(input.name) > PACK_NAME_MAX) return badPack(`pack.name must be at most ${PACK_NAME_MAX} characters`);
  }
  if (input.created !== undefined) {
    if (typeof input.created !== 'string') return badPack('pack.created must be a string');
    if (charLength(input.created) > PACK_CREATED_MAX)
      return badPack(`pack.created must be at most ${PACK_CREATED_MAX} characters`);
  }

  const rigCheck = checkJsonStruct(input.rig, 'pack.rig', MAX_RIG_BYTES);
  if (!rigCheck.ok) return rigCheck;
  if (input.meta !== undefined) {
    const metaCheck = checkJsonStruct(input.meta as Record<string, unknown>, 'pack.meta', MAX_META_BYTES);
    if (!metaCheck.ok) return metaCheck;
  }

  const layers: Partial<Record<LayerKey, string | null>> = {};
  for (const [key, value] of Object.entries(input.layers)) {
    if (!(LAYER_KEYS as readonly string[]).includes(key)) return badPack(`unknown layer "${key}"`);
    if (value === null && key !== 'face') {
      layers[key as LayerKey] = null;
      continue;
    }
    if (typeof value !== 'string' || !parseImageDataUrl(value))
      return badPack(`layer "${key}" must be a base64 data URL of a WebP, PNG or JPEG image`);
    layers[key as LayerKey] = value;
  }
  if (!layers.face) return badPack('pack.layers.face is required');

  const pack: AvatarPack = {
    format: 'bot-avatar-pack',
    version: 1,
    ...(input.name !== undefined ? { name: input.name as string } : {}),
    ...(input.created !== undefined ? { created: input.created as string } : {}),
    rig: input.rig,
    layers: layers as AvatarPack['layers'],
    ...(input.meta !== undefined ? { meta: input.meta as Record<string, unknown> } : {}),
  };
  const json = JSON.stringify(pack);
  const size = byteLength(json);
  if (size > MAX_PACK_BYTES)
    return { ok: false, code: 'payload_too_large', message: `pack is ${size} bytes; the limit is ${MAX_PACK_BYTES}` };
  return ok({ pack, json, size, thumb: layers.flat || layers.face });
}
