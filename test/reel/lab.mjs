// Petit laboratoire « vrai Grist » : un Grist de test (GRIST_URL, lancé avec GRIST_TEST_LOGIN=1) où l'on
// crée des personnes, un document, des tables, et où l'on lit comme chaque personne. Aucun faux Grist :
// les essais comparent la simulation du widget à ce que Grist rend vraiment.
import assert from 'node:assert/strict';

const base = () => process.env.GRIST_URL;
export const enabled = () => Boolean(process.env.GRIST_URL);

async function call(method, path, { key, body, cookie, headers = {} } = {}) {
  const h = { 'content-type': 'application/json', 'x-requested-with': 'XMLHttpRequest', ...headers };
  if (key) h.authorization = `Bearer ${key}`;
  if (cookie) h.cookie = cookie;
  const res = await fetch(base() + path, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (e) {
    /* pas du JSON */
  }
  return { status: res.status, json, text, res };
}

// Une personne du laboratoire : connexion de test, puis clé d'API.
export async function person(email) {
  const login = await call('GET', `/test/login?username=${encodeURIComponent(email)}&name=${encodeURIComponent(email.split('@')[0])}`);
  const cookie = (login.res.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
  await call('POST', '/api/profile/apikey', { cookie });
  const api = (await call('GET', '/api/profile/apikey', { cookie })).text.replace(/"/g, '').trim();
  return {
    email,
    key: api,
    get: p => call('GET', p, { key: api }),
    post: (p, b) => call('POST', p, { key: api, body: b }),
    patch: (p, b) => call('PATCH', p, { key: api, body: b }),
  };
}

export const anonymous = {
  get: p => call('GET', p),
  post: (p, b) => call('POST', p, { body: b }),
  patch: (p, b) => call('PATCH', p, { body: b }),
  email: null,
};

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

// Une page de vue avec un widget personnalisé (adresse `url`, accès `access` : 'full' par défaut), sur la table `tableId`.
export async function addWidgetPage(owner, docId, tableId, url, access = 'full') {
  const tablesRows = (await owner.get(`/api/docs/${docId}/tables/_grist_Tables/data`)).json;
  const tableRef = tablesRows.id[tablesRows.tableId.indexOf(tableId)];
  const r = await apply(owner, docId, [['CreateViewSection', tableRef, 0, 'custom', null, null]]);
  const { viewRef, sectionRef } = r.json.retValues[0];
  await apply(owner, docId, [['AddRecord', '_grist_Pages', null, { viewRef, indentation: 0, pagePos: 99 }]]);
  const customView = JSON.stringify({ mode: 'url', url, access, pluginId: '', sectionId: '', renderAfterReady: false });
  await apply(owner, docId, [['UpdateRecord', '_grist_Views_section', sectionRef, { options: JSON.stringify({ customView }) }]]);
  return { viewRef, sectionRef };
}

// Ouvre Grist dans le navigateur de test, connecté comme `email`.
export async function loginCookies(email) {
  const login = await call('GET', `/test/login?username=${encodeURIComponent(email)}&name=${encodeURIComponent(email.split('@')[0])}`);
  return (login.res.headers.getSetCookie?.() || []).map(c => c.split(';')[0]);
}

// Les cookies de connexion de `email`, tels que Playwright les ajoute à un contexte de navigateur.
export async function browserCookies(email) {
  return (await loginCookies(email)).map(c => {
    const [name, ...value] = c.split('=');
    return { name, value: value.join('='), url: process.env.GRIST_URL };
  });
}

// Le script d'API des widgets, servi par le Grist de test à la place de l'adresse officielle (le navigateur de test ne la joint pas).
export function serveWidgetApi(ctx) {
  return ctx.route('https://docs.getgrist.com/grist-plugin-api.js', async route => {
    const api = await fetch(`${process.env.GRIST_URL}/grist-plugin-api.js`);
    await route.fulfill({ status: 200, contentType: 'application/javascript', body: await api.text() });
  });
}

// Retire toutes les règles d'accès du document (ressources comprises).
export async function clearRules(owner, docId) {
  const rules = (await metaTable(owner, docId, '_grist_ACLRules')).map(r => r.id);
  const resources = (await metaTable(owner, docId, '_grist_ACLResources')).map(r => r.id);
  if (rules.length)
    await apply(owner, docId, [
      ['BulkRemoveRecord', '_grist_ACLRules', rules],
      ['BulkRemoveRecord', '_grist_ACLResources', resources],
    ]);
}

// La table des personnes que les essais relient aux règles : l'attribut `user.Personne`, trouvé par l'adresse e-mail.
export const PEOPLE_LINK = { name: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' };

// Les actions qui posent ces règles ([table, colonnes, condition, droits, mémo?], dans l'ordre de Grist), à la main, comme ferait une personne dans la page « Règles d'accès » de Grist :
// les ressources, puis l'attribut `user.Personne` qui relie la table des personnes (`link` : un autre lien, ou null pour aucun), puis les règles. À glisser dans un lot d'actions.
export function ruleActions(rules, link = PEOPLE_LINK) {
  const keys = [...new Set([...(link ? ['*|*'] : []), ...rules.map(r => `${r[0]}|${r[1]}`)])];
  const actions = keys.map((k, i) => ['AddRecord', '_grist_ACLResources', -(i + 1), { tableId: k.split('|')[0], colIds: k.split('|')[1] }]);
  const resourceOf = (t, c) => -(keys.indexOf(`${t}|${c}`) + 1);
  let pos = 1;
  if (link)
    actions.push([
      'AddRecord',
      '_grist_ACLRules',
      null,
      { resource: resourceOf('*', '*'), rulePos: pos++, userAttributes: JSON.stringify(link) },
    ]);
  for (const [t, c, aclFormula, permissionsText, memo] of rules)
    actions.push([
      'AddRecord',
      '_grist_ACLRules',
      null,
      { resource: resourceOf(t, c), rulePos: pos++, aclFormula, permissionsText, ...(memo ? { memo } : {}) },
    ]);
  return actions;
}

// Remplace les règles en place par celles-ci.
export async function setRules(owner, docId, rules, link = PEOPLE_LINK) {
  await clearRules(owner, docId);
  const r = await apply(owner, docId, ruleActions(rules, link));
  assert.equal(r.status, 200, r.text);
}

export const patchRecords = (who, docId, table, records) => who.patch(`/api/docs/${docId}/tables/${table}/records`, { records });
export const addRecords = (who, docId, table, records) => who.post(`/api/docs/${docId}/tables/${table}/records`, { records });
export const deleteRows = (who, docId, table, ids) => who.post(`/api/docs/${docId}/tables/${table}/data/delete`, ids);

// Une page avec un widget de genre `kind` ('record', 'form', 'chart', 'single'…) sur la table `tableId`, nommée comme la table.
export async function addPage(owner, docId, tableId, kind = 'record', pagePos = 50) {
  const tablesRows = (await owner.get(`/api/docs/${docId}/tables/_grist_Tables/data`)).json;
  const tableRef = tablesRows.id[tablesRows.tableId.indexOf(tableId)];
  const r = await apply(owner, docId, [['CreateViewSection', tableRef, 0, kind, null, null]]);
  const { viewRef, sectionRef } = r.json.retValues[0];
  await apply(owner, docId, [['UpdateRecord', '_grist_Views', viewRef, { name: `${tableId} (${kind})` }]]);
  return { viewRef, sectionRef };
}
