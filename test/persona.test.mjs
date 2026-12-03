import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addressOf,
  audienceOf,
  groupMember,
  hasRoleChoice,
  personaFromAddress,
  personaFromValue,
  personaLabel,
  personaOptions,
  personaValue,
} from '../js/app/state/persona.js';
import { EFFECTS_OF, effectState, findChoice } from '../js/app/actions/effects.js';

const people = {
  lookupColId: 'Email',
  groupsColId: 'Groupes',
  column: { colId: 'Groupes', type: 'ChoiceList' },
  groups: [
    { value: 'RH', label: 'RH' },
    { value: 'Stagiaires', label: 'Stagiaires' },
  ],
  rows: [
    { id: 1, values: { Email: 'Sam@Exemple.fr' } },
    { id: 2, values: { Email: '' } },
  ],
};

test("les types d'utilisateur de la liste, avec ou sans table de personnes", () => {
  const without = personaOptions(null).map(o => o.value);
  assert.deepEqual(without, ['all', 'anon', 'role:editors', 'role:viewers', 'email', 'owner']);
  const withPeople = personaOptions(people).map(o => o.value);
  assert.deepEqual(withPeople, [
    'all',
    'anon',
    'outsider',
    'group:RH',
    'group:Stagiaires',
    'role:editors',
    'role:viewers',
    'person:1',
    'person:2',
    'email',
    'owner',
  ]);
});

test("valeur de la liste <-> type d'utilisateur", () => {
  for (const value of ['all', 'anon', 'outsider', 'group:RH', 'role:viewers', 'person:1', 'email', 'owner']) {
    assert.equal(personaValue(personaFromValue(value, people)), value);
  }
  assert.deepEqual(personaFromValue('anon', people), { kind: 'anon', role: 'viewers' });
  assert.equal(personaFromValue('group:RH', people, { role: 'viewers' }).role, 'viewers', 'le rôle choisi est gardé');
});

test("le public des règles posées = le type d'utilisateur regardé", () => {
  assert.deepEqual(audienceOf({ kind: 'all' }, people), { kind: 'all' });
  assert.deepEqual(audienceOf({ kind: 'anon' }, people), { kind: 'anon' });
  assert.deepEqual(audienceOf({ kind: 'outsider' }, people), { kind: 'outsider' });
  assert.deepEqual(audienceOf({ kind: 'group', value: 'RH' }, people), { kind: 'group', value: 'RH' });
  assert.deepEqual(audienceOf({ kind: 'role', value: 'viewers' }, people), { kind: 'role', value: 'viewers' });
  assert.deepEqual(audienceOf({ kind: 'person', personId: 1 }, people), { kind: 'email', value: 'sam@exemple.fr' });
  assert.equal(audienceOf({ kind: 'person', personId: 2 }, people), null, 'une personne sans adresse : aucune règle possible');
  assert.equal(audienceOf({ kind: 'owner' }, people), null, 'les propriétaires gardent toujours la main');
  assert.equal(audienceOf({ kind: 'email', email: 'pas une adresse' }, people), null);
  assert.equal(audienceOf({ kind: 'group', value: 'RH' }, null), null, 'un groupe demande une table de personnes');
});

test('rôle, étiquette, personne inventée pour un groupe', () => {
  assert.equal(hasRoleChoice({ kind: 'owner' }), false);
  assert.equal(hasRoleChoice({ kind: 'group' }), true);
  assert.match(personaLabel({ kind: 'group', value: 'RH', role: 'viewers' }, people), /groupe « RH » \(lecteur\)/);
  const member = groupMember({ kind: 'group', value: 'RH' }, people);
  assert.deepEqual(member.values.Groupes, ['L', 'RH']);
  assert.match(member.email, /@exemple\.invalid$/);
});

test("l'état d'une icône : allumée, partielle ou éteinte", () => {
  const view = (o = {}) => ({
    hidden: false,
    table: { read: 'allow', create: 'allow', update: 'allow', delete: 'allow' },
    colState: { A: { read: 'allow', update: 'allow' } },
    hiddenColumns: [],
    removedRows: [],
    rowAccess: { 1: { update: 'allow', delete: 'allow' } },
    ...o,
  });
  const sim = v => ({ tables: new Map([['T', v]]) });
  assert.equal(effectState(sim(view()), { effect: 'hide', scope: 'table', tableId: 'T' }), 'off');
  assert.equal(effectState(sim(view({ hidden: true })), { effect: 'nodelete', scope: 'table', tableId: 'T' }), 'on');
  assert.equal(
    effectState(sim(view({ table: { read: 'allow', create: 'deny', update: 'mixedColumns', delete: 'allow' } })), {
      effect: 'nocreate',
      scope: 'table',
      tableId: 'T',
    }),
    'on',
  );
  assert.equal(
    effectState(sim(view({ table: { read: 'allow', create: 'allow', update: 'mixedColumns', delete: 'allow' } })), {
      effect: 'noupdate',
      scope: 'table',
      tableId: 'T',
    }),
    'mixed',
  );
  assert.equal(
    effectState(sim(view({ hiddenColumns: ['A'], colState: { A: { read: 'deny', update: 'deny' } } })), {
      effect: 'noupdate',
      scope: 'column',
      tableId: 'T',
      colId: 'A',
    }),
    'on',
  );
  assert.equal(effectState(sim(view({ removedRows: [1] })), { effect: 'nodelete', scope: 'rows', tableId: 'T', rowId: 1 }), 'on');
  assert.equal(effectState(sim(view()), { effect: 'hide', scope: 'rows', tableId: 'T', rowId: 1 }), 'off');
  assert.equal(effectState(sim(view()), { effect: 'hide', scope: 'table', tableId: 'Absente' }), 'off');
  assert.deepEqual(EFFECTS_OF.column, ['hide', 'noupdate'], "une colonne n'a ni ajout ni suppression");
});

test('retrouver le choix du brouillon qui correspond à une icône', () => {
  const draft = {
    choices: [{ id: 'a', effect: 'hide', scope: 'column', tableId: 'T', colId: 'A', audience: { kind: 'group', value: 'RH' } }],
  };
  const spec = { effect: 'hide', scope: 'column', tableId: 'T', colId: 'A' };
  assert.equal(findChoice(draft, spec, { kind: 'group', value: 'RH' }).id, 'a');
  assert.equal(findChoice(draft, spec, { kind: 'group', value: 'Stagiaires' }), undefined, 'un autre public : un autre choix');
  assert.equal(findChoice(draft, { ...spec, effect: 'noupdate' }, { kind: 'group', value: 'RH' }), undefined);
});

test("« voir comme une personne » : une adresse de la table (casse ignorée) devient la personne, une autre adresse reste une adresse, le reste n'est rien", () => {
  assert.deepEqual(personaFromAddress('sam@exemple.fr', people), { kind: 'person', personId: 1, role: 'editors' });
  assert.deepEqual(
    personaFromAddress('  SAM@exemple.FR ', people, 'viewers'),
    { kind: 'person', personId: 1, role: 'viewers' },
    'espaces et casse ignorés',
  );
  assert.deepEqual(personaFromAddress('autre@exemple.fr', people), { kind: 'email', email: 'autre@exemple.fr', role: 'editors' });
  assert.deepEqual(
    personaFromAddress('autre@exemple.fr', null, 'viewers'),
    { kind: 'email', email: 'autre@exemple.fr', role: 'viewers' },
    'sans table de personnes',
  );
  for (const text of ['', '   ', 'pas une adresse', 'a b@exemple.fr', 'sans-arobase', null, undefined])
    assert.equal(personaFromAddress(text, people), null, `« ${text} » n'est pas une adresse`);
  assert.equal(personaFromAddress('', people), null, "une ligne sans adresse n'est jamais retrouvée par un champ vide");
});

test("l'adresse de la personne qu'on regarde : celle de sa fiche ou celle qu'on a saisie, vide pour tout autre type", () => {
  assert.equal(addressOf({ kind: 'person', personId: 1, role: 'editors' }, people), 'Sam@Exemple.fr');
  assert.equal(addressOf({ kind: 'person', personId: 2, role: 'editors' }, people), '', 'fiche sans adresse');
  assert.equal(addressOf({ kind: 'person', personId: 99, role: 'editors' }, people), '', 'fiche disparue');
  assert.equal(addressOf({ kind: 'person', personId: 1, role: 'editors' }, null), '', 'plus de table des personnes');
  assert.equal(addressOf({ kind: 'email', email: 'autre@exemple.fr', role: 'editors' }, people), 'autre@exemple.fr');
  for (const persona of [
    { kind: 'owner' },
    { kind: 'role', value: 'editors' },
    { kind: 'group', value: 'RH' },
    { kind: 'anon' },
    { kind: 'all' },
  ])
    assert.equal(addressOf(persona, people), '', persona.kind);
});
