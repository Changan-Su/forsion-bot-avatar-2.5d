import type {
  AdminAvatarStatusRequest,
  AdminReportRequest,
  AdminUserBanRequest,
  AdminUserBanResponse,
  ApiError,
  ApiErrorCode,
  AvatarDetail,
  AvatarListQuery,
  AvatarListResponse,
  AvatarStatus,
  CreateAvatarRequest,
  CreateReportRequest,
  LikeResponse,
  MeResponse,
  ReportListResponse,
  ReportStatus,
  TagsResponse,
  UpdateAvatarRequest,
} from '@shared/types';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode | 'network';

  constructor(status: number, code: ApiErrorCode | 'network', message: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: 'same-origin',
      ...init,
      headers,
    });
  } catch (err) {
    throw new ApiClientError(0, 'network', (err as Error).message || 'Network error');
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  if (!res.ok) {
    const apiErr = (json as Partial<ApiError> | null)?.error;
    throw new ApiClientError(
      res.status,
      apiErr?.code ?? 'internal',
      apiErr?.message ?? `HTTP ${res.status}`,
    );
  }

  return json as T;
}

function qs(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export const api = {
  getMe: () => request<MeResponse>('/api/me'),

  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),

  listAvatars: (query: AvatarListQuery = {}) =>
    request<AvatarListResponse>(
      `/api/avatars${qs({
        q: query.q,
        tag: query.tag,
        author: query.author,
        sort: query.sort,
        cursor: query.cursor,
        limit: query.limit,
      })}`,
    ),

  listMyAvatars: (cursor?: string, limit?: number) =>
    request<AvatarListResponse>(`/api/me/avatars${qs({ cursor, limit })}`),

  getAvatar: (id: string) => request<AvatarDetail>(`/api/avatars/${encodeURIComponent(id)}`),

  createAvatar: (body: CreateAvatarRequest) =>
    request<AvatarDetail>('/api/avatars', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateAvatar: (id: string, body: UpdateAvatarRequest) =>
    request<AvatarDetail>(`/api/avatars/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteAvatar: (id: string) =>
    request<void>(`/api/avatars/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  likeAvatar: (id: string) =>
    request<LikeResponse>(`/api/avatars/${encodeURIComponent(id)}/like`, {
      method: 'POST',
    }),

  unlikeAvatar: (id: string) =>
    request<LikeResponse>(`/api/avatars/${encodeURIComponent(id)}/like`, {
      method: 'DELETE',
    }),

  listTags: (limit = 30, q?: string) => request<TagsResponse>(`/api/tags${qs({ limit, q })}`, { cache: 'no-cache' }),

  reportAvatar: (id: string, body: CreateReportRequest) =>
    request<{ id: number }>(`/api/avatars/${encodeURIComponent(id)}/report`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listReports: (status: ReportStatus | 'all' = 'open', cursor?: string, limit?: number) =>
    request<ReportListResponse>(`/api/admin/reports${qs({ status, cursor, limit })}`),

  setAvatarStatus: (id: string, action: AdminAvatarStatusRequest['action']) =>
    request<{ id: string; status: AvatarStatus }>(
      `/api/admin/avatars/${encodeURIComponent(id)}/status`,
      {
        method: 'POST',
        body: JSON.stringify({ action }),
      },
    ),

  updateReport: (id: number, action: AdminReportRequest['action']) =>
    request<{ id: number; status: ReportStatus }>(`/api/admin/reports/${id}`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),

  setUserBan: (userId: number, body: AdminUserBanRequest) =>
    request<AdminUserBanResponse>(`/api/admin/users/${userId}/ban`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};
