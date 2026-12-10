// Analyse d'une formule de règle d'accès Grist (un sous-ensemble de Python) en l'arbre que Grist range dans
// `aclFormulaParsed` (sandbox/grist/predicate_formula.py, TreeConverter) : [TYPE, ...arguments].
// Sert aux règles du brouillon, que Grist n'a pas encore analysées : la simulation les évalue avec le même
// arbre que Grist évaluera après l'application. Les règles déjà posées gardent l'arbre de Grist.
//
// Pris en charge, comme Grist : and, or, not ; == != < <= > >= in, not in, is, is not (sans chaîne de
// comparaisons) ; + - * / % ; listes et tuples ; attributs ; appels (lower(), upper()) ; None, True, False ;
// `$col` pour `rec.col` ; un commentaire `# …` en fin de formule.
//
// Refusé comme Grist, pour que « Valider » le dise d'avance (mesuré dans Grist 1.7.23, voir test/reel/formules-refusees.test.mjs) : un nom qui n'est ni `rec`, `newRec`, `user`, `OWNER`,
// `EDITOR` ou `VIEWER` (« Unknown variable »), le signe moins devant une valeur (`-3` : « Unsupported syntax » ; `0 - 3` passe), et `$` suivi d'un nom qui ne commence pas par une lettre
// ASCII ou un tiret bas (`$État` : « SyntaxError » ; `rec.État` passe).

const KEYWORDS = new Set(['and', 'or', 'not', 'in', 'is']);
// Les seuls noms que Grist connaît dans une condition (hors `None`, `True`, `False`, lus comme des constantes).
const VARIABLES = new Set(['rec', 'newRec', 'user', 'OWNER', 'EDITOR', 'VIEWER']);
const CONSTANTS = { None: null, True: true, False: false };
const COMPARE = { '==': 'Eq', '!=': 'NotEq', '<': 'Lt', '<=': 'LtE', '>': 'Gt', '>=': 'GtE' };
const ARITH = { '+': 'Add', '-': 'Sub', '*': 'Mult', '/': 'Div', '%': 'Mod' };

class FormulaError extends Error {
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
function tokenize(src) {
  const tokens = [];
  let comment = null;
  let depth = 0; // les parenthèses et crochets ouverts : Python ne coupe une expression en lignes que dedans
  let i = 0;
  while (i < src.length) {
    const char = src[i];
    if (/\s/.test(char)) {
      // Une fin de ligne au milieu d'une expression, hors parenthèses : Grist refuse (« invalid syntax »).
      if (
        (char === '\n' || char === '\r') &&
        depth === 0 &&
        tokens.length &&
        src.slice(i).trim() !== '' &&
        !src.slice(i).trim().startsWith('#')
      )
        throw new FormulaError("Une formule tient sur une seule ligne : Grist refuse une fin de ligne au milieu d'une condition", i);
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
    if (op[0] === '(' || op[0] === '[') depth++;
    else if (op[0] === ')' || op[0] === ']') depth--;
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
    // Python lit « -3 » comme un moins appliqué à 3 (UnaryOp), que Grist ne sait pas lire : il faut écrire « 0 - 3 ».
    if (this.is('op', '-'))
      throw new FormulaError(
        "Grist n'accepte pas le signe « - » devant une valeur : pour un nombre négatif, écrivez « 0 - 3 » au lieu de « -3 »",
        this.peek().pos,
      );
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
      if (Object.prototype.hasOwnProperty.call(CONSTANTS, tok.v)) return ['Const', CONSTANTS[tok.v]];
      if (!VARIABLES.has(tok.v))
        throw new FormulaError(
          `« ${tok.v} » n'est pas connu de Grist : une condition parle de la ligne (« $Colonne » ou « rec.Colonne »), de la personne (« user… ») et de OWNER, EDITOR, VIEWER`,
          tok.pos,
        );
      return ['Name', tok.v];
    }
    if (tok.t === 'op' && tok.v === '$') {
      this.i++;
      const next = this.peek();
      // Grist ne remplace « $ » par « rec. » que devant une lettre ASCII ou un tiret bas, collés au signe : « $État » ou « $ Nom » sont des erreurs de syntaxe pour lui.
      if (next && next.t === 'name' && (next.pos !== tok.pos + 1 || !/^[A-Za-z_]/.test(next.v)))
        throw new FormulaError(`Grist ne lit pas ce « $ » devant « ${next.v} » : écrivez « rec.${next.v} »`, tok.pos);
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
  // Une formule faite d'espaces seulement : Grist la refuse (« invalid syntax »), alors qu'une formule vide veut dire « tout le monde ».
  if (!tokens.length && !comment && src !== '' && src.trim() === '')
    throw new FormulaError('La formule est vide : retirez la condition au lieu de laisser des espaces', 0);
  if (!tokens.length) return null;
  const parser = new Parser(tokens);
  const tree = parser.expr();
  if (!parser.done()) {
    const tok = parser.peek();
    throw new FormulaError(`« ${tok.v} » inattendu`, tok.pos);
  }
  return comment ? ['Comment', tree, comment] : tree;
}

// Écrit une valeur comme une constante Python que Grist relira à l'identique.
export function pyLiteral(value) {
  if (value === null || value === undefined) return 'None';
  if (value === true) return 'True';
  if (value === false) return 'False';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return JSON.stringify(String(value));
}
