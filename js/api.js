// public/js/api.js
const API = {
  async request(path, opts = {}) {
    opts.credentials = 'same-origin';
    // if body is plain object and not FormData -> stringify
    if (opts.body && !(opts.body instanceof FormData)) {
      opts.headers = opts.headers || {};
      if (!opts.headers['Content-Type']) opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    const res = await fetch(path, opts);
    const text = await res.text().catch(()=>null);
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch(e) { json = null; }
    if (!res.ok) {
      const err = { status: res.status, statusText: res.statusText, text, json };
      throw err;
    }
    return json === null ? {} : json;
  },

  login(creds){ return this.request('/api/login', { method: 'POST', body: creds }); },
  logout(){ return this.request('/api/logout', { method: 'POST' }); },
  uploadFiles(formData){ return this.request('/api/upload', { method: 'POST', body: formData }); },
  createActualite(payload){ return this.request('/api/actualites', { method: 'POST', body: payload }); },
  updateActualite(id, payload){ return this.request('/api/actualites/' + encodeURIComponent(id), { method: 'PUT', body: payload }); },
  deleteActualite(id){ return this.request('/api/actualites/' + encodeURIComponent(id), { method: 'DELETE' }); },
  fetchActualites(limit=6){ return this.request('/api/actualites?limit=' + encodeURIComponent(limit)); },
  me(){ return this.request('/api/me'); }
};
