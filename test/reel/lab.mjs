// Petit laboratoire « vrai Grist » : un Grist de test (GRIST_URL, lancé avec GRIST_TEST_LOGIN=1) où l'on
// crée des personnes, un document, des tables, et où l'on lit comme chaque personne. Aucun faux Grist :
// les essais comparent la simulation du widget à ce que Grist rend vraiment.
const base = () => process.env.GRIST_URL;
export const enabled = () => Boolean(process.env.GRIST_URL);

async function call(method, path, { key, body, cookie, headers = {} } = {}) {
  const h = { 'content-type': 'application/json', 'x-requested-with': 'XMLHttpRequest', ...headers };
  if (key) h.authorization = `Bearer ${key}`;
  if (cookie) h.cookie = cookie;
  const res = await fetch(base() + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* pas du JSON */ }
  return { status: res.status, json, text, res };
}

// Une personne du laboratoire : connexion de test, puis clé d'API.
export async function person(email) {
  const login = await call('GET', `/test/login?username=${encodeURIComponent(email)}&name=${encodeURIComponent(email.split('@')[0])}`);
  const cookie = (login.res.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
  await call('POST', '/api/profile/apikey', { cookie });
  const api = (await call('GET', '/api/profile/apikey', { cookie })).text.replace(/"/g, '').trim();
  return { email, key: api, get: (p) => call('GET', p, { key: api }), post: (p, b) => call('POST', p, { key: api, body: b }), patch: (p, b) => call('PATCH', p, { key: api, body: b }) };
}

export const anonymous = { get: (p) => call('GET', p), email: null };

export async function newDoc(owner, name) {
  const orgs = (await owner.get('/api/orgs')).json;
  const org = orgs[0].id;
  const ws = (await owner.get(`/api/orgs/${org}/workspaces`)).json[0].id;
  const doc = (await owner.post(`/api/workspaces/${ws}/docs`, { name })).json;
  return doc;
}

export const share = (owner, docId, users) => owner.patch(`/api/docs/${docId}/access`, { delta: { users } });
export const apply = (owner, docId, actions) => owner.post(`/api/docs/${docId}/apply`, actions);
export const records = (who, docId, table) => who.get(`/api/docs/${docId}/tables/${table}/records`);
export const columns = (who, docId, table) => who.get(`/api/docs/${docId}/tables/${table}/columns`);
export const tables = (who, docId) => who.get(`/api/docs/${docId}/tables`);
export async function metaTable(owner, docId, table) {
  const r = await owner.post(`/api/docs/${docId}/sql`, { sql: `select * from ${table}` });
  return (r.json?.records || []).map(x => x.fields);
}
