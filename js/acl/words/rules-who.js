// Dire « qui » dans une règle écrite avec les publics du widget : reconnaître l'audience (rôle, groupe, adresse, tout le monde) dans la formule d'une règle, et la formule d'une audience.
// Sert au panneau « Règles d'accès » (rules-view.js) et aux pastilles (rules-applied.js).
import { audienceFormula } from '../rules/draft.js';
import { unwrapNot } from '../rules/only.js';

const OWNER_FORMULA = 'user.Access == OWNER';

// Les publics qu'on sait reconnaître dans une formule (ceux que le widget écrit, plus les rôles).
function candidates(people) {
  const list = [{ kind: 'all' }, { kind: 'anon' }, { kind: 'role', value: 'editors' }, { kind: 'role', value: 'viewers' }];
  if (people) {
    list.push({ kind: 'outsider' });
    for (const g of people.groups || []) list.push({ kind: 'group', value: g.value }, { kind: 'notgroup', value: g.value });
  }
  return list;
}

const groupLabel = (value, people) =>
  (((people && people.groups) || []).find(g => String(g.value) === String(value)) || { label: String(value) }).label;

// Le nom court d'un public, pour la colonne « Qui ».
function whoLabel(audience, people) {
  switch (audience.kind) {
    case 'all':
      return 'Tout le monde';
    case 'anon':
      return 'Visiteurs';
    case 'outsider':
      return 'Connectés inconnus';
    case 'role':
      return audience.value === 'editors' ? 'Éditeurs' : 'Lecteurs';
    case 'owner':
      return 'Propriétaires';
    case 'group':
      return `Groupe ${groupLabel(audience.value, people)}`;
    case 'notgroup':
      return `Sauf le groupe ${groupLabel(audience.value, people)}`;
    case 'email':
      return audience.value;
    default:
      return '?';
  }
}

// Ce qui suit le « qui » dans une formule du widget : '' (rien), la condition entre parenthèses, ou le contraire d'une condition (`not (…)`, voir only.js) ; null sinon.
const tail = (formula, who) => {
  if (formula === who) return '';
  const open = `(${who}) and (`;
  if (formula.startsWith(open) && formula.endsWith(')')) return formula.slice(open.length, -1);
  const joined = `(${who}) and `;
  return formula.startsWith(joined) && unwrapNot(formula.slice(joined.length)) !== null ? formula.slice(joined.length) : null;
};
const EMAIL = /^\(?user\.Access != OWNER and user\.Email\.lower\(\) == ("(?:[^"\\]|\\.)*")/;

// Sépare la formule d'une règle en « qui » (un public reconnu) et « condition » (le reste, sur la ligne).
// Rend { audience, label, cond, who } : `who` est la formule du public seul ('' si la formule n'est pas reconnue).
export function splitWho(formula, people) {
  const formulaText = String(formula || '').trim();
  if (!formulaText) return { audience: null, label: 'Tout le monde', cond: '', who: '' };
  if (formulaText === OWNER_FORMULA) return { audience: { kind: 'owner' }, label: 'Propriétaires', cond: '', who: formulaText };
  for (const audience of candidates(people)) {
    const who = audienceFormula(audience, people);
    const rest = who ? tail(formulaText, who) : null;
    if (rest !== null) return { audience, label: whoLabel(audience, people), cond: rest, who };
  }
  return splitEmail(formulaText, people) || { audience: null, label: 'Selon la formule', cond: formulaText, who: '' };
}

// Ce qui suit l'adresse en tête d'une formule : '' (rien), la condition sur la ligne, ou null si la formule n'a pas la forme que le widget écrit.
function emailCondition(formulaText, after) {
  if (!formulaText.startsWith('(')) return after === '' ? '' : null;
  if (after === ')') return '';
  if (after.startsWith(') and (') && after.endsWith(')')) return after.slice(7, -1);
  return after.startsWith(') and ') && unwrapNot(after.slice(6)) !== null ? after.slice(6) : null;
}

// Une formule qui vise une personne par son adresse : { audience, label, cond, who }, ou null.
function splitEmail(formulaText, people) {
  const m = EMAIL.exec(formulaText);
  if (!m) return null;
  const cond = emailCondition(formulaText, formulaText.slice(m[0].length));
  if (cond === null) return null;
  const audience = { kind: 'email', value: JSON.parse(m[1]) };
  return { audience, label: whoLabel(audience, people), cond, who: audienceFormula(audience, people) };
}
