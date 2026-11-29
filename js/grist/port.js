// Le seul fichier qui parle à Grist (par le script d'API des widgets, chargé dans index.html) : lire une
// table, appliquer des actions, garder un choix de la vue. Tout le reste du widget travaille sur des
// données simples, ce qui le rend essayable sans Grist. Accès complet requis : le widget lit les règles
// d'accès (tables _grist_ACL*) et les pose, ce que Grist n'accepte que pour un propriétaire.
const api = () => window.grist;

export function start(onReady) {
  api().ready({ requiredAccess: 'full' });
  if (onReady) onReady();
}

// Lignes d'une table : [{ id, ...colonnes }] (Grist rend des colonnes ; on les remet en lignes).
export async function fetchRows(tableId) {
  const cols = await api().docApi.fetchTable(tableId);
  const ids = cols.id || [];
  const names = Object.keys(cols).filter(k => k !== 'id');
  return ids.map((id, i) => {
    const row = { id };
    for (const n of names) row[n] = cols[n][i];
    return row;
  });
}

export async function apply(actions) {
  if (!actions.length) return [];
  return api().docApi.applyUserActions(actions, { desc: 'Permissions+' });
}

// Choix de la vue gardés par Grist (jamais écrits sans un geste de la personne).
export async function getOption(key) {
  try { return await api().getOption(key); } catch (e) { return undefined; }
}
export async function setOption(key, value) {
  try { await api().setOption(key, value); } catch (e) { console.warn(e); }
}

// Le nom du document (sert à ranger le brouillon par document dans le navigateur).
export async function docName() {
  try { return await api().docApi.getDocName(); } catch (e) { return ''; }
}

// L'adresse de l'API du document (pour lire son partage public sans compte) : jamais le jeton qui l'accompagne, qui reste dans cette fonction.
export async function docBase() {
  try {
    const access = await api().docApi.getAccessToken({ readOnly: true });
    return access && access.baseUrl ? access.baseUrl : null;
  } catch (e) { return null; }
}

// L'accès réel de la personne : un propriétaire seulement peut poser des règles.
export async function accessLevel() {
  try {
    const level = await api().getAccessToken({ readOnly: true });
    return level ? 'ok' : 'unknown';
  } catch (e) {
    return 'unknown';
  }
}
