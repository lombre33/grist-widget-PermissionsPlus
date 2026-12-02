// Analyse d'une formule de règle d'accès Grist (un sous-ensemble de Python) en l'arbre que Grist range dans
// `aclFormulaParsed` (sandbox/grist/predicate_formula.py, TreeConverter) : [TYPE, ...arguments].
// Sert aux règles du brouillon, que Grist n'a pas encore analysées : la simulation les évalue avec le même
// arbre que Grist évaluera après l'application. Les règles déjà posées gardent l'arbre de Grist.
//
// Pris en charge, comme Grist : and, or, not ; == != < <= > >= in, not in, is, is not (sans chaîne de
// comparaisons) ; + - * / % ; listes et tuples ; attributs ; appels (lower(), upper()) ; None, True, False ;
// `$col` pour `rec.col` ; un commentaire `# …` en fin de formule.

const KEYWORDS = new Set(['and', 'or', 'not', 'in', 'is']);
const CONSTANTS = { None: null, True: true, False: false };
const COMPARE = { '==': 'Eq', '!=': 'NotEq', '<': 'Lt', '<=': 'LtE', '>': 'Gt', '>=': 'GtE' };
const ARITH = { '+': 'Add', '-': 'Sub', '*': 'Mult', '/': 'Div', '%': 'Mod' };

export class FormulaError extends Error {
  constructor(message, pos) {
    super(message);
    this.pos = pos;
    this.code = 'FORMULA';
  }
}

function readString(src, i) {
  const quote = src[i];
  let out = '';
  let j = i + 1;
  while (j < src.length && src[j] !== quote) {
    if (src[j] === '\\' && j + 1 < src.length) {
      const next = src[j + 1];
      out += next === 'n' ? '\n' : next === 't' ? '\t' : next;
      j += 2;
    } else {
      out += src[j++];
    }
  }
  if (j >= src.length) throw new FormulaError('Chaîne non fermée', i);
  return { value: out, end: j + 1 };
}

// Découpe la formule en jetons : { t: 'name'|'num'|'str'|'op'|'kw', v, pos }. Rend aussi le commentaire.
export function tokenize(src) {
  const tokens = [];
  let comment = null;
  let i = 0;
  while (i < src.length) {
    const char = src[i];
    if (/\s/.test(char)) {
      i++;
      continue;
    }
    if (char === '#') {
      comment = src.slice(i + 1).trim();
      break;
    }
    if (char === '"' || char === "'") {
      const { value, end } = readString(src, i);
      tokens.push({ t: 'str', v: value, pos: i });
      i = end;
      continue;
    }
    const num = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
    if (num) {
      tokens.push({ t: 'num', v: Number(num[0]), pos: i });
      i += num[0].length;
      continue;
    }
    const name = /^[\p{L}_][\p{L}\p{N}_]*/u.exec(src.slice(i));
    if (name) {
      const v = name[0];
      tokens.push({ t: KEYWORDS.has(v) ? 'kw' : 'name', v, pos: i });
      i += v.length;
      continue;
    }
    const op = /^(==|!=|<=|>=|[<>()[\],.$+\-*/%])/.exec(src.slice(i));
    if (!op) throw new FormulaError(`Caractère inattendu « ${char} »`, i);
    tokens.push({ t: 'op', v: op[0], pos: i });
    i += op[0].length;
  }
  return { tokens, comment };
}

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.i = 0;
  }
  peek(offset = 0) {
    return this.tokens[this.i + offset];
  }
  is(t, v, offset = 0) {
    const tok = this.peek(offset);
    return Boolean(tok && tok.t === t && (v === undefined || tok.v === v));
  }
  take(t, v) {
    if (!this.is(t, v)) {
      const tok = this.peek();
      throw new FormulaError(tok ? `« ${tok.v} » inattendu` : 'Formule incomplète', tok ? tok.pos : -1);
    }
    return this.tokens[this.i++];
  }
  done() {
    return this.i >= this.tokens.length;
  }

  expr() {
    return this.boolOp('or', 'Or', () => this.boolOp('and', 'And', () => this.notExpr()));
  }
  boolOp(word, type, next) {
    const first = next();
    if (!this.is('kw', word)) return first;
    const values = [first];
    while (this.is('kw', word)) {
      this.i++;
      values.push(next());
    }
    return [type, ...values];
  }
  notExpr() {
    if (this.is('kw', 'not')) {
      this.i++;
      return ['Not', this.notExpr()];
    }
    return this.comparison();
  }
  compareOp() {
    const tok = this.peek();
    if (!tok) return null;
    if (tok.t === 'op' && COMPARE[tok.v]) {
      this.i++;
      return COMPARE[tok.v];
    }
    if (tok.t === 'kw' && tok.v === 'in') {
      this.i++;
      return 'In';
    }
    if (tok.t === 'kw' && tok.v === 'not' && this.is('kw', 'in', 1)) {
      this.i += 2;
      return 'NotIn';
    }
    if (tok.t === 'kw' && tok.v === 'is') {
      this.i++;
      if (this.is('kw', 'not')) {
        this.i++;
        return 'IsNot';
      }
      return 'Is';
    }
    return null;
  }
  comparison() {
    const left = this.arith();
    const op = this.compareOp();
    if (!op) return left;
    const right = this.arith();
    if (this.compareOp()) throw new FormulaError('Comparaisons enchaînées non prises en charge', this.peek(-1).pos);
    return [op, left, right];
  }
  arith() {
    let node = this.term();
    while (this.is('op', '+') || this.is('op', '-')) node = [ARITH[this.tokens[this.i++].v], node, this.term()];
    return node;
  }
  term() {
    let node = this.unary();
    while (this.is('op', '*') || this.is('op', '/') || this.is('op', '%')) node = [ARITH[this.tokens[this.i++].v], node, this.unary()];
    return node;
  }
  unary() {
    // Python lit « -3 » comme une constante négative dans les versions récentes : on fait de même pour un nombre.
    if (this.is('op', '-') && this.is('num', undefined, 1)) {
      this.i++;
      return ['Const', -this.take('num').v];
    }
    return this.postfix(this.atom());
  }
  postfix(node) {
    for (;;) {
      if (this.is('op', '.')) {
        this.i++;
        node = ['Attr', node, this.take('name').v];
        continue;
      }
      if (this.is('op', '(')) {
        this.i++;
        node = ['Call', node, ...this.items(')')];
        continue;
      }
      return node;
    }
  }
  items(close) {
    const out = [];
    while (!this.is('op', close)) {
      out.push(this.expr());
      if (!this.is('op', ',')) break;
      this.i++;
    }
    this.take('op', close);
    return out;
  }
  atom() {
    const tok = this.peek();
    if (!tok) throw new FormulaError('Formule incomplète', -1);
    if (tok.t === 'num' || tok.t === 'str') {
      this.i++;
      return ['Const', tok.v];
    }
    if (tok.t === 'name') {
      this.i++;
      return Object.prototype.hasOwnProperty.call(CONSTANTS, tok.v) ? ['Const', CONSTANTS[tok.v]] : ['Name', tok.v];
    }
    if (tok.t === 'op' && tok.v === '$') {
      this.i++;
      return ['Attr', ['Name', 'rec'], this.take('name').v];
    }
    if (tok.t === 'op' && tok.v === '(') {
      this.i++;
      const items = this.items(')');
      return items.length === 1 ? items[0] : ['List', ...items];
    }
    if (tok.t === 'op' && tok.v === '[') {
      this.i++;
      return ['List', ...this.items(']')];
    }
    throw new FormulaError(`« ${tok.v} » inattendu`, tok.pos);
  }
}

// Rend l'arbre de la formule, ou null pour une formule vide (qui vaut « tout le monde » pour Grist).
// Lève FormulaError sur une formule que Grist refuserait.
export function parseFormula(text) {
  const src = String(text || '');
  const { tokens, comment } = tokenize(src);
  if (!tokens.length) return null;
  const parser = new Parser(tokens);
  const tree = parser.expr();
  if (!parser.done()) {
    const tok = parser.peek();
    throw new FormulaError(`« ${tok.v} » inattendu`, tok.pos);
  }
  return comment ? ['Comment', tree, comment] : tree;
}

// Noms de colonnes lus par `rec.` ou `newRec.` (et `$`), comme getRecColIds de Grist.
export function recColumns(tree) {
  const out = new Set();
  const walk = node => {
    if (!Array.isArray(node)) return;
    if (node[0] === 'Attr' && Array.isArray(node[1]) && node[1][0] === 'Name' && (node[1][1] === 'rec' || node[1][1] === 'newRec')) {
      out.add(String(node[2]));
    }
    node.forEach(walk);
  };
  walk(tree);
  return [...out];
}

// Écrit une valeur comme une constante Python que Grist relira à l'identique.
export function pyLiteral(value) {
  if (value === null || value === undefined) return 'None';
  if (value === true) return 'True';
  if (value === false) return 'False';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return JSON.stringify(String(value));
}
