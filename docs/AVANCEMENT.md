# Avancement du projet

## Étape 1 – Décrire le projet ✅ (21/12/2026)
- Contexte rempli : `Contexte/qui-je-suis.md` et `Contexte/mon-projet.md`
- Plateforme choisie : **app web** (PC Windows + Android)
- Contraintes : budget 0 €, 1 h/jour pendant 8 jours (≈ 8 h au total)
- Priorités : base solide > beau et très fun > rapide

## Étape 2 – Cadrer ✅ (21/12/2026)
- PRD validé : `App/docs/PRD.md`
- Backlog créé : `App/docs/BACKLOG.md`
- Stack : HTML/CSS/JS + Supabase + Netlify (0 €/mois)

## Étape 3 – Connecter les outils ✅ (21/12/2026)
- **GitHub** : connecté via `gh` — compte `Falameur18`
- **Supabase** : connecté via MCP — projet `Flamme` (ref `eluxsmirirmqehhkrxvh`, région `eu-west-2`, actif)
- **Netlify** : connecté via MCP — compte `Falameur18`

## Étape 4 – Git et règles du projet ✅ (21/12/2026)
- Dépôt GitHub **public** (seul `App/` est publié ; passé public car l'offre gratuite Netlify bloque les previews des dépôts privés) : https://github.com/Falameur18/flamme
- `.gitignore` créé (`.env` ignoré) ; `CLAUDE.md` du projet rédigé (stack, périmètre, PR, sécurité, conventions)
- Premier commit sur `main` : `b9f4e1e`
- Site Netlify `flamme-app` relié au dépôt, branche `main` : https://flamme-app.netlify.app
- Premier déploiement de production réussi (`main@b9f4e1e`)

## Étape 5 – Construire (en cours)

### Découpage de la V1 (validé le 21/12/2026)
| # | Phase | Statut |
|---|---|---|
| 1 | Socle + comptes (accueil, inscription, connexion, déconnexion) | ✅ fusionnée (PR #2), en ligne |
| 2 | Groupes de 4 (créer, code d'invitation, rejoindre, membres) | ✅ fusionnée (PR #3), en ligne |
| 3 | Flamme quotidienne (1×/jour, +25 %, 100 % = validée) | ✅ fusionnée (PR #4), en ligne |
| 4 | Mascotte (stades selon les jours de flamme validés) | ✅ fusionnée (PR #5), en ligne |
| 5 | Chat de groupe (temps réel) | à faire |
| 6 | Finitions (mobile, erreurs, RLS, test à 2-3) | à faire |

### Journal
- 21/12/2026 : Phase 1 commencée (branche `phase-1-comptes`). Photo de profil ajoutée au backlog (hors V1).
- 21/12/2026 : Phase 1 fusionnée (PR #2) et en ligne sur https://flamme-app.netlify.app. Phase 2 commencée (branche `phase-2-groupes`).
- 21/12/2026 : Phase 2 fusionnée (PR #3). Phase 3 commencée (branche `phase-3-flamme`) : table `flames`, fonctions `flammer()` et `etat_flamme_du_jour()`, jauge et bouton dans l'app.
- 22/12/2026 : Phase 3 fusionnée (PR #4) : temps réel des flammes (Realtime) et libellé « Déjà flammé aujourd'hui ». Phase 4 commencée (branche `phase-4-mascotte`) : mascotte à 5 stades (Œuf, Bébé dragon, Jeune dragon, Dragon vétéran, Dragon légendaire) avec illustrations dédiées fondues dans la carte et l'écran (sans cadre photo), animations CSS (flottement, halo, étincelles), animation plein écran à chaque nouveau stade (rejouée à la connexion si ratée) et ambiance bleue au stade légendaire.
- 22/12/2026 : Phase 4 fusionnée (PR #5) et en ligne : mascotte à 5 dragons illustrés (Œuf, Bébé dragon, Jeune dragon, Dragon vétéran, Dragon légendaire) fondus dans la carte et l'écran, animation plein écran à chaque nouveau stade, tableau de suivi `mascot_seen` remis à zéro pour tous les comptes.
