// Local-development-only helper. Imported strictly under `if (import.meta.env.DEV)` so Vite
// completely eliminates it from production bundles.
import { ApiClientError } from './api';

export async function devSignIn(login: string): Promise<{ ok: true; login: string }> {
  const res = await fetch('/api/dev/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ login }),
  });
  const data = (await res.json().catch(() => null)) as
    | { ok?: boolean; login?: string; error?: { code: string; message: string } }
    | null;
  if (!res.ok) {
    throw new ApiClientError(
      res.status,
      (data?.error?.code as 'not_found') ?? 'internal',
      data?.error?.message ?? `HTTP ${res.status}`,
    );
  }
  return { ok: true, login: data?.login ?? login };
}
