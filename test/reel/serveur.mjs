// Un petit serveur de fichiers pour le dossier du widget (comme GitHub Pages, sans rien d'autre) : les essais du navigateur l'ouvrent
// dans Grist par son adresse.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const TEST_ORIGIN_FILES = ['/partage/index.html', '/partage/sonde.js', '/js/app/actions/public-probe.js'];

// Avec PP_PAQUET=<dossier>, on sert ce dossier (le paquet construit par outils/paquet/construire.mjs) à la place du dépôt : les mêmes essais disent alors si le widget marche depuis le paquet seul.
// Seules les sondes des essais (`/test/…`, qui ne sont pas le widget) restent lues dans le dépôt.
export function serve(depot) {
  const paquet = process.env.PP_PAQUET;
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    try {
      const root = paquet && !path.startsWith('/test/') ? paquet : depot;
      const file = join(root, path.endsWith('/') ? `${path}index.html` : path);
      let body = await readFile(file);
      // Le Grist d'essai est en http sur cette machine : il n'est pas dans la liste des serveurs que la page de lecture du partage interroge. On y ajoute pour l'essai son origine (et rien
      // d'autre), aux trois endroits où la liste est écrite (la politique de la page, la page elle-même, le widget) : les fichiers du dépôt ne changent pas.
      if (process.env.GRIST_URL && TEST_ORIGIN_FILES.includes(path)) {
        const origin = new URL(process.env.GRIST_URL).origin;
        const text = body.toString('utf8');
        body = Buffer.from(
          path === '/partage/index.html'
            ? text.replace('connect-src https://grist.numerique.gouv.fr', `connect-src ${origin} https://grist.numerique.gouv.fr`)
            : text.replace('const INSTANCES = [', `const INSTANCES = [${JSON.stringify(origin)},`),
        );
      }
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
      res.end(body);
    } catch (e) {
      res.writeHead(404);
      res.end('introuvable');
    }
  });
  return new Promise(resolve =>
    server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })),
  );
}
