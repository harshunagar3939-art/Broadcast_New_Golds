const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

export function resolveAssetUrl(url) {
  if (!url) return url;
  if (/^https?:\/\//i.test(url)) return url;
  return API_BASE + (url.startsWith('/') ? url : '/' + url);
}

export function getToken() { return localStorage.getItem('gg_token'); }
export function setToken(t) { t ? localStorage.setItem('gg_token', t) : localStorage.removeItem('gg_token'); }

export async function api(path, { method = 'GET', body } = {}) {
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const headers = { Authorization: 'Bearer ' + (getToken() || '') };
  if (!isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(API_BASE + '/api' + path, {
    method,
    headers,
    body: isFormData ? body : (body ? JSON.stringify(body) : undefined),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/auth/login') { setToken(null); location.reload(); }
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}
