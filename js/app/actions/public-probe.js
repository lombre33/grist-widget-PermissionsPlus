// Savoir si le document est public, et à quel niveau (lecteurs ou éditeurs) : un widget ne peut pas lire ce réglage du serveur dans le document, mais un visiteur sans
// compte le voit (`GET /api/docs/{id}` sans clé ni cookie : 200 avec `access`, ou 403), et c'est ce que fait la page `partage/` pour nous, dans un cadre en bac à sable.
// Piste trouvée dans le dépôt GCTMT, vérifiée ici sur un vrai Grist. Cette page-ci garde `connect-src 'self'` : le cadre a la sienne, qui n'appelle que https.
// Ce module donne au cadre, dans l'ancre de son adresse (jamais envoyée à un serveur), l'adresse de l'API du document (jamais le jeton) et l'origine de cette page : le cadre
// n'a donc aucun `postMessage` vers `'*'` à faire, il répond à cette origine seulement. Une seule réponse est lue, celle de ce cadre (`event.source`, origine « null » d'un bac à sable).
import { h } from '../../../kit/js/dom.js';

const WAIT_MS = 8000;

// L'état du partage public d'après la réponse sans compte : { state: 'public' | 'private' | 'unknown', role }.
export function publicFromAnonymous(status, access) {
  if (status === 200) return { state: 'public', role: access === 'editors' ? 'editors' : 'viewers' };
  if (status === 403) return { state: 'private', role: null };
  return { state: 'unknown', role: null }; // 0 : requête bloquée ; 404 : document supprimé ; autre : on ne conclut pas
}

// L'adresse de l'API du document, telle que le jeton d'accès de Grist la donne : https (ou http sur la machine même, pour un Grist de développement), sans le jeton.
export function documentBase(baseUrl) {
  try {
    const url = new URL(String(baseUrl));
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (!(url.protocol === 'https:' || (url.protocol === 'http:' && local)) || url.username || url.password) return null;
    if (!/\/api\/docs\/[^/]+$/.test(url.pathname)) return null;
    return `${url.origin}${url.pathname}`;
  } catch (e) {
    return null;
  }
}

// Lit le partage public : `base` est l'adresse de l'API du document. Rend { state, role } ; { state: 'unknown' } si rien n'a pu être lu (cadre bloqué, délai dépassé).
export function readPublicAccess(base, { src = new URL('../../../partage/index.html', import.meta.url).href } = {}) {
  const target = documentBase(base);
  // Une page sans origine (ouverte depuis un fichier) ne peut recevoir de réponse adressée à son origine : on ne lit rien.
  if (!target || location.origin === 'null') return Promise.resolve({ state: 'unknown', role: null });
  return new Promise(resolve => {
    const id = Math.random().toString(36).slice(2);
    const request = new URLSearchParams({ id, base: target, from: location.origin });
    const frame = h('iframe', {
      sandbox: 'allow-scripts',
      referrerpolicy: 'no-referrer',
      title: 'Lecture du partage public',
      hidden: true,
      src: `${src}#${request}`,
    });
    let done = false;
    const listener = new AbortController();
    const finish = result => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      listener.abort();
      frame.remove();
      resolve(result);
    };
    const timer = setTimeout(() => finish({ state: 'unknown', role: null }), WAIT_MS);
    // Un seul écouteur, gardé par `event.source` (le cadre créé ci-dessus) et par l'origine « null » que porte tout cadre en bac à sable sans `allow-same-origin`.
    addEventListener(
      'message',
      event => {
        if (event.source !== frame.contentWindow || event.origin !== 'null' || !event.data || typeof event.data !== 'object') return;
        if (event.data.id === id) finish(publicFromAnonymous(event.data.status, event.data.access));
      },
      { signal: listener.signal },
    );
    document.body.append(frame);
  });
}
