import type { AvatarOrigin } from '@shared/types';
import { checkAvatarTags, checkTag, identityTags, type CheckedAvatarTags } from '@shared/validate';

type SavedTags = AvatarOrigin & { tags: string[] };

export function tagDraft(saved?: SavedTags) {
  const isOriginal = saved?.isOriginal ?? (saved?.tags.includes('original') ? true : null);
  const sourceTag = saved?.sourceTag ?? '';
  const characterTag = saved?.characterTag ?? '';
  const identity = identityTags({ isOriginal, sourceTag, characterTag });
  return {
    isOriginal, sourceTag, characterTag,
    tags: saved?.tags.filter((tag) => !identity.includes(tag)) ?? [],
    pending: '',
  };
}

export type TagDraft = ReturnType<typeof tagDraft>;

function validFanTag(raw: string) {
  const tag = checkTag(raw);
  return tag.ok && tag.value !== 'original' ? tag.value : null;
}

export function draftIdentity(draft: TagDraft) {
  return identityTags({
    isOriginal: draft.isOriginal,
    sourceTag: validFanTag(draft.sourceTag),
    characterTag: validFanTag(draft.characterTag),
  });
}

export function chooseOrigin(draft: TagDraft, original: boolean) {
  const previous = draftIdentity(draft);
  draft.tags = draft.tags.filter((tag) => !previous.includes(tag) && tag !== 'original');
  draft.isOriginal = original;
  draft.sourceTag = '';
  draft.characterTag = '';
}

export function splitTags(input: string) {
  return input.split(/[,，\n]+/).map((part) => part.trim()).filter(Boolean);
}

// Include the input in validation even when the form is submitted without a blur.
export function checkDraft(draft: TagDraft) {
  return checkAvatarTags({ ...draft, tags: [...draft.tags, ...splitTags(draft.pending)] });
}

export function tagsChanged(saved: SavedTags, next: CheckedAvatarTags) {
  return saved.isOriginal !== next.isOriginal || saved.sourceTag !== next.sourceTag ||
    saved.characterTag !== next.characterTag || saved.tags.length !== next.tags.length ||
    next.tags.some((tag) => !saved.tags.includes(tag));
}
