import type { AvatarAction, AvatarPack } from '@bot-avatar/core';
import { t } from '../i18n';

export function hasHand(pack: unknown) {
  const layers = (pack as AvatarPack | undefined)?.layers;
  return !!(layers?.palm || layers?.prop || layers?.hand);
}

export function actionsFor(pack: unknown) {
  const names: AvatarAction[] = ['blink', 'nod', 'shake', 'happy', 'angry'];
  if (hasHand(pack)) names.push('fan');
  return names.map(value => ({ value, label: t(`common.action.${value}`) }));
}
