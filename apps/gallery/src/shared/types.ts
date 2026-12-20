// Request and response types of the gallery API, shared with the front end.
// Keep this file free of Worker-only imports so a browser bundle can import it.

/** A bot-avatar pack, as exported by the bot-avatar playground's Maker. */
export interface AvatarPack {
  format: 'bot-avatar-pack';
  version: 1;
  name?: string;
  created?: string;
  rig: Record<string, unknown>;
  layers: {
    face: string;
    back?: string | null;
    hair?: string | null;
    palm?: string | null;
    prop?: string | null;
    hand?: string | null;
    eyes?: string | null;
    flat?: string | null;
  };
  meta?: Record<string, unknown>;
}

export type AvatarStatus = 'published' | 'hidden' | 'removed';
export type ReportReason = 'copyright' | 'inappropriate' | 'other';
export type ReportStatus = 'open' | 'resolved' | 'dismissed';
export type SortOrder = 'new' | 'popular';

export interface UserSummary {
  login: string;
  avatarUrl: string | null;
}

export interface AdminUserSummary extends UserSummary {
  id: number;
  banned: boolean;
  bannedAt: string | null;
  banReason: string | null;
}

/** GET /api/me */
export interface MeResponse {
  user:
    | (UserSummary & {
        isAdmin: boolean;
        banned: boolean;
        bannedAt: string | null;
        banReason: string | null;
      })
    | null;
}

/** Null origin is reserved for avatars published before declarations were required. */
export interface AvatarOrigin {
  isOriginal: boolean | null;
  sourceTag: string | null;
  characterTag: string | null;
}

/** One entry of a list. Never carries the pack or the thumbnail itself (see `thumbUrl`). */
export interface AvatarSummary extends AvatarOrigin {
  id: string;
  name: string;
  description: string;
  tags: string[];
  author: UserSummary;
  likeCount: number;
  packSize: number;
  status: AvatarStatus;
  createdAt: string; // ISO 8601
  updatedAt: string;
  /** Same-origin URL of the thumbnail image, versioned by updatedAt. */
  thumbUrl: string;
}

/** GET /api/avatars and GET /api/me/avatars */
export interface AvatarListResponse {
  items: AvatarSummary[];
  /** Pass back as `cursor` to get the next page; null on the last page. */
  nextCursor: string | null;
}

/** GET /api/avatars query parameters. */
export interface AvatarListQuery {
  q?: string;
  tag?: string;
  author?: string; // GitHub login
  sort?: SortOrder;
  cursor?: string;
  limit?: number; // 1..48, default 24
}

/** GET /api/avatars/:id */
export interface AvatarDetail extends AvatarSummary {
  likedByMe: boolean;
  isMine: boolean;
  /** Same-origin URL of the pack JSON. */
  packUrl: string;
}

/** POST /api/avatars */
export type CreateAvatarRequest = (
  | { isOriginal: true; sourceTag?: null; characterTag?: null }
  | { isOriginal: false; sourceTag: string; characterTag: string }
) & {
  name: string;
  description?: string;
  tags?: string[];
  pack: AvatarPack;
  agreeDisclaimer: true;
};

/** PATCH /api/avatars/:id — every field is optional; a new pack also refreshes the thumbnail. */
export interface UpdateAvatarRequest extends Partial<AvatarOrigin> {
  isOriginal?: boolean;
  name?: string;
  description?: string;
  tags?: string[];
  pack?: AvatarPack;
}

/** POST /api/avatars/:id/like, DELETE /api/avatars/:id/like */
export interface LikeResponse {
  liked: boolean;
  likeCount: number;
}

/** GET /api/tags */
export interface TagsResponse {
  tags: { tag: string; count: number }[];
}

/** POST /api/avatars/:id/report */
export interface CreateReportRequest {
  reason: ReportReason;
  detail?: string;
}

export interface Report {
  id: number;
  reason: ReportReason;
  detail: string;
  status: ReportStatus;
  avatarRevision: number;
  createdAt: string;
  reporter: AdminUserSummary;
  avatar: {
    id: string;
    name: string;
    status: AvatarStatus;
    deleted?: boolean;
    author: AdminUserSummary;
  };
}

/** GET /api/admin/reports?status=open|resolved|dismissed|all */
export interface ReportListResponse {
  items: Report[];
  nextCursor: string | null;
}

/** POST /api/admin/avatars/:id/status */
export interface AdminAvatarStatusRequest {
  action: 'hide' | 'remove' | 'restore';
}

/** POST /api/admin/reports/:id */
export interface AdminReportRequest {
  action: 'resolve' | 'dismiss';
}

/** POST /api/admin/users/:id/ban */
export interface AdminUserBanRequest {
  action: 'ban' | 'unban';
  reason?: string;
  /** When banning, also hide the user's currently published avatars (defaults to true). */
  hideAvatars?: boolean;
}

export interface AdminUserBanResponse {
  id: number;
  login: string;
  banned: boolean;
  bannedAt: string | null;
  banReason: string | null;
  hiddenAvatarsCount: number;
}

/** Every error response has this shape, with a matching HTTP status. */
export interface ApiError {
  error: {
    code: ApiErrorCode;
    message: string;
  };
}

export type ApiErrorCode =
  | 'bad_request'
  | 'invalid_pack'
  | 'payload_too_large'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'gone'
  | 'conflict'
  | 'rate_limited'
  | 'internal';
