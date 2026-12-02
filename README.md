# my.harrypilot.fr — Portail du siège Harington

Portail web interne des 7 fonctions du siège : Commerce, Marketing, Finance, RH, ADV, Compta & Achats, Direction technique.
Les données viennent de VSA, Boond et Microsoft 365, lues via le MCP Harington.

- Cadrage : https://claude.ai/artifact/R5JLV6HHvrki4y28CCFsBU
- Maquette : https://claude.ai/artifact/Eh8LBEv1JCdDRAqUULXaGf

## Règles

- Aucune donnée interne (CRA, factures, noms de collaborateurs, chiffres) dans ce dépôt ni sur GitHub Pages.
- Aucun secret (jetons, clés, mots de passe) dans le code : variables d'environnement côté serveur uniquement.

## Hébergement

GitHub Pages, domaine `my.harrypilot.fr` (fichier `CNAME`, enregistrement DNS `my` → `harington-technologies.github.io`).

## Espace Commerce (v1)

| Page | Pour qui | Contenu |
|---|---|---|
| `pilotage/index.html` — Cockpit PDG | Admin (direction générale) | Page d'arrivée de l'admin. Commerce : météo de la semaine, appels, RDV pris et faits (HubSpot), signatures, CA et marge (VSA), objectifs par commercial. Rubriques RH, Production, Finance, Achats, ADV, Direction technique alimentées par la table `indicateurs` |
| `commerce/index.html` — Ma semaine | Chaque commercial | Objectif annuel de marge et rythme attendu, chiffres de la semaine contre les objectifs hebdo, 8 dernières semaines |
| `commerce/report.html` — Mon report hebdo | Chaque commercial | Saisie des chiffres et du commentaire de la semaine, brouillon puis envoi |
| `commerce/mensuel.html` — Mon mois | Commercial (le directeur choisit la personne) | Agrégat des reports du mois, objectifs de volume, faits marquants |
| `commerce/equipe.html` — Reporting de l'équipe | Directeur commercial, admin | Tableau par commercial (semaine ou mois), atteinte des objectifs, commentaires, saisie des objectifs, réouverture d'un report, export CSV |

Règles : une semaine compte dans le mois de son jeudi ; l'objectif annuel est en marge (€), les objectifs de volume sont par semaine.
Sources automatiques à brancher plus tard : VSA (signatures), Boond (besoins, positionnements), HubSpot (RDV), Ringover (appels).

## Mise en service de la base

1. Créer le projet Supabase et exécuter `supabase/schema.sql`.
2. Renseigner l'URL et la clé publishable dans `assets/js/config.js`.
3. Dans Supabase › Authentication › URL Configuration : Site URL `https://my.harrypilot.fr`, redirections `https://my.harrypilot.fr/**`.
4. Après la création du premier compte, le passer administrateur : `update profils set role = 'admin' where email = '…';`
   puis le directeur commercial : `update profils set role = 'directeur' where email = '…';`
