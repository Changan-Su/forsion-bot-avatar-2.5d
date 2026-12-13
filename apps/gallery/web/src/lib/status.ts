import type { UiBadgeTone } from '@bot-avatar/ui';
import type { AvatarStatus, ReportStatus } from '@shared/types';

export function avatarStatusTone(status: AvatarStatus): UiBadgeTone {
  if (status === 'published') return 'success';
  if (status === 'hidden') return 'warn';
  return 'danger';
}

export function reportStatusTone(status: ReportStatus): UiBadgeTone {
  if (status === 'resolved') return 'success';
  if (status === 'open') return 'warn';
  return 'neutral';
}
