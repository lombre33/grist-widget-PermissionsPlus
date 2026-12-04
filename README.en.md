<p align="center">
  <img src="tuto/en/img/w-cacher-colonne.gif" width="880" alt="Animation: hover the Budget column, click the eye, the column disappears for the Stagiaires (interns) group, then restore it.">
</p>

# Permissions+

**Decide who sees what in a Grist document, without writing a formula, and see the result before you apply it.**

Permissions+ is a [Grist](https://www.getgrist.com/) widget (Grist Factory) that makes Grist's **advanced access rules** usable by people who are not experts: pick who to look at, hover a table, a column or a row, click an icon, and the document redraws as that person sees it.

[Français](README.md) · [Tutorials](https://lombre33.github.io/grist-widget-PermissionsPlus/tuto/en/) · [All features (in French)](docs/fonctionnalites.md) · [Security (in French)](docs/securite.md) · [Changelog (in French)](CHANGELOG.md)

> **Alpha version.** Try it on a copy of your document first: a backup is made before every application and can be restored in one click, but a tool that sets access rules deserves that caution. Feedback is welcome in the repository's Issues.
>
> **The widget's interface is in French for now.** Each button is named below as it appears on screen, followed by its English meaning, for example « Valider » (Validate).

## Description

Three gestures:

| 1. Pick who to look at | 2. Hover and click | 3. Review, then validate |
|---|---|---|
| A Grist role (owner, editor, viewer), visitors without an account, a group from your table of people, or one specific person. | A fake Grist shows the document the way that person sees it. An icon on a table, a column, a row or a cell hides or locks it: the view changes at once, a second click undoes it. | The rules are spelled out in words, a security review flags the traps, and « what changes for whom » is shown before anything is applied. |

<p align="center">
  <img src="docs/img/r-stagiaires.webp" width="880" alt="The widget looking at the Stagiaires group: the Budget column and the two confidential projects are gone, and a « Limité » (Limited) bar says so under the table.">
  <br><sub>The Stagiaires (interns) group sees neither the Budget column nor the two confidential projects. Nothing is written to Grist before « Valider » (Validate).</sub>
</p>

### Rules spelled out in words

The « Règles d'accès » (Access rules) panel follows Grist's own table (R read, U update, C create, D delete) and adds a sentence under each condition: « The people in the group "Stagiaires" do not see the column "Budget" of "Projets". »

<p align="center">
  <img src="docs/img/r-regles.webp" width="880" alt="The Access rules panel: the user attribute, two new rules with their sentence, and Grist's default rules.">
</p>

### Who sees what, at a glance

Every type of user, every table and page in one grid; touch a cell to read what that person gets.

<p align="center">
  <img src="docs/img/r-qui-voit-quoi.webp" width="880" alt="The « Qui voit quoi » (Who sees what) grid: one column per type of user, one row per table and per page.">
</p>

### A review that flags the traps

An editor who can edit the table of people chooses their own rights; a formula column can show what a rule closes; one rule can hide another. The review says so before it becomes a problem, and offers a fix in the draft.

<p align="center">
  <img src="docs/img/r-relecture.webp" width="880" alt="The security review: the list of points on the left, the chosen point on the right with its explanation and its fix.">
</p>

### Validate without risk

Before applying, « what changes for whom »: the access that closes, the one that widens (to be reviewed), the people affected. A backup is made first; go back in one click, and reuse rules as templates.

<p align="center">
  <img src="docs/img/r-impact.webp" width="880" alt="The « Avant de valider : ce qui change pour qui » (Before validating: what changes for whom) panel: 3 changes, 1 user type out of 7 and 1 person out of 4 affected, no widened access, and the rule behind each line.">
</p>

The details, feature by feature, with what was measured in a real Grist: [docs/fonctionnalites.md](docs/fonctionnalites.md) (in French).

## Installation

1. In your Grist document, **add a page** with a **Custom** widget (Add, then Add Page, then Custom; data source: a table of the document).
2. In the right-hand panel, « Widget » line: choose **Custom URL** and paste the address below. Then « Access level »: **Full document access** (the widget reads and sets the access rules).

   ```
   https://lombre33.github.io/grist-widget-PermissionsPlus/
   ```

   <p>
     <img src="tuto/en/img/w-ajouter-page.webp" width="480" alt="Grist's Add Page window, Custom widget.">
     <img src="tuto/en/img/w-ajouter.webp" width="300" alt="Grist's right-hand panel: custom URL and full document access.">
   </p>

3. You must be an **owner** of the document to apply rules: Grist only lets owners read and change the rules. An editor or a viewer can open the widget and try the preview: a banner says so right away and « Valider » stays off.
4. On first opening, a « Premiers pas » (First steps) band recalls the three gestures. To give rights **by group**, link your table of people (« Types d'utilisateurs » button, user types): your groups appear.

   <p>
     <img src="docs/img/r-arrivee.webp" width="760" alt="The widget on first opening: user types at the top, fake Grist in the middle, and the « Premiers pas » (First steps) band with the three gestures.">
   </p>

Step by step, with the sample document « Suivi des projets » (project tracker): [widget tutorial](https://lombre33.github.io/grist-widget-PermissionsPlus/tuto/en/widget.html).

## Security and privacy

- **Why full access.** Access rules live in Grist system tables, which Grist only exposes at this access level, and only to an owner. The widget reads those rules, the document's structure, the table of people and, if you ask for it (the « Données » (Data) box), the rows of the tables you show.
- **Nothing leaves the document.** No third-party service, no external library, no outgoing call from the page. One single call, to find out whether the document is public: a read of the sharing state, without cookie or key, to the document's instance when it is on a closed list (`grist.numerique.gouv.fr`, `grist.incubateur.anct.gouv.fr`, `*.getgrist.com`, `*.lasuite.coop`). Elsewhere you state it by hand: the widget works the same.
- **In the browser.** The draft stays in `sessionStorage` (per tab, cleared when the tab closes); `localStorage` only keeps the theme and the language.
- **Strict Content Security Policy**: no inline script or style, no HTML insertion, document values inserted as text. It is enforced by the browser; it is neither an external audit nor an accreditation, and the page has not been tried on the DINUM instance.

Details: [docs/securite.md](docs/securite.md) and [GFS-ETAT.md](GFS-ETAT.md) (in French). To report a vulnerability: [SECURITY.md](SECURITY.md).

## Tutorials

Two paths for people who have never written an access rule, in English and in French, with screenshots and animations:

- [Using the Permissions+ widget](https://lombre33.github.io/grist-widget-PermissionsPlus/tuto/en/widget.html): pick who to look at, hide a column or rows, review, validate, go back;
- [Understanding Grist's advanced access rules](https://lombre33.github.io/grist-widget-PermissionsPlus/tuto/en/permissions.html): roles, reading and writing a rule, « View as », the traps, and a link to the DINUM webinar (in French);
- [Les mêmes tutoriels en français](https://lombre33.github.io/grist-widget-PermissionsPlus/tuto/).

## Known limits

- The widget cannot list the document's members or their role: it looks at the people of the table of people, with the role you indicate.
- Rules that follow share links (`user.LinkKey`) are not simulated; a form is drawn from the document, not run.
- The interface is in French; English comes next.

The complete list: [docs/limites.md](docs/limites.md) (in French).

## License

GPL 3.0: see [LICENSE](LICENSE).

<!-- dev:debut -->
## Developing

```sh
git clone --recurse-submodules <repository address>   # the Grist Factory kit (kit/) is required
node outils/essais.mjs                                 # every test (real-Grist tests are skipped without GRIST_URL)
node outils/essais.mjs --changes                       # only the tests of the functions your files touch
```

No framework, no dependency, no build step: HTML, CSS and ES modules. The code map, the tests, the code shape enforced by a test and how to redo the screenshots (in French): [docs/developpement.md](docs/developpement.md) and [docs/architecture.md](docs/architecture.md).
<!-- dev:fin -->
