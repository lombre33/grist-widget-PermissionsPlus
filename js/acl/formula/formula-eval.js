// Évaluation d'un arbre de formule d'accès, au plus près de Grist (app/common/PredicateFormula.ts,
// compilePredicateFormula, variante « acl ») : mêmes opérateurs, mêmes constantes OWNER, EDITOR, VIEWER,
// mêmes noms (user, rec, newRec), même erreur NEED_ROW_DATA quand la ligne manque.

const GRIST_CONSTANTS = { EDITOR: 'editors', OWNER: 'owners', VIEWER: 'viewers' };
const VALID_NAMES = ['newRec', 'rec', 'user'];

class NeedRowData extends Error {
  constructor(name) {
    super(`Missing row data '${name}'`);
    this.code = 'NEED_ROW_DATA';
  }
}

// Une règle qui lit la ligne là où il n'y en a pas lève cette erreur à chaque évaluation, des dizaines de milliers de fois pour un document chargé : construire une `Error`
// capture la pile d'appels, ce qui coûtait à lui seul plus des deux tiers de la relecture. Elle ne porte rien d'autre que son nom (`rec` ou `newRec`) : on la construit une fois par nom.
const missingRow = new Map();
function needRowData(name) {
  if (!missingRow.has(name)) missingRow.set(name, new NeedRowData(name));
  return missingRow.get(name);
}

// Valeur d'une cellule telle que Grist la donne au moteur des règles (decodeObject) : une liste de
// choix ['L', …] devient un tableau, une date ['d', n] son nombre ; le reste est rendu tel quel.
export function decodeCell(value) {
  if (!Array.isArray(value) || !value.length || typeof value[0] !== 'string') return value;
  switch (value[0]) {
    case 'L':
      return value.slice(1).map(decodeCell);
    case 'd':
    case 'D':
      return value[1];
    case 'R':
      return value[2];
    case 'r':
      return value[2] || [];
    case 'O':
      return value[1];
    case 'E':
    case 'P':
    case 'C':
    case 'U':
      return null;
    default:
      return value;
  }
}

// Une fiche : la ligne d'une table vue comme Grist la donne (rec, ou l'attribut d'une personne).
export class RowView {
  constructor(values) {
    this.values = values || {};
  }
  get(colId) {
    return Object.prototype.hasOwnProperty.call(this.values, colId) ? this.values[colId] : undefined;
  }
}
// Des lignes de Grist ({ id, … colonnes }) prêtes pour le simulateur : [{ id, view }].
export const rowViews = rows => rows.map(row => ({ id: row.id, view: new RowView(row) }));
export const EMPTY_ROW = new RowView({});
EMPTY_ROW.get = () => null; // EmptyRecordView de Grist : toute colonne vaut null.

class Callable {
  constructor(fn) {
    this.fn = fn;
  }
}

function stringMethod(value, attr) {
  if (attr === 'lower') return new Callable(() => value.toLowerCase());
  if (attr === 'upper') return new Callable(() => value.toUpperCase());
  return undefined;
}

function includes(haystack, needle) {
  if (Array.isArray(haystack)) return haystack.includes(needle);
  if (typeof haystack === 'string' && typeof needle === 'string') return haystack.includes(needle);
  return false;
}

function describe(node) {
  if (node[0] === 'Name') return node[1];
  if (node[0] === 'Attr') return `${describe(node[1])}.${node[2]}`;
  return 'value';
}

function getAttr(value, attr, valueNode) {
  if (value === null || value === undefined) {
    if (valueNode[0] === 'Name' && (valueNode[1] === 'rec' || valueNode[1] === 'newRec')) throw needRowData(valueNode[1]);
    throw new Error(`No value for '${describe(valueNode)}'`);
  }
  if (typeof value.get === 'function') return decodeCell(value.get(attr));
  if (typeof value === 'string') return stringMethod(value, attr);
  if (typeof value === 'object' && !Array.isArray(value) && Object.prototype.hasOwnProperty.call(value, attr)) return value[attr];
  return undefined;
}

const BINARY = {
  Add: (a, b) => a + b,
  Sub: (a, b) => a - b,
  Mult: (a, b) => a * b,
  Div: (a, b) => a / b,
  Mod: (a, b) => a % b,
  Eq: (a, b) => a === b,
  NotEq: (a, b) => a !== b,
  Lt: (a, b) => a < b,
  LtE: (a, b) => a <= b,
  Gt: (a, b) => a > b,
  GtE: (a, b) => a >= b,
  Is: (a, b) => a === b,
  IsNot: (a, b) => a !== b,
  In: (a, b) => includes(b, a),
  NotIn: (a, b) => !includes(b, a),
};

// « et » : la première partie fausse décide, comme `every`. Mais Grist lève NEED_ROW_DATA dès qu'une partie lit `rec` sans ligne, avant de regarder les suivantes :
// `rec.Statut == "Secret" and user.Access != OWNER` paraît alors dépendre des lignes même pour un propriétaire, alors qu'une partie qui ne lit pas la ligne (`user.Access != OWNER`, fausse pour lui)
// tranche pour toutes les lignes : la règle ne le touche pas (mesuré : il lit ses 3 lignes sur 3). On poursuit donc la lecture ; si rien ne tranche, la dépendance aux lignes se lève à la fin.
// « ou » garde l'ordre de Grist à dessein : une partie vraie après `rec` ferait « refusé » pour toute la table alors que Grist la dit « selon les lignes », et la page serait cachée à tort
// (mesuré : test/reel/ses-lignes.test.mjs).
function allOf(parts) {
  return input => {
    let needsRow = null;
    for (const part of parts) {
      let value;
      try {
        value = part(input);
      } catch (e) {
        if (needsRow) continue; // la ligne décide déjà : une autre erreur derrière ne change pas cela
        if (e && e.code === 'NEED_ROW_DATA') {
          needsRow = e;
          continue;
        }
        throw e;
      }
      if (!value) return false;
    }
    if (needsRow) throw needsRow;
    return true;
  };
}

function compileNode(node) {
  const args = node.slice(1);
  const type = node[0];
  if (type === 'And') return allOf(args.map(compileNode));
  if (type === 'Or') {
    const parts = args.map(compileNode);
    return input => parts.some(p => p(input));
  }
  if (BINARY[type]) {
    const [a, b] = args.map(compileNode);
    return input => BINARY[type](a(input), b(input));
  }
  if (type === 'Not') {
    const operand = compileNode(args[0]);
    return input => !operand(input);
  }
  if (type === 'List') {
    const parts = args.map(compileNode);
    return input => parts.map(p => p(input));
  }
  if (type === 'Const') {
    const v = node[1];
    return () => v;
  }
  if (type === 'Comment') return compileNode(args[0]);
  if (type === 'Name') {
    const name = node[1];
    if (GRIST_CONSTANTS[name]) {
      const v = GRIST_CONSTANTS[name];
      return () => v;
    }
    if (!VALID_NAMES.includes(name)) throw new Error(`Unknown variable '${name}'`);
    return input => input[name];
  }
  if (type === 'Attr') {
    const base = compileNode(args[0]);
    return input => getAttr(base(input), node[2], args[0]);
  }
  if (type === 'Call') {
    const parts = args.map(compileNode);
    return input => {
      const [fn, ...rest] = parts.map(p => p(input));
      if (!(fn instanceof Callable)) throw new Error(`Not a function: '${describe(args[0])}'`);
      return fn.fn(...rest);
    };
  }
  throw new Error(`Unknown node type '${type}'`);
}

// Rend une fonction (input) => booléen. Un arbre absent (formule vide) vaut « toujours ».
export function compileFormula(tree) {
  if (!tree) return () => true;
  const fn = compileNode(tree);
  return input => Boolean(fn(input));
}
