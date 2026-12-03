// Ce que la formule d'une colonne lit : quelles colonnes de quelles tables (les siennes, celles qu'elle va chercher par `Table.lookupOne(…)`, `Table.lookupRecords(…)`, `Table.all`,
// `$Reference.Colonne`…). On lit le texte, sans l'exécuter : on suit les noms de table, `$Colonne`, les références (leur type dit vers quelle table elles vont) et les variables
// qu'une ligne nomme (`x = Table.lookupOne(…)`, `for r in Table.lookupRecords(…)`). Ce qu'on ne sait pas suivre (une fonction à soi, une `lambda`) se lit au plus large : tout
// `.Nom` qui est une colonne d'une table nommée par la formule compte, mais « sans certitude ».
import { OPENERS, pairsOf, tokenize } from './python-tokens.js';

const SCALAR = { kind: 'scalar' };
const record = tableId => ({ kind: 'record', tableId });
const recordset = tableId => ({ kind: 'recordset', tableId });
const LOOKUPS = { lookupOne: record, lookupRecords: recordset };
const SORTS = ['order_by', 'sort_by'];

const isOp = (token, ...values) => Boolean(token) && token.k === 'op' && values.includes(token.v);
const isOpener = token => Boolean(token) && token.k === 'op' && OPENERS.includes(token.v);
const isName = (token, value) => Boolean(token) && token.k === 'name' && token.v === value;

class Reader {
  // `ctx` : { tableId, columnsOf(tableId) } ; `columnsOf` rend la table des colonnes { colId → type } d'une table, ou null si elle n'existe pas.
  constructor(tokens, ctx) {
    this.tokens = tokens;
    this.ctx = ctx;
    this.pair = pairsOf(tokens);
    this.vars = new Map();
    this.reads = new Map();
    this.loose = new Set();
    this.recording = false;
  }

  columns(tableId) {
    return this.ctx.columnsOf(tableId);
  }

  typeOfColumn(tableId, colId) {
    const type = (this.columns(tableId) || new Map()).get(colId) || '';
    const [kind, target] = type.split(':');
    if (!target || !this.columns(target)) return SCALAR;
    return kind === 'Ref' ? record(target) : kind === 'RefList' ? recordset(target) : SCALAR;
  }

  read(tableId, colId, { own = false, sure = true } = {}) {
    if (!this.recording) return;
    const key = `${tableId}|${colId === null ? '' : colId}`;
    const before = this.reads.get(key);
    this.reads.set(key, { tableId, colId, own: (!before || before.own) && own, sure: sure || Boolean(before && before.sure) });
  }

  // Les arguments nommés d'un `lookupOne(Nom=…)` sont des colonnes de la table cherchée ; `order_by="-Montant"` en nomme aussi.
  readLookup(tableId, call) {
    const end = this.pair.get(call);
    for (let j = call + 1; j < end; j++) {
      const token = this.tokens[j];
      if (isOpener(token)) j = this.pair.get(j);
      else if (token.k === 'name' && isOp(this.tokens[j + 1], '=') && isOp(this.tokens[j - 1], '(', ',')) {
        if (SORTS.includes(token.v)) this.readSortColumns(tableId, j + 2, end);
        else this.read(tableId, token.v);
      }
    }
  }

  readSortColumns(tableId, from, end) {
    let depth = 0;
    for (let j = from; j < end; j++) {
      const token = this.tokens[j];
      if (isOp(token, ',') && depth === 0) return;
      if (isOpener(token)) depth++;
      else if (isOp(token, ')', ']', '}')) depth--;
      else if (token.k === 'str') this.read(tableId, token.v.replace(/^-/, ''));
    }
  }

  // Un pas de la chaîne `.nom` ou `.nom(…)` : ce qu'il lit et ce qu'on a ensuite en main.
  step(type, name, call) {
    const { tableId } = type;
    if (type.kind === 'table') {
      if (name === 'all') return recordset(tableId);
      return LOOKUPS[name] && call >= 0 ? (this.readLookup(tableId, call), LOOKUPS[name](tableId)) : SCALAR;
    }
    if (type.kind === 'finder') return record(tableId);
    if (!(this.columns(tableId) || new Map()).has(name))
      return type.kind === 'recordset' && name === 'find' ? { kind: 'finder', tableId } : SCALAR;
    this.read(tableId, name);
    return type.kind === 'record' ? this.typeOfColumn(tableId, name) : SCALAR;
  }

  // Suit `.a.b(…)[0].c` à partir de `at` ; rend le type en main et la place où la chaîne s'arrête.
  chain(at, type) {
    let i = at;
    let current = type;
    while (current.kind !== 'scalar') {
      const token = this.tokens[i];
      if (isOp(token, '.') && this.tokens[i + 1] && this.tokens[i + 1].k === 'name') {
        const call = isOp(this.tokens[i + 2], '(') ? i + 2 : -1;
        current = this.step(current, this.tokens[i + 1].v, call);
        i = call >= 0 ? this.pair.get(call) + 1 : i + 2;
      } else if (isOp(token, '[') && current.kind === 'recordset') {
        const close = this.pair.get(i);
        const slice = this.tokens.slice(i, close).some(t => isOp(t, ':'));
        current = slice ? current : record(current.tableId);
        i = close + 1;
      } else break;
    }
    return { type: current, at: i };
  }

  // Le début d'une chaîne : `$Colonne`, `rec.Colonne`, un nom de table, une variable. Rend { type, at } ou null.
  start(i) {
    const token = this.tokens[i];
    const next = this.tokens[i + 1];
    const own = (colId, at) => {
      if (colId === 'id') return { type: SCALAR, at };
      this.read(this.ctx.tableId, colId, { own: true });
      return { type: this.typeOfColumn(this.ctx.tableId, colId), at };
    };
    if (token.k === 'dollar') return own(token.v, i + 1);
    if (token.k !== 'name' || isOp(next, '=')) return null;
    if (token.v === 'rec' && isOp(next, '.') && this.tokens[i + 2] && this.tokens[i + 2].k === 'name')
      return own(this.tokens[i + 2].v, i + 3);
    if (token.v === 'rec') {
      for (const colId of this.columns(this.ctx.tableId) ? this.columns(this.ctx.tableId).keys() : [])
        this.read(this.ctx.tableId, colId, { own: true, sure: false });
      return null;
    }
    if (this.vars.has(token.v)) return { type: this.vars.get(token.v), at: i + 1 };
    if (this.columns(token.v)) {
      this.read(token.v, null);
      return { type: { kind: 'table', tableId: token.v }, at: i + 1 };
    }
    for (let j = i + 1; isOp(this.tokens[j], '.') && this.tokens[j + 1] && this.tokens[j + 1].k === 'name'; j += 2)
      this.loose.add(this.tokens[j + 1].v);
    return null;
  }

  // Les variables que les lignes nomment : `x = …` en début de ligne, `for x in …`. Plusieurs tours : une variable peut en servir une autre.
  bind() {
    for (let round = 0; round < 3; round++) {
      this.tokens.forEach((token, i) => {
        const startsLine = i === 0 || this.tokens[i - 1].k === 'nl' || isOp(this.tokens[i - 1], ';');
        if (token.k === 'name' && isOp(this.tokens[i + 1], '=') && startsLine) this.bindTo(token.v, i + 2, x => x);
        if (isName(token, 'for') && this.tokens[i + 1] && this.tokens[i + 1].k === 'name' && isName(this.tokens[i + 2], 'in'))
          this.bindTo(this.tokens[i + 1].v, i + 3, t => (t.kind === 'recordset' ? record(t.tableId) : SCALAR));
      });
    }
  }

  bindTo(name, i, shape) {
    const begun = this.tokens[i] && this.start(i);
    if (!begun) return;
    const { type } = this.chain(begun.at, begun.type);
    const bound = shape(type);
    if (bound.kind !== 'scalar') this.vars.set(name, bound);
  }

  // Ce qu'on n'a pas su suivre : un `.Nom` qui est une colonne d'une table que la formule va chercher compte, sans certitude.
  readLoose() {
    const tables = new Set([...this.reads.values()].filter(r => r.tableId !== this.ctx.tableId).map(r => r.tableId));
    for (const tableId of tables)
      for (const name of this.loose) if ((this.columns(tableId) || new Map()).has(name)) this.read(tableId, name, { sure: false });
  }

  run() {
    this.bind();
    this.recording = true;
    this.tokens.forEach((token, i) => {
      if (isOp(this.tokens[i - 1], '.') || !['dollar', 'name'].includes(token.k)) return;
      const begun = this.start(i);
      if (begun) this.chain(begun.at, begun.type);
    });
    this.readLoose();
    return [...this.reads.values()];
  }
}

// Les lectures de la formule `text` d'une colonne de la table `tableId` : [{ tableId, colId, own, sure }] ; `colId` est null quand la formule touche la table sans nommer de colonne
// (`len(Table.all)`) ; `own` : la colonne de la ligne même (`$Colonne`) ; `sure` : faux quand on a seulement reconnu un nom de colonne.
export function readFormula(text, { tableId, columnsOf }) {
  return new Reader(tokenize(String(text || '')), { tableId, columnsOf }).run();
}
