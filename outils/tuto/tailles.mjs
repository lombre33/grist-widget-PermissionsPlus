// Remet à jour, dans les six pages de tutoriel, la taille dite de chaque animation (`data-size` et le texte du lien direct) d'après le fichier GIF qui est là.
// À lancer après outils/tuto/captures.mjs (les GIF changent de poids à chaque prise) : node outils/tuto/tailles.mjs
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';

const racine = new URL('../../', import.meta.url).pathname.replace(/\/$/, '');
const dits = { fr: bytes => `${(bytes / 1048576).toFixed(1).replace('.', ',')} Mo`, en: bytes => `${(bytes / 1048576).toFixed(1)} MB` };
let changes = 0;
for (const [lang, dir] of [
  ['fr', 'tuto'],
  ['en', 'tuto/en'],
]) {
  for (const name of readdirSync(join(racine, dir)).filter(n => n.endsWith('.html'))) {
    const file = join(racine, dir, name);
    const html = readFileSync(file, 'utf8');
    const out = html.replace(/<figure class="anim" data-gif="([^"]+)" data-size="[^"]*">([\s\S]*?)<\/figure>/g, (all, gif, inner) => {
      const dit = dits[lang](statSync(join(racine, dir, posix.normalize(gif))).size);
      const fixed = inner.replace(/(<a href="[^"]+\.gif">[^<(]*)\([^)]*\)(<\/a>)/, `$1(${dit})$2`);
      return `<figure class="anim" data-gif="${gif}" data-size="${dit}">${fixed}</figure>`;
    });
    if (out !== html) {
      writeFileSync(file, out);
      changes++;
      console.log(`${dir}/${name} : tailles mises à jour`);
    }
  }
}
console.log(changes ? `${changes} page(s) modifiée(s).` : 'Les tailles dites sont déjà exactes.');
