// Lit le niveau du public d'un document Grist, comme le fait un visiteur sans compte : `GET /api/docs/{id}` sans clé ni cookie rend 200 avec `access` « viewers » ou
// « editors » quand le document est public, 403 sinon. Constaté sur un vrai Grist, y compris sur celui de la DINUM, par le dépôt GCTMT (docs/acces-constates.md), et ici
// (test/reel/partage-public.test.mjs).
// La page du widget la charge dans un cadre en bac à sable (aucune origine propre, aucun cookie) et met dans l'ancre de son adresse : l'adresse de l'API du document, un identifiant
// de demande et sa propre origine. Elle répond l'état HTTP et le niveau, rien d'autre, à cette origine seulement : aucun `postMessage` vers `'*'`. Elle ne reçoit jamais de jeton
// ni de donnée du document, et ne répond à personne quand on l'ouvre seule (sans page autour).
// Les seuls serveurs Grist que cette page interroge (les mêmes que `connect-src` de index.html, que le navigateur applique, et que js/app/actions/public-probe.js ; un essai vérifie
// qu'ils concordent). un `*.` en tête : un site de ce domaine, sur le port habituel. Une instance qui n'y est pas : la personne indique le partage à la main dans le widget.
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
// Une adresse sans identifiants ni paramètres.
const isPlain = url => !url.username && !url.password && !url.search;
// L'origine d'une page web (https, ou http sur la machine même pour un Grist de développement) : celle qui a créé ce cadre, à qui l'on répond.
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const isWebOrigin = url => isPlain(url) && (url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname)));

// L'origine de la page qui a créé ce cadre, telle qu'elle l'a écrite (une origine, rien d'autre) ; sinon null.
function parentOrigin(text) {
  try {
    const url = new URL(String(text));
    return isWebOrigin(url) && url.origin === text ? url.origin : null;
  } catch (e) {
    return null;
  }
}

// Le niveau du public d'un document : { status, access } ; status 0 si la requête n'a pas été faite ou a échoué.
async function readSharing(base) {
  try {
    const url = new URL(String(base));
    // Seule l'adresse d'un document d'un serveur de la liste est interrogée : finissant par /api/docs/<identifiant>.
    if (!isKnownInstance(url) || !isPlain(url) || !/\/api\/docs\/[^/]+$/.test(url.pathname)) return { status: 0, access: null };
    const res = await fetch(url.href, {
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      headers: { Accept: 'application/json' },
    });
    // Le corps d'un refus est lu jusqu'au bout (sinon le retrait du cadre abandonne la requête, et le navigateur le note comme un échec de plus).
    if (!res.ok) {
      await res.arrayBuffer().catch(() => null);
      return { status: res.status, access: null };
    }
    const body = await res.json().catch(() => null);
    return { status: res.status, access: body && typeof body.access === 'string' ? body.access : null };
  } catch (e) {
    return { status: 0, access: null };
  }
}

async function answer() {
  // Ouverte seule (sans page autour), elle ne répond à personne.
  if (parent === window) return;
  const request = new URLSearchParams(location.hash.slice(1));
  const origin = parentOrigin(request.get('from'));
  const id = request.get('id');
  const base = request.get('base');
  if (!origin || !id || !base) return;
  const { status, access } = await readSharing(base);
  parent.postMessage({ id, status, access }, origin);
}
answer();
