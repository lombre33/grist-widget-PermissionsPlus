// Une phrase pour chaque règle d'accès, écrite à la main ou posée par le widget : lue comme Grist lit la formule, dite avec des mots, et franche sur ce qu'on ne sait pas dire.
import test from 'node:test';
import assert from 'node:assert/strict';
import { formulaSentence, ruleSentence, whoSentence } from '../js/acl/words/phrase.js';
import { applyDraft, emptyDraft } from '../js/acl/rules/draft.js';
import { readModel } from '../js/acl/rules/model.js';
import { ruleRows } from '../js/acl/words/rules-view.js';

const people = {
  attrName: 'Personne',
  lookupColId: 'Email',
  groupsColId: 'Groupes',
  groupsType: 'ChoiceList',
  groups: [
    { value: 'RH', label: 'RH' },
    { value: 'Stagiaires', label: 'Stagiaires' },
    { value: 3, label: 'Compta' },
  ],
};
const say = (formula, perms, tableId = 'Projets', colIds = '*') =>
  ruleSentence({ aclFormula: formula, permissionsText: perms }, { tableId, colIds }, { people });

test('qui : les rôles, les groupes, les adresses, les visiteurs, les connectés absents de la table', () => {
  assert.equal(say('user.Access == EDITOR', '-D').text, 'Les éditeurs ne peuvent pas supprimer des lignes de « Projets ».');
  assert.equal(
    say('user.Access in [EDITOR, VIEWER]', '-D').text,
    'Les éditeurs et les lecteurs ne peuvent pas supprimer des lignes de « Projets ».',
  );
  assert.equal(
    say('user.Access != OWNER and "Stagiaires" in user.Personne.Groupes', '-RU', 'Projets', ['Budget']).text,
    'Les personnes du groupe « Stagiaires » ne voient pas la colonne « Budget » de « Projets ».',
  );
  assert.equal(
    say('user.Access != OWNER and 3 in user.Personne.Groupes', '-R', 'Compta').text,
    'Les personnes du groupe « Compta » ne voient pas la table « Compta ».',
    'un groupe en référence se dit par son nom',
  );
  assert.equal(
    say('user.Access != OWNER and not ("RH" in user.Personne.Groupes)', '-R').text,
    'Les personnes qui ne sont pas dans le groupe « RH » ne voient pas la table « Projets ».',
  );
  assert.equal(
    say('user.Access != OWNER and not user.IsLoggedIn', '-CRUD').text,
    "Les visiteurs sans compte n'ont aucun droit sur la table « Projets ».",
  );
  assert.equal(
    say('user.Access != OWNER and user.IsLoggedIn and user.Personne.Email is None', '-R').text,
    'Les personnes connectées mais absentes de la table des personnes ne voient pas la table « Projets ».',
  );
  assert.equal(
    say('user.Access != OWNER and user.Email.lower() == "a@x.fr"', '-U').text,
    'La personne a@x.fr ne peut pas modifier la table « Projets ».',
  );
  assert.equal(say('', '-CUD').text, 'Tout le monde ne peut que voir la table « Projets ».', "tout le monde s'accorde au singulier");
  assert.equal(say('user.Access != OWNER', '-U').text, 'Tout le monde sauf les propriétaires ne peut pas modifier la table « Projets ».');
});

test('quand : la condition sur la ligne, dite avec les mots de la formule', () => {
  assert.equal(
    say('user.Access == EDITOR and rec.Responsable != user.Email', '-U').text,
    "Les éditeurs ne peuvent pas modifier les lignes de « Projets » où Responsable n'est pas l'adresse de la personne connectée.",
  );
  assert.equal(
    say('$Resp.lower() == user.Email.lower()', '+R').text,
    "Tout le monde peut voir les lignes de « Projets » où Resp est l'adresse de la personne connectée.",
  );
  assert.equal(
    say('user.Access == EDITOR and rec.Resp == user.Personne.id', '+U').text,
    'Les éditeurs peuvent modifier les lignes de « Projets » où Resp désigne la personne connectée.',
  );
  assert.equal(
    say('user.Access != OWNER and ($Resp != user.Personne.id or not user.Personne.id)', '-R').text,
    'Tout le monde sauf les propriétaires ne voit pas les lignes de « Projets » où Resp ne désigne pas la personne connectée.',
    'la clause de la personne sans fiche ne se dit pas',
  );
  assert.equal(
    say('user.Access != OWNER and $Resp.lower() != user.Email.lower()', '-R').text,
    "Tout le monde sauf les propriétaires ne voit pas les lignes de « Projets » où Resp n'est pas l'adresse de la personne connectée.",
  );
  assert.match(
    say('(user.Access != OWNER and "RH" in user.Personne.Groupes) and ($Statut == "Secret")', '-R').text,
    /ne voient pas les lignes de « Projets » où Statut est égal à « Secret »\.$/,
  );
  assert.match(
    say('rec.Budget > 5000 or rec.Statut in ["A","B"]', '-U').text,
    /où Budget est supérieur à 5000 ou Statut est l'une de ces valeurs : « A », « B »\.$/,
  );
  assert.match(say('user.Access == EDITOR and $id == 3', '-U').text, /où le numéro de ligne est égal à 3\./);
  assert.match(say('user.Access != OWNER and not "Secret" in $Services', '-R').text, /où Services ne contient pas « Secret »\./);
  assert.match(say('user.Access == EDITOR and not $Actif', '-U').text, /où Actif est vide\./);
  assert.match(say('user.Access == EDITOR and $Nom is not None', '-U').text, /où Nom est rempli\./);
  assert.match(
    say('user.Access == EDITOR and $Statut == "Ok"', '-RU', 'Projets', ['Salaire']).text,
    /ne voient pas la colonne « Salaire » de « Projets » \(quand Statut est égal à « Ok »\)\./,
  );
});

test('les droits : voir, modifier, ajouter, supprimer, tout, rien, la structure du document', () => {
  assert.equal(say('user.Access in [VIEWER]', '+R-CUD').text, 'Les lecteurs ne peuvent que voir la table « Projets ».');
  assert.equal(say('user.Access == EDITOR', '-CRUD').text, "Les éditeurs n'ont aucun droit sur la table « Projets ».");
  assert.equal(
    say('user.Access == EDITOR', '-C-D').text,
    'Les éditeurs ne peuvent pas ajouter des lignes à « Projets » ni supprimer des lignes de « Projets ».',
  );
  assert.equal(say('user.Access == EDITOR', '+R').text, 'Les éditeurs peuvent voir la table « Projets ».');
  assert.equal(
    say('user.Access == OWNER', 'all', '*', '*').text,
    'Les propriétaires ont tous les droits sur le document, structure comprise.',
  );
  assert.equal(
    say('user.Access != OWNER', '-S', '*', '*').text,
    'Tout le monde sauf les propriétaires ne peut pas changer la structure du document (tables, colonnes, pages).',
  );
  assert.equal(
    say('user.Access == EDITOR', '+S', '*', '*').text,
    'Les éditeurs peuvent changer la structure du document (tables, colonnes, pages).',
  );
  assert.equal(
    say('user.Access == EDITOR', '+R', '*SPECIAL', ['SeeAccessRules']).text,
    "Règle spéciale : autorise à voir les règles d'accès.",
  );
  assert.equal(
    say('user.Access != OWNER and not user.IsLoggedIn', '-R', 'Projets', ['Salaire', 'Note']).text,
    'Les visiteurs sans compte ne voient pas les colonnes « Salaire » et « Note » de « Projets ».',
  );
});

test('qui : « A ou B » se dit côté par côté, les groupes se rejoignent', () => {
  assert.equal(
    say('user.acl.Groupe=="programmes innovationS" or user.acl.Groupe=="carnot"', '+RUC-D').text,
    'Les personnes du groupe « programmes innovationS » ou du groupe « carnot » ne peuvent pas supprimer des lignes de « Projets » ; mais peuvent modifier la table « Projets » et ajouter des lignes à « Projets ».',
  );
  assert.equal(
    say('user.Access == OWNER or user.Access == EDITOR', '-D').text,
    'Les propriétaires ou les éditeurs ne peuvent pas supprimer des lignes de « Projets ».',
  );
  assert.equal(
    say('user.Access == OWNER or user.acl.Groupe == "RH"', '+R').text,
    'Les propriétaires ou les personnes du groupe « RH » peuvent voir la table « Projets ».',
  );
  assert.equal(whoSentence('user.acl.Groupe == "a" or user.acl.Groupe == "b"', people), 'les personnes du groupe « a » ou du groupe « b »');
  assert.equal(
    formulaSentence('user.acl.Groupe == "a" or user.acl.Groupe == "b"', { tableId: 'Projets', colIds: '*' }),
    'les personnes du groupe « a » ou du groupe « b »',
  );
  // Un « ou » mêlé à d'autres conditions ne se dit pas simplement : la règle garde sa formule, rien n'est inventé.
  assert.equal(say('user.IsLoggedIn and (user.acl.Groupe == "a" or user.acl.Groupe == "b")', '-R').understood, false);
  assert.equal(say('user.acl.Groupe == "a" or rec.Statut == "x"', '-R').understood, false);
  assert.equal(
    say('user.acl.Groupe == "a" or user.Name == "bob"', '-R').understood,
    false,
    "un côté qu'on ne sait pas dire rend toute la règle illisible",
  );
});

test("ce qu'on ne sait pas dire n'est pas inventé", () => {
  const unknown = say('user.Access == EDITOR and rec.Date < user.Birthday', '-U');
  assert.equal(unknown.understood, false);
  assert.match(
    unknown.text,
    /^Règle que je ne sais pas expliquer : elle refuse de modifier la table « Projets » \(voir la formule\)\.$/,
    'ses droits sont dits, sa formule renvoyée à la lecture',
  );
  assert.equal(say('user.Name == "bob"', '-R').understood, false);
  assert.match(say('((( pas', '-R').text, /formule est invalide/);
  assert.match(say('user.Access == EDITOR', 'zzz').text, /droits sont illisibles/);
  assert.equal(say('user.Access == EDITOR', '').text, "Règle sans effet : aucun droit n'est précisé.");
  assert.equal(whoSentence('user.Access == EDITOR', people), 'les éditeurs');
  assert.equal(whoSentence('', people), 'tout le monde');
  assert.equal(whoSentence('user.Name == "bob"', people), null);
});

test('chaque ligne du panneau a sa phrase, celles du widget comme celles écrites à la main', () => {
  const resources = [
    { id: 1, tableId: '*', colIds: '*' },
    { id: 2, tableId: 'Projets', colIds: 'Salaire' },
    { id: 3, tableId: 'Projets', colIds: '*' },
  ];
  const rules = [
    {
      id: 10,
      resource: 2,
      rulePos: 2,
      aclFormula: 'user.Access != OWNER and "Stagiaires" in user.Personne.Groupes',
      permissionsText: '-RU',
      memo: 'Permissions+ : Masquer la colonne « Salaire »',
    },
    {
      id: 11,
      resource: 3,
      rulePos: 3,
      aclFormula: 'user.Access == EDITOR and rec.Responsable != user.Email',
      permissionsText: '-U',
      memo: 'Lignes confidentielles',
    },
    { id: 12, resource: 1, rulePos: 1, aclFormula: 'user.Name == "x"', permissionsText: 'none', memo: '' },
  ];
  const base = readModel(resources, rules);
  const choice = { id: 'c1', effect: 'hide', scope: 'table', tableId: 'Budget', audience: { kind: 'anon' } };
  const next = applyDraft(base, { ...emptyDraft(), choices: [choice] }, { people, memoOf: () => 'x' });
  const view = ruleRows({ base, next, choices: [choice], people, tableOrder: ['Projets', 'Budget'] });
  const by = id => view.rows.find(r => r.ruleId === id);
  assert.equal(by(10).sentence, 'Les personnes du groupe « Stagiaires » ne voient pas la colonne « Salaire » de « Projets ».');
  assert.match(
    by(11).sentence,
    /^Les éditeurs ne peuvent pas modifier les lignes de « Projets » où Responsable n'est pas l'adresse/,
    'une règle écrite à la main a sa phrase',
  );
  assert.equal(by(11).understood, true);
  assert.equal(by(12).understood, false, "une règle qu'on ne sait pas dire le dit");
  assert.match(
    view.rows.find(r => r.choiceId === 'c1').sentence,
    /^Les visiteurs sans compte n'ont aucun droit sur la table « Budget »\.$/,
  );
  assert.ok(view.rows.every(r => r.sentence && typeof r.understood === 'boolean'));
});
