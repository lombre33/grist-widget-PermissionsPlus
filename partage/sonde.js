// Lit le niveau du public d'un document Grist, comme le fait un visiteur sans compte : `GET /api/docs/{id}` sans clé ni cookie rend 200 avec `access` « viewers » ou
// « editors » quand le document est public, 403 sinon. Constaté sur un vrai Grist, y compris sur celui de la DINUM, par le dépôt GCTMT (docs/acces-constates.md), et ici
// (test/reel/partage-public.test.mjs).
// La page du widget la charge dans un cadre en bac à sable (aucune origine propre, aucun cookie) et lui envoie l'adresse de l'API du document ; elle répond l'état HTTP
// et le niveau, rien d'autre. Elle ne reçoit jamais de jeton ni de donnée du document, et n'écoute que la page qui l'a créée.
addEventListener('message', async event => {
  // Ouverte seule (sans page autour), elle ne répond à personne ; elle ne répond qu'à une demande de sa page, qui porte l'adresse de l'API du document.
  if (parent === window || event.source !== parent) return;
  const { id, base } = event.data || {};
  if (typeof base !== 'string') return;
  let status = 0;
  let access = null;
  try {
    const url = new URL(String(base));
    // Seule l'adresse d'un document est interrogée : https (http seulement sur la machine même, pour un Grist de développement : la politique de la page l'interdit ailleurs),
    // sans identifiants, finissant par /api/docs/<identifiant>.
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((url.protocol === 'https:' || (url.protocol === 'http:' && local)) && !url.username && !url.password && /\/api\/docs\/[^/]+$/.test(url.pathname) && !url.search) {
      const res = await fetch(url.href, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', headers: { Accept: 'application/json' } });
      status = res.status;
      if (res.ok) { const body = await res.json().catch(() => null); access = body && typeof body.access === 'string' ? body.access : null; }
    }
  } catch (e) { status = 0; }
  parent.postMessage({ id, status, access }, '*');
});
if (parent !== window) parent.postMessage({ ready: true }, '*');
