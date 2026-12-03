// Les deux README (README.md en français, README.en.md en anglais) : liens et images qui existent, mêmes images et mêmes parties dans les deux langues, rien de lourd ni d'extérieur,
// et rien hors des blocs « dev » qui parle de ce que le paquet livré n'a pas (essais, outils). Les blocs dev:debut / dev:fin sont retirés du README du paquet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = rel => readFileSync(join(root, rel), 'utf8');
const LANGS = { fr: 'README.md', en: 'README.en.md' };
const text = { fr: read(LANGS.fr), en: read(LANGS.en) };
const withoutDev = md => md.replace(/<!-- dev:debut -->[\s\S]*?<!-- dev:fin -->/g, '');
const WIDGET_URL = 'https://lombre33.github.io/grist-widget-PermissionsPlus/';
// Ce que le paquet livré contient (liste de la migration) : un lien relatif du README ne vise que cela.
const PAQUET =
  /^(README(\.en)?\.md|LICENSE|SECURITY\.md|CHANGELOG\.md|GFS-ETAT\.md|docs\/(fonctionnalites|limites|securite|architecture)\.md|docs\/img\/|tuto\/)/;

const relativeTargets = md => {
  const found = [...md.matchAll(/\]\(([^)\s]+)\)|(?:src|href)="([^"]+)"/g)].map(m => m[1] || m[2]);
  return found.filter(u => !/^(https?:|mailto:|#)/.test(u)).map(u => u.split('#')[0]);
};
const images = md => [...md.matchAll(/<img\b[^>]*>/g)].map(m => m[0]);
const srcOf = tag => tag.match(/src="([^"]+)"/)?.[1];
// « tuto/en/img/x.gif » et « tuto/img/x.gif » sont la même image dans deux langues.
const sameImage = src => src.replace('tuto/en/img/', 'tuto/img/');
const headings = md => [...md.matchAll(/^## (.+)$/gm)].map(m => m[1]);

for (const [lang, file] of Object.entries(LANGS)) {
  const md = text[lang];

  test(`${file} : chaque lien relatif et chaque image existent, et sont dans le paquet livré`, () => {
    for (const target of relativeTargets(withoutDev(md))) {
      assert.ok(existsSync(join(root, target)), `${file} vise ${target}, qui n'existe pas`);
      assert.match(target, PAQUET, `${file} vise ${target}, que le paquet livré n'a pas`);
    }
  });

  test(`${file} : images avec texte alternatif, hébergées dans le dépôt, légères`, () => {
    const tags = images(md);
    assert.ok(tags.length >= 8, `${file} montre au moins huit images`);
    for (const tag of tags) {
      assert.match(tag, /alt="[^"]{12,}"/, `${file} : une image sans texte alternatif (${srcOf(tag)})`);
      const src = srcOf(tag);
      assert.ok(src && !/^https?:/.test(src), `${file} : image non hébergée dans le dépôt (${src})`);
      if (src.startsWith('docs/img/')) assert.ok(statSync(join(root, src)).size < 150 * 1024, `${src} : plus de 150 Ko`);
    }
  });

  test(`${file} : titres « Description » et « Installation », widget et sécurité dits`, () => {
    const h = headings(md);
    for (const wanted of ['Description', 'Installation']) assert.ok(h.includes(wanted), `${file} : titre « ${wanted} » absent`);
    assert.ok(md.includes(WIDGET_URL), `${file} donne l'adresse du widget`);
    assert.match(md, /localStorage/, `${file} dit ce que le widget garde dans localStorage`);
    assert.match(md, /Accès complet|Full document access/, `${file} dit pourquoi l'accès complet`);
    assert.match(md, /GPL 3\.0/, `${file} dit la licence`);
  });

  test(`${file} : rien sur les essais ni les outils hors des blocs dev, qui sont bien fermés`, () => {
    assert.equal(
      (md.match(/<!-- dev:debut -->/g) || []).length,
      (md.match(/<!-- dev:fin -->/g) || []).length,
      `${file} : blocs dev non fermés`,
    );
    assert.doesNotMatch(
      withoutDev(md),
      /outils\/|essais\.mjs|test\/|developpement\.md|tutoriels\.md|package\.json/,
      `${file} parle du développement hors d'un bloc dev`,
    );
  });
}

test("les deux README disent la même chose : mêmes images, mêmes parties, renvoi de l'un à l'autre", () => {
  const [fr, en] = [text.fr, text.en].map(md => images(md).map(tag => sameImage(srcOf(tag))));
  assert.deepEqual(en, fr, 'mêmes images, dans le même ordre');
  assert.equal(headings(text.en).length, headings(text.fr).length, 'même nombre de parties');
  assert.match(text.fr, /\]\(README\.en\.md\)/, "le README français renvoie à l'anglais");
  assert.match(text.en, /\]\(README\.md\)/, 'le README anglais renvoie au français');
});

test('les images des tutoriels que le README montre sont dans la bonne langue', () => {
  for (const tag of images(text.en))
    if (srcOf(tag).startsWith('tuto/'))
      assert.ok(srcOf(tag).startsWith('tuto/en/img/'), `${srcOf(tag)} : le README anglais prend les images anglaises`);
  for (const tag of images(text.fr))
    if (srcOf(tag).startsWith('tuto/'))
      assert.ok(!srcOf(tag).startsWith('tuto/en/'), `${srcOf(tag)} : le README français prend les images françaises`);
});
