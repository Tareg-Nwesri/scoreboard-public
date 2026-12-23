// REST calls. A tab opened from a staff link says which staff member it is (X-Staff-Id).
export class ApiError extends Error {
  constructor(error, status) {
    super(error?.message ?? 'Error');
    this.code = error?.code ?? 'INTERNAL';
    this.details = error?.details;
    this.status = status;
  }
}

export function staffId() {
  return sessionStorage.getItem('sb.staffId');
}

export async function api(method, path, body) {
  const headers = {};
  const sid = staffId();
  if (sid && !location.pathname.startsWith('/admin')) headers['X-Staff-Id'] = sid;
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`/api${path}`, { method, headers, body: payload, credentials: 'same-origin' });
  if (res.status === 204) return null;
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new ApiError(data?.error, res.status);
  return data;
}

export const get = (p) => api('GET', p);
export const post = (p, b) => api('POST', p, b ?? {});
export const put = (p, b) => api('PUT', p, b);
export const del = (p) => api('DELETE', p);
