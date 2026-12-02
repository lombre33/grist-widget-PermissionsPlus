// Une condition en code, colorée comme dans Grist : mots-clés en gras, propriétés en bleu penché, textes en vert.
import { h } from '../../kit/js/dom.js';

// Un groupe par sorte de mot, dans l'ordre : texte, mot-clé, propriété (après un point), constante de rôle, champ (`$nom`) ; le dernier groupe prend tout le reste.
const TOKEN =
  /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\b(and|or|not|in|is|None|True|False)\b|\.([A-Za-z_]\w*)|\b(OWNER|EDITOR|VIEWER)\b|(\$[A-Za-z_]\w*)|([\s\S])/g;
const CLASS_OF = ['tk-str', 'tk-kw', 'tk-attr', 'tk-const', 'tk-attr'];
const AFTER_DOT = 2;

export function highlight(formula) {
  const out = [];
  let plain = '';
  const flush = () => {
    if (plain) out.push(plain);
    plain = '';
  };
  for (const match of String(formula).matchAll(TOKEN)) {
    const group = match.slice(1, 6).findIndex(Boolean);
    if (group < 0) {
      plain += match[0];
      continue;
    }
    flush();
    if (group === AFTER_DOT) out.push('.');
    out.push(h('span', { class: CLASS_OF[group] }, match[group + 1]));
  }
  flush();
  return out;
}
