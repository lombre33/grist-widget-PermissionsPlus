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
import { createBackend } from './widget-backend.js';
import { createRpc } from './widget-rpc.js';

export const widgetKey = widget => `${widget.viewId}:${widget.id}`;

// L'adresse du widget n'est suivie que si elle est en https : pas de javascript:, data:, http: ni adresse relative.
export function runnableUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.host ? u.href : null;
  } catch (e) {
    return null;
  }
}

// Les cadres se posent sur leur emplacement dans la page, rognés par la zone qui défile.
function placeFrames(root, frames) {
  const stage = root.querySelector('.stage');
  const clip = stage ? stage.getBoundingClientRect() : { top: 0, left: 0, right: innerWidth, bottom: innerHeight };
  for (const frame of frames.values()) {
    const style = frame.iframe.style;
    if (!frame.slot.isConnected) {
      style.visibility = 'hidden';
      continue;
    }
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

export function createWidgetHost({ store, root }) {
  const frames = new Map();
  let looping = false;
  const layer = h('div', { id: 'pp-frames' });
  document.body.append(layer);

  const widgetOf = key => store.state.schema.widgets.find(w => widgetKey(w) === key);
  const note = (key, patch) => {
    store.noteWidget(key, patch);
  };

  // Ce que le widget lit dépend de la personne regardée et des règles (celles du document et le brouillon) : quand l'une ou les autres changent, le widget est rechargé et relit
  // tout, comme dans Grist, où une autre personne ouvre sa propre page et où changer les règles recharge le document. Beaucoup de widgets ne lisent qu'au démarrage (le widget « Suivi
  // Projet InnovationS » lit ses neuf tables une fois) : sans ce rechargement, ils continueraient à montrer ce que lisait la personne précédente. Les lignes lues ne comptent pas ici
  // (le widget les lit lui-même, et la lecture les charge).
  const reloadKey = () => JSON.stringify([store.state.persona, store.state.draft, store.state.rules]);

  function create(key, widget, slot) {
    const url = runnableUrl(widget.customView && widget.customView.url);
    if (!url) {
      note(key, { status: 'refused', reason: 'Seules les adresses en https sont exécutées.' });
      return;
    }
    const frame = { slot, reload: reloadKey(), iframe: null, rpc: null };
    // `sandbox` d'abord : l'attribut doit être posé avant l'adresse. Aucun `allow-same-origin`.
    frame.iframe = h('iframe', {
      class: 'wframe',
      sandbox: 'allow-scripts',
      referrerpolicy: 'no-referrer',
      title: `Widget personnalisé : ${new URL(url).host}`,
      src: url,
    });
    frame.rpc = createRpc({
      send: msg => {
        const target = frame.iframe.contentWindow;
        if (target) target.postMessage(msg, '*');
      },
      backend: createBackend({ store, key, widget }),
    });
    frames.set(key, frame);
    layer.append(frame.iframe);
    note(key, { status: 'loading' });
    if (!looping) {
      looping = true;
      requestAnimationFrame(tick);
    }
  }

  function destroy(key) {
    const frame = frames.get(key);
    if (!frame) return;
    frame.rpc.stop();
    frame.iframe.remove();
    frames.delete(key);
  }

  function tick() {
    placeFrames(root, frames);
    if (frames.size) requestAnimationFrame(tick);
    else looping = false;
  }

  // Un seul écouteur : il ne lit que les messages venus de la fenêtre d'un de nos cadres.
  window.addEventListener('message', event => {
    if (!event.source) return;
    for (const frame of frames.values()) {
      if (frame.iframe.contentWindow === event.source) {
        frame.rpc.receive(event.data);
        return;
      }
    }
  });

  return {
    // Après chaque dessin : les cadres des widgets lancés qui ont un emplacement dans la page sont créés ou remis à leur place, les autres sont détruits ; ceux dont la personne
    // regardée ou les règles ont changé sont recréés (le widget se recharge).
    sync() {
      const slots = new Map([...root.querySelectorAll('.wfslot[data-wkey]')].map(el => [el.dataset.wkey, el]));
      for (const key of [...frames.keys()]) {
        const run = store.state.widgetRuns.get(key);
        if (!slots.has(key) || !run || !run.running) destroy(key);
      }
      for (const [key, slot] of slots) {
        const run = store.state.widgetRuns.get(key);
        if (!run || !run.running) continue;
        const existing = frames.get(key);
        if (existing && existing.reload === reloadKey()) {
          existing.slot = slot;
          continue;
        }
        // La personne regardée ou les règles ont changé : un cadre tout neuf repart de zéro (et ce qu'il a tenté d'écrire pour la personne précédente n'est plus d'actualité).
        if (existing) {
          destroy(key);
          store.resetWidget(key);
        }
        const widget = widgetOf(key);
        if (widget) create(key, widget, slot);
      }
      placeFrames(root, frames);
    },
    running: () => [...frames.keys()],
  };
}
