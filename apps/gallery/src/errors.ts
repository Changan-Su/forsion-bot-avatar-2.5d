import type { ApiErrorCode } from './shared/types';

const STATUS: Record<ApiErrorCode, number> = {
  bad_request: 400,
  invalid_pack: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  gone: 410,
  payload_too_large: 413,
  rate_limited: 429,
  internal: 500,
};

/** Thrown anywhere in a handler; the app's error handler turns it into `{ error: { code, message } }`. */
export class ApiFailure extends Error {
  readonly status: number;
  readonly headers?: Record<string, string>;
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    headers?: Record<string, string>,
  ) {
    super(message);
    this.status = STATUS[code];
    this.headers = headers;
  }
}

export const fail = (code: ApiErrorCode, message: string, headers?: Record<string, string>): never => {
  throw new ApiFailure(code, message, headers);
};
