// L'hôte des widgets personnalisés dans le faux Grist : un cadre isolé qui charge le widget par l'adresse écrite dans le document, et lui remet, par le protocole de Grist
// (widget-rpc.js), les données que le type d'utilisateur regardé peut lire, jamais une de plus. C'est la seule partie du widget qui charge du code lu dans le document, et elle
// n'agit que sur un geste : le bouton « Exécuter ce widget ». Ce que ça garantit, et ce que ça ne garantit pas :
//  - le cadre est en bac à sable avec le seul droit d'exécuter des scripts (pas `allow-same-origin`) : même un widget servi par le même site que ce widget n'en lit ni les
//    données ni le stockage, ne peut ni ouvrir de fenêtre, ni envoyer de formulaire, ni changer la page qui le porte ;
//  - un seul écouteur de messages, qui ne lit que ceux envoyés par la fenêtre d'un cadre qu'on a créé (`event.source`) ; on ne répond qu'à cette fenêtre ;
//  - rien n'est écrit dans le document (les écritures du widget sont jugées d'après les règles, dites, et jetées) et aucun jeton d'accès n'est donné ;
//  - en revanche le widget reçoit les données simulées : comme dans Grist, il peut les envoyer où son code le décide, d'où le geste, l'adresse affichée et le https exigé.
// Le cadre vit dans une couche à part (hors de la page, qui est redessinée à chaque clic : un cadre déplacé dans le DOM se rechargerait) et se pose sur son emplacement.
import { h } from '../../kit/js/dom.js';
import { accessOf, columnar, isSystemTable, mappingOf, needsAllRows, readableTables, receivedColumns, simulateWrites, systemTable, unmappedColumns } from './widget-data.js';
import { createRpc } from './widget-rpc.js';

export const widgetKey = widget => `${widget.viewId}:${widget.id}`;

// L'adresse du widget n'est suivie que si elle est en https : pas de javascript:, data:, http: ni adresse relative.
export function runnableUrl(url) {
  try { const u = new URL(url); return u.protocol === 'https:' && u.host ? u.href : null; } catch (e) { return null; }
}

export function createWidgetHost({ store, root }) {
  const frames = new Map();
  let looping = false;
  const layer = h('div', { id: 'pp-frames' });
  document.body.append(layer);

  const widgetOf = key => store.state.schema.widgets.find(w => widgetKey(w) === key);
  const note = (key, patch) => { store.noteWidget(key, patch); };

  // Ce que Grist remet à ce widget : toujours calculé à l'instant de la demande, pour la personne regardée à ce moment.
  function backendFor(key, widget) {
    const def = widget.customView || {};
    const schema = () => store.state.schema;
    const table = () => schema().tables.get(widget.tableId);
    const viewOf = (sim, id) => sim.tables.get(id);
    const hiddenError = () => new Error('Blocked by table read access rules');
    return {
      access: () => accessOf(def),
      tableId: () => widget.tableId,
      ready: () => note(key, { status: 'ready' }),
      configured: (declared, info) => note(key, { declared, asked: info.asked, level: info.level, blocked: info.blocked }),
      mappings: () => mappingOf(def, table()),
      dataState(declared) {
        const sim = store.simulate();
        const view = viewOf(sim, widget.tableId);
        if (!view || view.hidden) { note(key, { missing: [], hiddenTable: true }); return { ok: false }; }
        const missing = unmappedColumns(declared, mappingOf(def, table()));
        note(key, { missing, hiddenTable: false });
        if (missing.length) return { ok: false };
        const gone = new Set(view.removedRows);
        const first = store.rowsOf(widget.tableId).find(r => !gone.has(r.id));
        return { ok: true, firstRow: first ? first.id : null };
      },
      async selectedTable() {
        await store.wantRows([widget.tableId]);
        const sim = store.simulate();
        const view = viewOf(sim, widget.tableId);
        if (!view || view.hidden) throw hiddenError();
        const columns = receivedColumns({ table: table(), view, declared: store.state.widgetRuns.get(key).declared, mapping: mappingOf(def, table()) });
        return columnar({ rows: store.rowsOf(widget.tableId), view, columns });
      },
      async selectedRecord(rowId) {
        const all = await this.selectedTable();
        const at = all.id.indexOf(rowId);
        if (at < 0) return {};
        return Object.fromEntries(Object.keys(all).map(c => [c, all[c][at]]));
      },
      docName: () => 'Aperçu de Permissions+',
      listTables: () => readableTables(schema(), store.simulate()),
      async fetchTable(tableId) {
        if (isSystemTable(tableId)) {
          // Les règles ne sont lues en entier que par qui n'est limité en rien : pour le savoir, toutes les lignes doivent être là (une règle de lignes peut en cacher).
          if (needsAllRows(tableId)) await store.wantRows([...schema().tables.keys()]);
          const sim = store.simulate();
          return systemTable(tableId, { meta: store.state.meta, sim, user: sim.user });
        }
        const sim = store.simulate();
        const target = schema().tables.get(tableId);
        if (!target) throw new Error(`Table not found "${tableId}"`);
        const view = viewOf(sim, tableId);
        if (!view || view.hidden) throw hiddenError();
        await store.wantRows([tableId]);
        return columnar({ rows: store.rowsOf(tableId), view, columns: target.columns.map(c => c.colId).filter(c => !view.hiddenColumns.includes(c)) });
      },
      applyUserActions(actions) {
        const sim = store.simulate();
        const result = simulateWrites(actions, { schema: schema(), sim, user: sim.user });
        note(key, { writes: result.log });
        if (result.error) throw Object.assign(new Error(result.error), { code: 'ACL_DENY' });
        return { retValues: result.retValues, isModification: false };
      },
    };
  }

  // Ce que le widget lit change quand la personne regardée, les règles ou les lignes changent : même signature, rien à dire au widget.
  const signature = sim => JSON.stringify([store.state.persona, [...sim.tables.entries()].map(([id, v]) => [id, v.hidden, v.hiddenColumns, v.removedRows, v.censored])]);

  function create(key, widget, slot) {
    const url = runnableUrl(widget.customView && widget.customView.url);
    if (!url) { note(key, { status: 'refused', reason: 'Seules les adresses en https sont exécutées.' }); return; }
    const frame = { slot, sig: signature(store.simulate()), iframe: null, rpc: null };
    // `sandbox` d'abord : l'attribut doit être posé avant l'adresse. Aucun `allow-same-origin`.
    frame.iframe = h('iframe', { class: 'wframe', sandbox: 'allow-scripts', referrerpolicy: 'no-referrer', title: `Widget personnalisé : ${new URL(url).host}`, src: url });
    frame.rpc = createRpc({
      send: msg => { const target = frame.iframe.contentWindow; if (target) target.postMessage(msg, '*'); },
      backend: backendFor(key, widget),
    });
    frames.set(key, frame);
    layer.append(frame.iframe);
    note(key, { status: 'loading' });
    if (!looping) { looping = true; requestAnimationFrame(tick); }
  }

  function destroy(key) {
    const frame = frames.get(key);
    if (!frame) return;
    frame.rpc.stop();
    frame.iframe.remove();
    frames.delete(key);
  }

  // Le cadre se pose sur son emplacement dans la page, rogné par la zone qui défile.
  function place() {
    const stage = root.querySelector('.stage');
    const clip = stage ? stage.getBoundingClientRect() : { top: 0, left: 0, right: innerWidth, bottom: innerHeight };
    for (const frame of frames.values()) {
      const style = frame.iframe.style;
      if (!frame.slot.isConnected) { style.visibility = 'hidden'; continue; }
      const r = frame.slot.getBoundingClientRect();
      const out = r.bottom <= clip.top || r.top >= clip.bottom || r.right <= clip.left || r.left >= clip.right;
      style.visibility = out ? 'hidden' : 'visible';
      style.left = `${r.left}px`;
      style.top = `${r.top}px`;
      style.width = `${r.width}px`;
      style.height = `${r.height}px`;
      style.clipPath = `inset(${Math.max(0, clip.top - r.top)}px ${Math.max(0, r.right - clip.right)}px ${Math.max(0, r.bottom - clip.bottom)}px ${Math.max(0, clip.left - r.left)}px)`;
    }
  }
  function tick() {
    place();
    if (frames.size) requestAnimationFrame(tick); else looping = false;
  }

  // Un seul écouteur : il ne lit que les messages venus de la fenêtre d'un de nos cadres.
  window.addEventListener('message', event => {
    if (!event.source) return;
    for (const frame of frames.values()) {
      if (frame.iframe.contentWindow === event.source) { frame.rpc.receive(event.data); return; }
    }
  });

  return {
    // Après chaque dessin : les cadres des widgets lancés qui ont un emplacement dans la page sont créés ou remis à leur place, les autres sont détruits ; ceux dont les données
    // ont changé le sont dit.
    sync() {
      const slots = new Map([...root.querySelectorAll('.wfslot[data-wkey]')].map(el => [el.dataset.wkey, el]));
      for (const key of [...frames.keys()]) {
        const run = store.state.widgetRuns.get(key);
        if (!slots.has(key) || !run || !run.running) destroy(key);
      }
      const sim = store.simulate();
      for (const [key, slot] of slots) {
        const run = store.state.widgetRuns.get(key);
        if (!run || !run.running) continue;
        const existing = frames.get(key);
        if (existing) {
          existing.slot = slot;
          const sig = signature(sim);
          if (sig !== existing.sig) { existing.sig = sig; existing.rpc.changed(); }
        } else {
          const widget = widgetOf(key);
          if (widget) create(key, widget, slot);
        }
      }
      place();
    },
    running: () => [...frames.keys()],
  };
}
