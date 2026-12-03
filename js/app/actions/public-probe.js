// Savoir si le document est public, et à quel niveau (lecteurs ou éditeurs) : un widget ne peut pas lire ce réglage du serveur dans le document, mais un visiteur sans
// compte le voit (`GET /api/docs/{id}` sans clé ni cookie : 200 avec `access`, ou 403), et c'est ce que fait la page `partage/` pour nous, dans un cadre en bac à sable.
// Piste trouvée dans le dépôt GCTMT, vérifiée ici sur un vrai Grist. Cette page-ci garde `connect-src 'self'` : le cadre a la sienne, qui n'appelle que https.
// Ce module donne au cadre, dans l'ancre de son adresse (jamais envoyée à un serveur), l'adresse de l'API du document (jamais le jeton) et l'origine de cette page : le cadre
// n'a donc aucun `postMessage` vers `'*'` à faire, il répond à cette origine seulement. Une seule réponse est lue, celle de ce cadre (`event.source`, origine « null » d'un bac à sable).
import { h } from '../../../kit/js/dom.js';

const WAIT_MS = 8000;

// Les seuls serveurs Grist dont on lit le partage : les mêmes que `connect-src` de partage/index.html (que le navigateur applique) et que partage/sonde.js ; test/partage.test.mjs vérifie
// qu'ils concordent. un `*.` en tête : un site de ce domaine, sur le port habituel. Ailleurs, la requête n'est même pas tentée (le navigateur la refuserait en l'écrivant dans
// la console) : la personne indique le partage à la main.
const INSTANCES = [
  'https://grist.numerique.gouv.fr', // Grist.gouv, la suite numérique de l'État (DINUM)
  'https://grist.incubateur.anct.gouv.fr', // l'incubateur de l'ANCT
  'https://*.getgrist.com', // Grist en ligne : docs.getgrist.com, les sites d'équipe, les serveurs de documents
  'https://*.lasuite.coop', // LaSuite.coop
];
const isKnownInstance = url =>
  INSTANCES.some(source => {
    const site = /^https:\/\/\*\.(.+)$/.exec(source);
    return site ? url.protocol === 'https:' && !url.port && url.hostname.endsWith(`.${site[1]}`) : url.origin === source;
  });

// L'état du partage public d'après la réponse sans compte : { state: 'public' | 'private' | 'unknown', role }.
export function publicFromAnonymous(status, access) {
  if (status === 200) return { state: 'public', role: access === 'editors' ? 'editors' : 'viewers' };
  if (status === 403) return { state: 'private', role: null };
  return { state: 'unknown', role: null }; // 0 : requête bloquée ; 404 : document supprimé ; autre : on ne conclut pas
}

// L'adresse de l'API du document, telle que le jeton d'accès de Grist la donne : https, sur un serveur de la liste ci-dessus, sans le jeton.
export function documentBase(baseUrl) {
  try {
    const url = new URL(String(baseUrl));
    if (!isKnownInstance(url) || url.username || url.password) return null;
    if (!/\/api\/docs\/[^/]+$/.test(url.pathname)) return null;
    return `${url.origin}${url.pathname}`;
  } catch (e) {
    return null;
  }
}

// Un document dont le serveur n'est pas dans la liste (adresse de l'API en https, bien formée) : la lecture n'est pas tentée, et on le dit à la personne.
function unlistedInstance(baseUrl) {
  try {
    const url = new URL(String(baseUrl));
    return url.protocol === 'https:' && /\/api\/docs\/[^/]+$/.test(url.pathname) && !isKnownInstance(url);
  } catch (e) {
    return false;
  }
}

// Lit le partage public : `base` est l'adresse de l'API du document. Rend { state, role } ; { state: 'unknown' } si rien n'a pu être lu (cadre bloqué, délai dépassé),
// avec `unlisted: true` quand le serveur du document n'est pas dans la liste.
export function readPublicAccess(base, { src = new URL('../../../partage/index.html', import.meta.url).href } = {}) {
  const target = documentBase(base);
  // Une page sans origine (ouverte depuis un fichier) ne peut recevoir de réponse adressée à son origine : on ne lit rien.
  if (!target || location.origin === 'null')
    return Promise.resolve({ state: 'unknown', role: null, unlisted: !target && unlistedInstance(base) });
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
