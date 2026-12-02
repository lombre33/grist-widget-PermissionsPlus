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

export function serve(root) {
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    try {
      const file = join(root, path.endsWith('/') ? `${path}index.html` : path);
      let body = await readFile(file);
      // Le Grist d'essai est en http sur cette machine : la page de lecture du partage n'appelle que https, on ajoute pour l'essai son origine (et rien d'autre) à sa politique.
      if (path === '/partage/index.html' && process.env.GRIST_URL)
        body = Buffer.from(
          body.toString('utf8').replace('connect-src https:;', `connect-src https: ${new URL(process.env.GRIST_URL).origin};`),
        );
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
