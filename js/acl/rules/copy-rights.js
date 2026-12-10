// « Donner à B les mêmes droits que A » : les règles qui visent A (un groupe, par exemple) sont copiées pour B, au brouillon. Rien n'est remplacé : B garde ses règles, les copies s'ajoutent.
// Aucun DOM, aucun document ici : des fonctions sur le modèle des règles (model.js), essayables sans navigateur (test/copie-droits.test.mjs).
//
// Une règle est copiée quand sa partie « qui » est exactement A (la partie « condition sur la ligne », s'il y en a une, est gardée telle quelle). Elle est posée juste après sa règle source :
// elle garde ainsi la même place par rapport aux règles plus larges (celles des éditeurs, du document), comme pour A. Une règle qui parle de A dans une formule écrite à la main, que le
// widget ne sait pas relire, n'est pas copiée : elle est rendue à part, pour être dite.
import { pyLiteral } from '../formula/formula-parse.js';
import { splitWho } from '../words/rules-who.js';
import { audienceFormula } from './draft.js';
import { sameAudience } from './document-rights.js';

const isLive = rule => !rule.disabled && Boolean(rule.aclFormula || rule.permissionsText);

// La formule d'une règle de A, réécrite pour B : seule la partie « qui » change, la condition sur la ligne reste. null quand la formule n'a pas la forme que le widget sait réécrire.
function rewritten(formula, whoA, whoB) {
  if (formula === whoA) return whoB;
  const joined = `(${whoA}) and `;
  return formula.startsWith(joined) ? `(${whoB}) and ${formula.slice(joined.length)}` : null;
}

// Une formule écrite à la main parle-t-elle de ce public ? Sert seulement à dire une règle qu'on ne copie pas, jamais à en copier une.
export function mentions(formula, audience, people) {
  const text = String(formula || '');
  if (!text) return false;
  switch (audience.kind) {
    case 'group': {
      if (!people || !text.includes(`user.${people.attrName}`)) return false;
      if (people.groupsType === 'Ref' || people.groupsType === 'RefList')
        return new RegExp(`(^|[^\\w.])${Number(audience.value)}($|[^\\w.])`).test(text);
      const literal = String(audience.value);
      return text.includes(pyLiteral(literal)) || text.includes(`'${literal}'`) || text.includes(`"${literal}"`);
    }
    case 'role':
      return text.includes(audience.value === 'editors' ? 'EDITOR' : 'VIEWER');
    case 'email':
      return text.toLowerCase().includes(String(audience.value).toLowerCase());
    default:
      return false;
  }
}

const sourceId = rule => (rule.id !== null && rule.id !== undefined ? rule.id : rule.rawId);

// Le plan d'une copie de A vers B, d'après le modèle voulu (celui du document avec le brouillon) :
//  - copies : les règles à ajouter ({ tableId, colIds, source, rule }) ; `rule` est une règle brute pour `draft.rules` (avec `afterId`, la règle source) ;
//  - same : les règles de A que B a déjà à l'identique (même formule, mêmes droits, même liste) ;
//  - unread : les règles qui parlent de A sans que le widget sache les relire ;
//  - own : par table, combien de règles B a déjà (elles restent), pour le dire ;
//  - sameCount : les règles de B qui existent déjà et qu'une copie ne touche pas.
// Rend null quand A ou B ne s'écrit pas en règle, ou quand c'est le même public.
export function copyRules(model, { from, to, people, memo, ignoreMemos = [] }) {
  const whoA = audienceFormula(from, people);
  const whoB = audienceFormula(to, people);
  if (!whoA || !whoB || sameAudience(from, to)) return null;
  const out = { copies: [], same: [], unread: [], own: new Map() };
  for (const res of model.resources) {
    if (res.tableId === '*SPECIAL') continue;
    for (const rule of res.rules.filter(isLive)) {
      if (ignoreMemos.includes(rule.memo)) continue;
      const split = splitWho(rule.aclFormula, people);
      const at = { tableId: res.tableId, colIds: res.colIds, source: rule };
      if (split.audience && sameAudience(split.audience, to)) out.own.set(res.tableId, (out.own.get(res.tableId) || 0) + 1);
      if (!split.audience || !sameAudience(split.audience, from)) {
        if (!split.audience && mentions(rule.aclFormula, from, people)) out.unread.push(at);
        continue;
      }
      const formula = rewritten(rule.aclFormula, split.who, whoB);
      if (formula === null) {
        out.unread.push(at);
        continue;
      }
      if (res.rules.some(r => isLive(r) && r.aclFormula === formula && r.permissionsText === rule.permissionsText)) {
        out.same.push(at);
        continue;
      }
      const copy = {
        tableId: res.tableId,
        colIds: res.colIds,
        aclFormula: formula,
        permissionsText: rule.permissionsText,
        memo,
        afterId: sourceId(rule),
      };
      out.copies.push({ ...at, rule: copy });
    }
  }
  return out;
}
