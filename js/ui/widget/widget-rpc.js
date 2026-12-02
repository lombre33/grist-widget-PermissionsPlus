// Le protocole entre Grist et un widget personnalisé, côté Grist : celui que parle le script d'API des widgets (`grist-plugin-api.js`, bibliothèque grain-rpc).
// Des messages { mtype } : 1 appel (reqId, iface, meth, args), 2 réponse (reqId, data), 3 erreur (reqId, mesg, code), 4 message libre (data), 5 « prêt ».
// Le widget dit « prêt », puis appelle `CustomSectionAPI.configure` ; Grist lui envoie ses réglages et « les données ont changé » (`{ tableId, dataChange }`), et le widget
// vient lire par `GristView.fetchSelectedTable` ou `GristDocAPI.fetchTable`. Ce module ne fait que parler ce protocole : il ne touche ni au DOM ni au réseau, il envoie par la
// fonction `send` qu'on lui donne et lit ce qu'on lui remet par `receive` (host.js garde le cadre et ne lui remet que les messages de ce cadre).
// Ce que le widget reçoit vient de `backend` (voir host.js) : rien n'en sort que ce que la simulation laisse lire, et aucune écriture n'atteint le document.
import { ACCESS_RANK } from './widget-data.js';

export const MSG = { call: 1, ok: 2, err: 3, custom: 4, ready: 5 };
const DATA_DELAY = 30; // le widget dit « prêt » puis « configure » : on attend un instant ce dernier pour savoir quelles colonnes il demande

// Ce que le widget lit de sa vue : la table ou la fiche sélectionnée. Il ne choisit rien dans la page : les réglages de sélection sont acceptés et ignorés.
const viewApi = (backend, denied) => ({
  fetchSelectedTable(args) {
    denied('read table');
    return backend.selectedTable(args[0] || {});
  },
  fetchSelectedRecord(args) {
    denied('read table');
    return backend.selectedRecord(args[0], args[1] || {});
  },
  allowSelectBy: () => null,
  setSelectedRows: () => null,
  setCursorPos: () => null,
});

// L'API du document : tout demande l'accès complet.
const docApi = (backend, denied) => ({
  getDocName() {
    denied('full');
    return backend.docName();
  },
  listTables() {
    denied('full');
    return backend.listTables();
  },
  fetchTable(args) {
    denied('full');
    return backend.fetchTable(args[0]);
  },
  applyUserActions(args) {
    denied('full');
    return backend.applyUserActions(args[0] || []);
  },
  // Un jeton d'accès permettrait au widget d'agir au nom de la personne qui regarde l'aperçu : jamais.
  getAccessToken() {
    throw new Error("Aucun jeton d'accès dans l'aperçu de Permissions+");
  },
});

// Les options du widget : gardées le temps de l'exécution seulement, jamais écrites dans le document.
const optionsApi = options => ({
  getOption: args => (Object.hasOwn(options, args[0]) && options[args[0]] !== undefined ? options[args[0]] : null),
  getOptions: () => (Object.keys(options).length ? { ...options } : null),
  setOption(args) {
    options[args[0]] = args[1];
    return null;
  },
  setOptions(args) {
    Object.assign(options, args[0] || {});
    return null;
  },
  clearOptions() {
    for (const key of Object.keys(options)) delete options[key];
    return null;
  },
});

// L'appel d'une méthode d'une interface. Seuls les noms propres du tableau sont des appels : un widget ne peut pas atteindre `constructor` ou `__proto__` par le nom d'une interface ou d'une méthode.
async function dispatch(handlers, iface, meth, args) {
  if (iface === 'CommandAPI') return null;
  const methods = Object.hasOwn(handlers, iface) ? handlers[iface] : null;
  const handler = methods && Object.hasOwn(methods, meth) ? methods[meth] : null;
  if (typeof handler !== 'function') throw new Error(`Appel inconnu : ${iface}.${meth}`);
  return handler(args);
}

export function createRpc({ send, backend }) {
  let ready = false;
  let declared = null;
  let blocked = null;
  let timer = null;
  const options = {};

  const denied = needed => {
    const level = backend.access();
    if (ACCESS_RANK[level] < ACCESS_RANK[needed]) throw new Error(`Access not granted. Current access level ${level}`);
    if (blocked) throw new Error(blocked);
  };

  // Les données ont changé (ou viennent d'arriver) : le widget vient les relire. Rien n'est envoyé s'il n'a pas l'accès qu'il demande ou si des colonnes obligatoires ne sont pas associées.
  async function sendData() {
    clearTimeout(timer);
    timer = null;
    if (!ready || blocked) return;
    const state = backend.dataState(declared);
    if (!state.ok) return;
    send({ mtype: MSG.custom, data: { tableId: backend.tableId(), dataChange: true, mappingsChange: true } });
    if (state.firstRow !== null) send({ mtype: MSG.custom, data: { tableId: backend.tableId(), rowId: state.firstRow } });
  }

  // Les appels que Grist accepte d'un widget, par interface puis par méthode : chacun demande le niveau d'accès qu'il faut (`denied`) et rend ce que `backend` rend.
  const handlers = {
    CustomSectionAPI: {
      async configure(args) {
        declared = args[0] || {};
        const asked = declared.requiredAccess || 'none';
        const level = backend.access();
        blocked = ACCESS_RANK[asked] > ACCESS_RANK[level] ? `Access not granted. Current access level ${level}` : null;
        backend.configured(declared, { blocked: Boolean(blocked), asked, level });
        if (ready) await sendData();
        return null;
      },
      mappings() {
        denied('read table');
        return backend.mappings();
      },
    },
    GristView: viewApi(backend, denied),
    GristDocAPI: docApi(backend, denied),
    WidgetAPI: optionsApi(options),
  };

  async function call(msg) {
    const { reqId, iface, meth } = msg;
    try {
      const reply = await dispatch(handlers, String(iface).split('@')[0], meth, Array.isArray(msg.args) ? msg.args : []);
      send({ mtype: MSG.ok, reqId, data: reply === undefined ? null : reply });
    } catch (e) {
      send({ mtype: MSG.err, reqId, mesg: String((e && e.message) || e), code: e && e.code ? e.code : undefined });
    }
  }

  return {
    // Un message reçu du widget (le cadre est vérifié avant, dans host.js). Les messages d'une autre forme sont ignorés.
    receive(msg) {
      if (!msg || typeof msg !== 'object' || typeof msg.mtype !== 'number') return;
      if (msg.mtype === MSG.ready) {
        ready = true;
        backend.ready();
        send({ mtype: MSG.custom, data: { settings: { accessLevel: backend.access() }, options: null } });
        timer = setTimeout(sendData, DATA_DELAY);
      } else if (msg.mtype === MSG.call) call(msg);
    },
    stop() {
      clearTimeout(timer);
      ready = false;
    },
    state: () => ({ ready, blocked, declared }),
  };
}
