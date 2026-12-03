// Découpe la formule d'une colonne (du Python) en morceaux : noms, `$Colonne`, textes, nombres, signes et fins de ligne (seulement hors parenthèses).
// Rien n'est exécuté ni interprété : on ne fait que repérer ce que la formule nomme. Un token : { k: 'name' | 'dollar' | 'str' | 'num' | 'op' | 'nl', v }.
const WORD = /[\p{L}_][\p{L}\p{N}_]*/uy;
const NUMBER = /\d[\w.]*/y;
const OPERATOR = /==|!=|<=|>=|:=|->|\*\*|\/\/|[-+*/%<>=!&|^~.,:;()[\]{}@]/y;
const STRING_START = /([rRbBuUfF]{0,2})("""|'''|"|')/y;
export const OPENERS = '([{';
export const CLOSERS = ')]}';

function matchAt(pattern, src, at) {
  pattern.lastIndex = at;
  return pattern.exec(src);
}
const match = (pattern, src, at) => (matchAt(pattern, src, at) || [null])[0];

// La fin d'un texte entre guillemets (après le guillemet fermant) ; un texte simple non fermé s'arrête à la fin de la ligne.
function stringEnd(src, from, quote) {
  const triple = quote.length === 3;
  for (let i = from; i < src.length; i++) {
    if (src[i] === '\\') i++;
    else if (src.startsWith(quote, i)) return i + quote.length;
    else if (!triple && src[i] === '\n') return i;
  }
  return src.length;
}

// Les expressions d'un texte f"…{expression}…" (une accolade doublée est une accolade).
function fieldsOf(text) {
  const found = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '{') continue;
    if (text[i + 1] === '{') {
      i++;
      continue;
    }
    let depth = 1;
    let j = i + 1;
    for (; j < text.length && depth; j++) depth += text[j] === '{' ? 1 : text[j] === '}' ? -1 : 0;
    found.push(text.slice(i + 1, j - 1));
    i = j - 1;
  }
  return found;
}

// Le morceau qui commence en `at` : { token | tokens, end }, ou null quand on ne sait pas le lire (le caractère est alors sauté).
function piece(src, at) {
  const string = matchAt(STRING_START, src, at);
  if (string) {
    const [whole, prefix, quote] = string;
    const from = at + whole.length;
    const end = stringEnd(src, from, quote);
    const body = src.slice(from, Math.max(from, end - quote.length));
    const inner = /f/i.test(prefix) ? fieldsOf(body).flatMap(f => [{ k: 'op', v: '(' }, ...tokenize(f), { k: 'op', v: ')' }]) : [];
    return { tokens: [{ k: 'str', v: body }, ...inner], end };
  }
  if (src[at] === '$') {
    const name = match(WORD, src, at + 1);
    return name ? { tokens: [{ k: 'dollar', v: name }], end: at + 1 + name.length } : null;
  }
  const word = match(WORD, src, at);
  if (word) return { tokens: [{ k: 'name', v: word }], end: at + word.length };
  const num = match(NUMBER, src, at);
  if (num) return { tokens: [{ k: 'num', v: num }], end: at + num.length };
  const op = match(OPERATOR, src, at);
  return op ? { tokens: [{ k: 'op', v: op }], end: at + op.length } : null;
}

export function tokenize(src) {
  const tokens = [];
  let depth = 0;
  let at = 0;
  while (at < src.length) {
    if (/\s/.test(src[at])) {
      if (src[at] === '\n' && depth === 0 && tokens.length && tokens[tokens.length - 1].k !== 'nl') tokens.push({ k: 'nl', v: '\n' });
      at++;
    } else if (src[at] === '#') {
      while (at < src.length && src[at] !== '\n') at++;
    } else {
      const found = piece(src, at);
      if (!found) {
        at++;
        continue;
      }
      for (const token of found.tokens) {
        if (token.k === 'op') depth = Math.max(0, depth + (OPENERS.includes(token.v) ? 1 : CLOSERS.includes(token.v) ? -1 : 0));
        tokens.push(token);
      }
      at = found.end;
    }
  }
  return tokens;
}

// Pour chaque parenthèse, crochet ou accolade ouvrante, la place de celle qui la ferme.
export function pairsOf(tokens) {
  const pair = new Map();
  const open = [];
  tokens.forEach((t, i) => {
    if (t.k !== 'op') return;
    if (OPENERS.includes(t.v)) open.push(i);
    else if (CLOSERS.includes(t.v) && open.length) pair.set(open.pop(), i);
  });
  for (const left of open) pair.set(left, tokens.length); // non fermée : va jusqu'à la fin
  return pair;
}
