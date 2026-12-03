// Le seul fichier qui parle à Grist (par le script d'API des widgets, chargé dans index.html) : lire une
// table, appliquer des actions, garder un choix de la vue. Tout le reste du widget travaille sur des
// données simples, ce qui le rend essayable sans Grist. Accès complet requis : le widget lit les règles
// d'accès (tables _grist_ACL*) et les pose, ce que Grist n'accepte que pour un propriétaire.
import { PROBE_ACTION, roleFromError } from './role-probe.js';
const api = () => window.grist;

export function start(onReady) {
  api().ready({ requiredAccess: 'full' });
  if (onReady) onReady();
}

// Le thème de Grist (clair ou sombre, ses couleurs), à chaque fois qu'il change : le faux Grist en prend les couleurs (js/ui/stage/grist-theme.js). Grist l'envoie dans un message { theme } ;
// les versions récentes du script d'API l'exposent en `onThemeChange`, les autres seulement par `on('message')`. Sans Grist, rien ne se passe.
export function onTheme(callback) {
  try {
    if (!api()) return;
    if (api().onThemeChange) api().onThemeChange(callback);
    else if (api().on)
      api().on('message', msg => {
        if (msg && msg.theme) callback(msg.theme);
      });
  } catch (e) {
    console.warn(e);
  }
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
  try {
    return await api().getOption(key);
  } catch (e) {
    return undefined;
  }
}
export async function setOption(key, value) {
  try {
    await api().setOption(key, value);
  } catch (e) {
    console.warn(e);
  }
}

// Où tourne le widget : son adresse (sans paramètres) et la table à laquelle sa section est liée. Grist ne donne pas le numéro de la section au widget : la page se retrouve par
// cette adresse (voir js/app/actions/page-tidy.js).
export async function ownSpot() {
  let tableId = null;
  try {
    tableId = await api().getTable().getTableId();
  } catch (e) {
    tableId = null;
  }
  return { url: `${window.location.origin}${window.location.pathname}`, tableId };
}

// Le nom du document (sert à ranger le brouillon par document dans le navigateur).
export async function docName() {
  try {
    return await api().docApi.getDocName();
  } catch (e) {
    return '';
  }
}

// L'adresse de l'API du document (pour lire son partage public sans compte) : jamais le jeton qui l'accompagne, qui reste dans cette fonction.
export async function docBase() {
  try {
    const access = await api().docApi.getAccessToken({ readOnly: true });
    return access && access.baseUrl ? access.baseUrl : null;
  } catch (e) {
    return null;
  }
}

// Le rôle de la personne dans le document ('owner', 'editor', 'viewer', 'none', 'unknown') : une écriture que Grist refuse toujours, et dont la réponse dit qui demande
// (voir js/app/state/role.js). Rien n'est écrit.
export async function probeRole() {
  try {
    await api().docApi.applyUserActions([PROBE_ACTION], { desc: "Permissions+ (vérification du rôle, rien n'est écrit)" });
    return 'unknown';
  } catch (e) {
    return roleFromError(e);
  }
}
