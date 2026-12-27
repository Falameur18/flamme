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
| 5 | Chat de groupe (temps réel) | ✅ fusionnée (PR #7), en ligne — conversation plein écran sombre + page du groupe compacte sans défilement |
| 6 | Finitions (mobile, erreurs, RLS, test à 2-3) | remplacée par la version bêta ci-dessous |

### Nouveau cap : version bêta « réseau social privé » (validé le 23/12/2026)
Le cahier des charges `Cahier_des_charges_Flamme` v1.0 remplace le PRD V1. Version **bêta** validée
(≈ 30 à 35 séances d'1 h) : 4 onglets (Messages, Amis, Flamme, Profil), profil, amis, bloquer/signaler,
stories texte + photo (24 h), messages privés + Groupe Flamme en texte (expiration 24 h), notifications
internes simples. Hors bêta (V2, voir `BACKLOG.md`) : vocaux, vidéos, stickers, récompenses, push, appels…
Détail dans `App/docs/PRD.md` (sections 5 à 10).

| # | Étape bêta | Statut | Séances (1 h) |
|---|---|---|---|
| 0 | Décisions & papiers (PRD bêta, backlog, avancement) | ✅ fait (23/12/2026) | 1 |
| 1 | Squelette 4 onglets (barre du bas, dernier onglet mémorisé, Flamme = existant, 3 écrans « bientôt ») | ✅ fusionnée (PR #9), en ligne (23/12/2026) | 3 |
| 2 | Profil (avatar, nom affiché, bio, statistiques réelles, confidentialité de base) | ✅ fusionnée (PR #11), en ligne (24/12/2026) | 4 |
| 3 | Amis (recherche, demandes, liste, suggestions, retirer, temps réel) | ✅ fusionnée (PR #13), en ligne (24/12/2026) | 5 |
| 4 | Bloquer & signaler (menu Signaler/Bloquer depuis Amis, Comptes bloqués dans le Profil) | ✅ fusionnée (PR #15), en ligne (24/12/2026) | 3 |
| 5 | Stories texte + photo (privées amis, 24 h, vues, réponse privée, nettoyage) | ✅ fusionnée (PR #17), en ligne (25/12/2026) — onglet dédié ; nettoyage auto des expirées + fichiers assuré depuis l'étape 6 ; affichage retravaillé : anneaux segmentés + légende photo en bas (PR #21) | 5 |
| 6 | Messagerie texte (privés + Groupe Flamme, non-lus, expiration 24 h réelle) | ✅ fusionnée (PR #19), en ligne (27/12/2026) | 7 |
| 7 | Finitions Flamme + notifications internes (états membres, groupe incomplet, niveau, pastilles, rappel) | à faire | 3 |
| 8 | Tests & mise en ligne bêta | à faire | 3 |

### Journal
- 21/12/2026 : Phase 1 commencée (branche `phase-1-comptes`). Photo de profil ajoutée au backlog (hors V1).
- 21/12/2026 : Phase 1 fusionnée (PR #2) et en ligne sur https://flamme-app.netlify.app. Phase 2 commencée (branche `phase-2-groupes`).
- 21/12/2026 : Phase 2 fusionnée (PR #3). Phase 3 commencée (branche `phase-3-flamme`) : table `flames`, fonctions `flammer()` et `etat_flamme_du_jour()`, jauge et bouton dans l'app.
- 22/12/2026 : Phase 3 fusionnée (PR #4) : temps réel des flammes (Realtime) et libellé « Déjà flammé aujourd'hui ». Phase 4 commencée (branche `phase-4-mascotte`) : mascotte à 5 stades (Œuf, Bébé dragon, Jeune dragon, Dragon vétéran, Dragon légendaire) avec illustrations dédiées fondues dans la carte et l'écran (sans cadre photo), animations CSS (flottement, halo, étincelles), animation plein écran à chaque nouveau stade (rejouée à la connexion si ratée) et ambiance bleue au stade légendaire.
- 22/12/2026 : Phase 4 fusionnée (PR #5) et en ligne : mascotte à 5 dragons illustrés (Œuf, Bébé dragon, Jeune dragon, Dragon vétéran, Dragon légendaire) fondus dans la carte et l'écran, animation plein écran à chaque nouveau stade, tableau de suivi `mascot_seen` remis à zéro pour tous les comptes.
- 22–23/12/2026 : Phase 5 (chat de groupe temps réel) développée sur `phase-5-chat` : conversation plein écran sombre aux couleurs Flamme, saisie avec Entrée = nouvelle ligne, temps réel, puis page du groupe compacte tenant sur un seul écran sans défilement.
- 23/12/2026 : Phase 5 fusionnée (PR #7, commit `8d2f07c`) et en ligne (chat + page compacte). Cahier des charges « Flamme » v1.0 reçu et lu ; **version bêta validée** : le cahier des charges remplace le PRD V1 (PRD réécrit, backlog mis à jour). Étape 0 terminée. Prochaine étape : 1 – squelette à 4 onglets.
- 23/12/2026 : Étape bêta 1 fusionnée (PR #9, commit `d724028`) : écran d'accueil supprimé (ouverture directe sur Se connecter), barre des 4 onglets en bas (Messages, Amis, Flamme, Profil), onglet Flamme = page du groupe compacte existante, écrans « Bientôt » pour Messages/Amis, déconnexion déplacée dans Profil, dernier onglet mémorisé, compte sans groupe envoyé sur Flamme. Testé sur la preview (5 points validés). Prochaine étape : 2 – Profil (avatar, nom affiché, bio, statistiques réelles, confidentialité de base).
- 24/12/2026 : Étape bêta 2 fusionnée (PR #11, commits `815c42a` et `49873ff`) : onglet Profil sombre fidèle à la maquette (avatar 256 × 256 compressé dans le navigateur + envoi dans le bucket `avatars`, nom affiché 30 caractères, bio 120 caractères, statistiques réelles, carte dragon avec Niv. X et barre de progression, confidentialité « amis seulement / tout le monde », déconnexion). Côté Supabase : colonnes `nom_affiche`, `bio`, `avatar_url`, `visibilite`, RLS renforcée (lecture de son propre profil uniquement), fonctions `mon_profil`, `maj_mon_profil`, `maj_visibilite`, `maj_mon_avatar`, `mon_groupe`. Testé sur la preview (fonctionnel + mobile 390/360/320 px, 0 erreur console). Prochaine étape : 3 – Amis (recherche, demandes, liste, suggestions, retirer).
- 24/12/2026 : Étape bêta 3 fusionnée (PR #13, commits `3d7dddf`, `d53baad`, `b65a9bb`, `8ae5d08`) : onglet Amis sombre (recherche par pseudo avec avatar + pseudo seulement, demandes reçues Accepter/Refuser et envoyées Annuler, suggestions avec au moins 1 ami en commun, liste « Mes amis (N) » avec retrait en deux clics, nombre d'amis du Profil mis à jour). Côté Supabase : table `friendships` (une ligne par paire, RLS, écriture uniquement via fonctions sécurisées), fonctions `rechercher_personnes`, `envoyer_demande_ami`, `repondre_demande_ami`, `annuler_demande_ami`, `retirer_ami`, `mes_amis`, `mon_profil` avec vrai `nb_amis`, temps réel (`supabase_realtime` + `replica identity full`) pour recevoir demandes et acceptations sans recharger, rafraîchissement au retour dans l'app et vérification toutes les 20 s pour les suggestions. Testé sur la preview avec 3 comptes temporaires (serveur + interface + temps réel + mobile 390/360/320 px, 0 erreur console), comptes temporaires supprimés. Prochaine étape : 4 – Bloquer & signaler.
- 24/12/2026 : Étape bêta 4 fusionnée (PR #15, commit `6845640`) : bloquer & signaler depuis l'onglet Amis (bouton « … » sur chaque personne, menu Signaler/Bloquer avec confirmation, 5 motifs de signalement, blocage mutuel qui supprime amitié et demandes et rend introuvable). Carte « Comptes bloqués » dans le Profil avec bouton Débloquer. Mise à jour en temps réel et rafraîchissement au retour dans l'app. Côté Supabase : tables `blocks` et `reports` protégées par RLS, fonctions `bloquer_personne`, `debloquer_personne`, `signaler_personne`, `mes_bloques`, `est_bloque_entre` (privée) ; `rechercher_personnes`, `envoyer_demande_ami`, `repondre_demande_ami`, `mes_amis`, `mon_profil` respectent le blocage. Testé sur la preview avec 3 comptes temporaires (bloquer/débloquer/signer + mobile, 0 erreur console), comptes temporaires supprimés. Prochaine étape : 5 – Stories (texte + photo 24 h, amis uniquement).
- 25/12/2026 : Étape bêta 5 fusionnée (PR #17, commits `5d2e1f6` et `b7e92c2`) : onglet **Stories** dédié (5 onglets : Messages, Amis, Flamme, Stories, Profil), carte « Mon statut » (anneau + badge +, aperçu, nombre de vues, suppression en deux clics), « Statuts récents » (anneau coloré) et « Statuts consultés » (anneau gris, « Voir »), visionneuse plein écran (barre de progression 6 s par story, clic gauche/droite, appui maintenu = pause, avance automatique, clavier, menu ⋮ pour supprimer ses stories), création par dialogue (texte 300 caractères max, photo 3 Mo max compressée à 1080 px en WebP/JPEG, ou les deux). Réponse à une story : simple message d'attente pour l'instant (branchement prévu à l'étape 6). Côté Supabase : tables `stories` et `story_views` protégées par RLS, fonctions `creer_story`, `ma_story`, `mes_stories`, `marquer_story_vuee`, `story_active_existe`, `supprimer_mon_story`, `nettoyer_stories_expirees` ; photos dans le bucket `avatars` sous `<utilisateur>/stories/`. Testé sur la preview (desktop + 390/360/320 px, création texte/photo/les deux, refus, compression, vues uniques, récents → consultés, suppression en base et du fichier, menu, pause, 0 erreur console), comptes et fichiers de test supprimés. **Reste pour le nettoyage 24 h** : planifier `nettoyer_stories_expirees()` côté Supabase et lui faire supprimer aussi les fichiers photo expirés (à faire avec l'étape 6). Prochaine étape : 6 – Messagerie texte (privés + Groupe Flamme, non-lus, expiration 24 h réelle).
- 26–27/12/2026 : Étape bêta 6 développée sur `beta-6-messagerie`, validée par l'utilisateur et fusionnée (PR #19, commit `3ea707e`) : onglet **Messages** sombre (vue par défaut) avec sous-onglets **Discussions** (privées) et **Groupes** (Groupe Flamme), avatars/aperçus/heures/non-lus, pastille sur l'onglet Messages, conversation plein écran unique (privée ou groupe), envoi de messages texte + emoji 1 à 500 caractères (Entrée = nouvelle ligne), temps réel, **réponse à un message** en touchant sa bulle (citation affichée), **réponse privée à une story** depuis la liste ou la visionneuse (mention « Réponse à ta story », story expirée refusée), blocage et non-amis refusés côté serveur (écriture et lecture), expiration 24 h masquée immédiatement puis supprimée réellement. Côté Supabase : tables `conversations`, `conversation_reads`, `messages` (RLS, aucun accès direct), fonctions `conversation_privee`, `envoyer_message_prive`, `envoyer_message_groupe`, `repondre_story`, `mes_conversations`, `messages_conversation`, `marquer_conversation_lue`, `est_membre_conversation` ; conversation de groupe créée automatiquement par trigger. **Nettoyage 24 h** : fonction Edge `nettoyage-24h` (supprime les stories expirées + leurs photos stockées et les messages expirés) planifiée toutes les 10 minutes via `pg_cron` (`flamme-nettoyage-24h`), testée. Testé en local avec 4 comptes temporaires (chat privé et groupe dans les deux sens, temps réel, réponses citées, réponses à une story avec validation 1–500 caractères, story expirée, blocage, cibles invalides, message expiré exclu puis supprimé, déconnexion/reconnexion, onglet Flamme → chat du groupe, mobile 390 et 320 px sans débordement, 0 erreur console) et sur la preview Netlify (discussion privée, non-lu + pastille, réponse citée, reconnexion), comptes et données de test supprimés. Prochaine étape : 7 – Finitions Flamme + notifications internes.
- 27/12/2026 : Retouche d'affichage des Stories sur `stories-anneaux-legende` (PR #21, en attente de validation) : l'anneau autour de l'avatar est divisé en autant de segments que de stories actives (segment coloré = non vue, gris = déjà vue, écart entre les segments), « Mon statut » n'affiche plus d'aperçu du contenu (nom, nombre de vues, heure relative, bouton Supprimer), la visionneuse a une barre de progression segmentée (un trait par story) et la légende d'une story photo est affichée en bas sous la photo. Heures relatives raccourcies (« à l'instant », « il y a X min », « il y a X h »). Testé en local avec 2 comptes temporaires (3 stories pour un ami : anneau à 3 segments colorés puis 3 segments gris après lecture, « Mon statut » à 3 segments puis 2 après suppression en deux clics, légende photo + longue légende de 293 caractères, réponse à une story depuis la visionneuse, mobile 390 et 320 px sans débordement ni troncature, 0 nouvelle erreur console), comptes et données de test supprimés. En attente de validation sur la preview avant fusion.
