# PRD – Flamme, version bêta (réseau social privé)

> **Remplace** le PRD V1 du 21/12/2026.
> **Source** : cahier des charges `Cahier_des_charges_Flamme` v1.0 du 23/12/2026, validé le 23/12/2026,
> recentré sur une **version bêta** réaliste (budget 0 €, 1 h/jour, un seul développeur débutant accompagné).

## 1. Objectif

Flamme est un **réseau social privé** pour potes :
des amis, des **stories** qui disparaissent en 24 h, des **messages privés éphémères** (24 h),
et des **Groupes Flamme** de 4 personnes qui font évoluer un **dragon** commun en validant leur flamme chaque jour.

## 2. Utilisateurs

- **Moi et mes potes (lycée)** — ~50 utilisateurs la 1re année. Public en grande partie **mineur** :
  tout est privé par défaut, aucun contenu public.
- **Grand public** : plus tard (V2+).

## 3. Principes non négociables

- **Pas d'écran Accueil séparé** : après connexion, on arrive directement dans les 5 onglets.
- **Pas de fil d'actualité** : aucun scroll infini de publications ou de vidéos publiques.
- **Stories privées** : visibles uniquement par les amis acceptés de leur auteur. Aucun mode public.
- **Éphémère** : les messages et les stories expirent **24 h** après leur envoi / publication,
  et sont **réellement supprimés** pour tout le monde (pas seulement cachés à l'écran).
- **Groupes Flamme** : 4 membres exactement.
- **Dragon évolutif** : la progression est liée à la validation quotidienne de la flamme par les membres du groupe.
- **Sécurité côté serveur** : chaque règle (amis, membres, blocage) est vérifiée par le serveur (Supabase),
  jamais seulement dans le navigateur.
- **Aucun chiffre fictif** : le profil et les écrans n'affichent que des données réelles du compte connecté.

## 4. Navigation : 5 onglets (barre en bas)

| Onglet | Contenu |
|---|---|
| **Messages** | Liste des conversations : privées à deux + Groupe Flamme (avatar, nom, aperçu, heure, non-lus). Vues « Discussions » et « Groupes ». |
| **Amis** | Demandes d'amis, suggestions, liste des amis. |
| **Flamme** | Cœur gamifié : Mon dragon, Groupe Flamme (4 membres, 25 % chacun, jauge), chat du groupe, bouton **« Valider ma flamme »**, rappel s'il reste à valider. |
| **Stories** | Mon statut (créer, voir le nombre de vues, supprimer) et les stories des amis (Statuts récents / Statuts consultés), anneau d'avatar divisé en autant de segments que de stories, visionneuse plein écran (légende d'une photo en bas). |
| **Profil** | Avatar, pseudo, nom affiché, bio, statistiques réelles, carte du dragon, accès aux réglages (confidentialité, blocage, déconnexion). |

- L'écran de **connexion / inscription** reste avant les onglets (comme aujourd'hui).
- Une fois connecté, l'app s'ouvre sur le **dernier onglet utilisé** (sinon **Messages**).
- **Évolution validée le 25/12/2026** : les stories ont finalement leur propre onglet **Stories** (5e onglet), à la demande de l'utilisateur, au lieu d'un ruban dans Amis et Profil.

## 5. Périmètre de la version bêta (validé le 23/12/2026)

| # | Fonctionnalité | Bêta |
|---|---|---|
| 1 | Comptes (inscription, connexion, déconnexion) | Déjà fait — conservé |
| 2 | Groupes Flamme de 4 + code d'invitation | Déjà fait — conservé, déplacé dans l'onglet Flamme |
| 3 | Flamme quotidienne (+25 % par membre, 1×/jour, 100 % = validée) | Déjà fait — bouton renommé « Valider ma flamme » |
| 4 | Dragon à 5 stades + animation d'évolution | Déjà fait — conservé |
| 5 | Chat du Groupe Flamme (temps réel) | Déjà fait — migré dans la messagerie, avec expiration 24 h |
| 6 | Navigation 5 onglets (dont Stories) | **Bêta** |
| 7 | Profil : avatar, nom affiché, bio, statistiques réelles, confidentialité de base | **Bêta** |
| 8 | Amis : recherche, demandes, accepter / refuser / annuler, liste, suggestions (amis en commun), retirer | **Bêta** |
| 9 | Bloquer / signaler | **Bêta** |
| 10 | Stories : texte + photo, amis seulement, 24 h, vues, suppression par l'auteur, réponse privée | **Bêta** (sans vidéo) |
| 11 | Messages privés à deux : texte + emoji | **Bêta** (sans sticker, photo, vidéo) |
| 12 | Expiration 24 h des messages (privés + Groupe Flamme) | **Bêta** |
| 13 | Notifications internes simples (pastilles, rappel de flamme dans l'app) | **Bêta** |
| 14 | Ajustements onglet Flamme : états des membres, groupe incomplet, niveau simple | **Bêta** |
| 15 | Installation de l'app (PWA) : manifeste, icônes, service worker, invitation à installer à l'entrée | **Bêta** (ajout validé le 28/12/2026) |
| 16 | **Messages vocaux** (60 s max, 2 Mo max, privés + groupe, citation, nettoyage 24 h) | **Bêta** (ajout validé le 29/12/2026) |
| 17 | **Vues de story** (auteur uniquement : liste + horodatage, pause progression) | **Bêta** (ajout validé le 29/12/2026) |
| 18 | **Notifications internes complètes** (message, vocal, vue_story, temps réel, marquage lu, nettoyage 7 j) | **Bêta** (ajout validé le 29/12/2026) |

**Hors bêta — repoussé en V2 (voir `BACKLOG.md`)** : vidéos, stickers, photos et vidéos dans les
messages, récompenses et badges, classement, appels audio / vidéo, notifications push, présence en ligne,
accusés de lecture, thèmes, tags de profil étendus, récupération de compte.

**Ajoutés le 29/12/2026 (validé par l'utilisateur)** : messages vocaux (60 s max, 2 Mo max, privés + groupe), vues de story (auteur uniquement), notifications internes (message, vocal, vue_story) — implémentés ensemble sur branche `vocal-vues-notifications`.

**Maquettes du cahier des charges** : on suit le **texte**, avec l'ajout validé de l'onglet **Stories**
(25/12/2026). Les maquettes servent d'inspiration pour le style ; on ignore ce qu'elles montrent en plus
du texte (appels, classement, onglet Publications) et leurs chiffres inventés.

## 6. Règles détaillées

### Profil
- Pseudo unique (3 à 20 caractères), nom affiché et bio facultatifs, avatar (image).
- **Avatar** : image compressée dans le navigateur (carré 256 × 256, ~100 Ko max).
- **Statistiques réelles** : nombre d'amis, jours de flamme validés, groupe actuel.
- **Confidentialité** :
  - tout utilisateur connecté peut chercher un pseudo et voir **pseudo + avatar** pour envoyer une demande ;
  - **bio, statistiques, dragon et stories actives** : visibles par « tout le monde » ou « mes amis seulement »
    (réglage ; **par défaut : mes amis seulement**).

### Amis
- Demande d'ami : envoyée → en attente ; le destinataire **accepte** ou **refuse** ; l'expéditeur peut **annuler**.
- Amitié symétrique ; on peut **retirer un ami**.
- **Suggestions** : amis en commun (au moins 1), sans données extérieures.
- **Bloquer** : plus de demande, plus de message, plus de story visible, profil inaccessible ;
  la personne bloquée ne voit plus rien de toi non plus. Déblocage possible.
- **Signaler** : enregistre un signalement (personne signalée + motif) ; consultable dans Supabase pour l'instant.

### Stories
- Formats bêta : **texte** (300 caractères max) et **photo** (max 3 Mo, compressée à 1080 px de large avant envoi).
- **Durée** : 24 h après publication (`expire_at = créé + 24 h`), puis suppression de l'entrée **et** du fichier.
- **Visibilité** : amis acceptés uniquement, jamais publique. Un non-ami ne peut rien voir (vérifié côté serveur).
- **Affichage dans la liste** (ajout validé le 27/12/2026) : l'anneau autour de l'avatar est
  divisé en autant de segments que de stories actives de la personne (segment coloré = story non vue,
  gris = déjà vue). La liste ne dévoile aucun contenu : toutes les stories d'une personne
  s'ouvrent uniquement quand on touche sa ligne, dans la visionneuse.
- **Visionneuse** : barre de progression divisée en autant de segments que de stories (6 s chacune).
  Pour une story **photo avec texte**, la légende est affichée **en bas**, sous la photo.
  Les heures sont relatives : « à l'instant », « il y a X min », « il y a X h ».
- **Vues** : enregistrée une fois par spectateur ; compteur et liste des vues visibles **uniquement par l'auteur**.
- L'auteur peut **supprimer** sa story avant l'expiration.
- **Répondre / réagir** à une story = envoyer un message privé à l'auteur (avec la mention « Réponse à ta story »),
  depuis la liste des stories ou la visionneuse ; le message arrive dans la conversation privée (étape 6).
- Suppression automatique des stories expirées (entrées + fichiers).

### Messages (privés et Groupe Flamme)
- Types bêta : **texte** (1 à 500 caractères, retours à la ligne conservés) et **emoji** (simples caractères dans le texte).
- **Conversations** : privée à deux (uniquement entre **amis acceptés**) ou Groupe Flamme (4 membres).
- **Expiration** : chaque message expire **24 h après son envoi** (`expire_at = envoyé + 24 h`), lu ou non,
  de la même façon pour l'expéditeur et tous les destinataires, puis il est **supprimé réellement**.
- Le **chat du Groupe Flamme** suit la même règle (changement par rapport au chat actuel qui garde tout).
- **Non-lus** : compteur par conversation, pastille sur l'onglet Messages.
- **Affichage des messages reçus** (corrigé le 27/12/2026) : chaque message reçu affiche la photo de profil
  de l'expéditeur dans un petit rond de 28 px (ou l'initiale de son pseudo s'il n'a pas de photo) et son
  pseudo au-dessus de la bulle. Les messages suivants du même auteur dans les 5 minutes sont regroupés
  (avatar et pseudo affichés sur le premier).
- **Blocage** : impossible d'écrire à quelqu'un qui nous a bloqués (ou qu'on a bloqués) ; la conversation
  privée et son historique deviennent aussi illisibles (vérifié côté serveur).
- Envoi et lecture interdits aux non-amis pour une conversation privée (vérifié côté serveur).
- **Répondre à un message** (ajout validé le 26/12/2026) : toucher une bulle la cite dans la réponse
  (barre « Réponse à … » au-dessus de la saisie, citation affichée dans la bulle envoyée).
- **Réponse à une story** : depuis la liste des stories ou la visionneuse, la réponse part comme
  message privé à l'auteur avec la mention « Réponse à ta story » (1 à 500 caractères ; story expirée refusée).
- **Nettoyage automatique** : une fonction planifiée toutes les 10 minutes supprime réellement les
  stories expirées (entrée + photo stockée) et les messages expirés, en plus de leur masquage immédiat à l'écran.

### Groupe Flamme et dragon
- **4 membres exactement**. Chaque membre vaut **25 %** ; une validation par membre et par jour de référence ;
  100 % = flamme du jour validée.
- **Jour de référence** : minuit **heure de Paris** (`Europe/Paris`), déjà en place dans le code.
- **Groupe incomplet** (départ ou suppression d'un compte) : les places libres comptent 0 %, la flamme ne peut
  pas être validée (il faut 4 validations), les membres restants peuvent inviter un remplaçant avec le code.
- **Gestion du groupe** (ajout validé le 27/12/2026) : le créateur peut **retirer un autre membre** (jamais
  lui-même) après confirmation ; tout membre peut **quitter le groupe**. Si le créateur part, le rôle passe au
  plus ancien membre restant ; si le dernier membre part, le groupe est supprimé (chat, flammes et suivi de
  mascotte compris). Un membre retiré ou parti perd immédiatement l'accès au groupe et à son chat (vérifié
  côté serveur).
- **Onglet Flamme** (refonte validée le 27/12/2026, fidèle à la maquette mobile) : thème sombre violet/orange,
  en-tête « 🔥 Flamme — Ton cercle d'amis » avec raccourcis Amis et Réglages, héros mascotte centré avec badge
  « ⭐ NIVEAU XX », carte mascotte (nom, jours de flamme validés + prochain stade, pastille de série), carte
  « Flamme collective » (grand pourcentage, jauge, message, bouton « 🔥 Participer à la flamme › »), carte
  « Ton groupe » (N/4 membres, bouton « Inviter un ami » qui ouvre le code d'invitation, grille de 4 membres
  avec photo ou initiale colorée, statut réel « A flambé » / « En attente », places libres, ligne « Chat du
  groupe › », action discrète « Quitter le groupe »). Sans groupe : formulaires sombres pour créer ou rejoindre.
  Les statuts affichent uniquement la flamme réelle du jour (pas de fausse présence « en ligne », hors bêta/V2).
- **Dragon** : 5 stades selon les jours de flamme validés (seuils actuels conservés :
  1 jour = Bébé dragon, 3 = Jeune dragon, 7 = Dragon vétéran, 14 = Dragon légendaire).
- **Niveau simple** : nombre de jours de flamme validés, affiché sur le Profil (« Niv. X » + barre vers le
  stade suivant) et sur l'onglet Flamme (badge « ⭐ NIVEAU XX » à deux chiffres).
- **États d'un membre** : `validé` (a validé aujourd'hui), `à valider` (pas encore aujourd'hui),
  `en retard` (n'a pas validé hier), `indisponible` (compte supprimé).
- Récompenses, badges, historique détaillé : hors bêta (V2).

### Notifications internes (bêta)
- Pastilles dans les onglets : demandes d'amis en attente (Amis), messages non lus (Messages).
- **Rappel de flamme** dans l'onglet Flamme si le membre n'a pas encore validé (« Il reste X h avant minuit »).
- Pas de notifications push en bêta (V2).

### Application installable (PWA, ajout validé le 28/12/2026)
- Flamme est une **application web installable** sur Android (Chrome) et sur ordinateur (Chrome / Edge),
  sans passer par un magasin d'applications et sans service payant : `manifest.json`, icônes 192 px, 512 px
  et maskable, `service worker` minimal (réseau d'abord, copie de secours hors ligne des fichiers de l'app).
- **À l'entrée dans l'app**, une fenêtre « Installer Flamme » propose d'installer l'application
  (boutons **Installer** et **Plus tard**, croix de fermeture, Échap ou clic à côté). Le bouton Installer
  déclenche la vraie boîte d'installation du navigateur.
- Sur **iPhone** (pas de boîte native), la fenêtre affiche le mode d'emploi : Partager → « Sur l'écran d'accueil ».
- **Plus tard** reporte l'invite de 24 h ; une fois l'application installée (ou ouverte en mode application),
  l'invite ne s'affiche plus. L'installation ne bloque jamais l'utilisation de Flamme.
- Pas de notifications push : elles restent en V2 (voir `BACKLOG.md`).

## 7. Décisions de l'étape 0 (à confirmer)

| Sujet | Choix retenu pour la bêta | État |
|---|---|---|
| Fuseau et remise à zéro quotidienne | minuit heure de Paris (déjà en place dans le code) | ✅ confirmé (23/12/2026) |
| Story photo | 3 Mo max, compressée à 1080 px avant envoi | ✅ confirmé (23/12/2026) |
| Suppression automatique 24 h | **partout** : stories, messages privés ET chat du Groupe Flamme — l'entrée **et** le fichier stocké sont réellement supprimés par le serveur (pas seulement cachés à l'écran) | ✅ confirmé (23/12/2026) |
| Story texte | 300 caractères max | ✅ confirmé (23/12/2026) |
| Messages texte | 1 à 500 caractères, retours à la ligne conservés | ✅ confirmé (23/12/2026) |
| Répondre à un message | toucher une bulle la cite dans la réponse envoyée | ✅ confirmé (26/12/2026) |
| Groupe incomplet | places libres à 0 %, la flamme ne peut pas être validée, remplaçant via le code | ✅ confirmé (23/12/2026) |
| Retirer un membre / quitter le groupe | créateur seul peut retirer un autre membre ; tout membre peut partir ; départ du créateur = rôle transmis au plus ancien membre restant ; dernier membre = groupe supprimé | ✅ confirmé (27/12/2026) |
| Installation de l'application | PWA installable (manifeste, icônes, service worker) ; fenêtre « Installer Flamme » à l'entrée (Installer / Plus tard) ; iPhone : Partager → « Sur l'écran d'accueil » ; report de 24 h après « Plus tard » | ✅ confirmé (28/12/2026) |
| Expiration 24 h du chat du Groupe Flamme | oui, comme les messages privés | ✅ confirmé (23/12/2026, « suppression automatique de partout après 24 h ») |
| Vocaux, vidéos, stickers, récompenses, notifications push | hors bêta → V2 (sauf vocaux ajoutés le 29/12) | validé (version bêta) |
| Maquettes | 5 onglets (Stories validé le 25/12/2026, onglet Flamme validé le 27/12/2026) ; pas d'appels, pas de classement, pas de publications | validé |
| Affichage des stories | Anneau d'avatar divisé en autant de segments que de stories (coloré = non vue, gris = vue) ; contenu visible seulement au clic dans la visionneuse ; légende d'une photo en bas | ✅ confirmé (27/12/2026) |
| Messages vocaux | 60 s max, 2 Mo max, bucket `vocaux`, privés + groupe, citation « 🎤 Message vocal », nettoyage 24 h | ✅ confirmé (29/12/2026) |
| Vues de story | Auteur uniquement, modal avec liste (avatar, pseudo, « Vu le jj/mm/aaaa à HH:MM »), pause progression | ✅ confirmé (29/12/2026) |
| Notifications internes | Types message/vocal/vue_story, cloche+badge, panneau, temps réel, marquage lu (panneau + conversation), nettoyage 7 j | ✅ confirmé (29/12/2026) |

## 8. Critères d'acceptation (bêta)

| ID | Test de validation |
|---|---|
| A1 | Aucun écran Accueil séparé, aucun fil d'actualité. |
| A2 | La navigation comporte exactement 5 onglets : Messages, Amis, Flamme, Stories, Profil. |
| A3 | Un non-ami ne peut pas consulter une story privée (vérifié côté serveur). |
| A4 | Une story expire 24 h après publication (et le fichier est supprimé). |
| A5 | Un message expire 24 h après son envoi (et le fichier éventuel est supprimé). |
| A6 | L'expiration est identique pour l'expéditeur et tous les destinataires. |
| A7 | (bêta) On peut envoyer et recevoir des messages texte et emoji ; vocaux et stickers → V2. |
| A8 | Les Groupes Flamme sont limités à 4 membres. |
| A9 | Chaque validation quotidienne ajoute exactement 25 points de pourcentage. |
| A10 | Un membre ne peut pas valider plusieurs fois pour la même journée de référence. |
| A11 | Le profil et les statistiques affichent uniquement les données réelles du compte. |
| A12 | Bloquer, retirer un ami et signaler sont accessibles et fonctionnels. |
| A13 | L'onglet Flamme reprend la maquette mobile (en-tête, mascotte + niveau, flamme collective, carte groupe 4/4 avec avatars et statuts réels, chat du groupe) sans débordement horizontal. |
| A14 | Le créateur peut retirer un autre membre, tout membre peut quitter le groupe ; le départ du créateur transmet le rôle et le départ du dernier membre supprime le groupe et son chat (vérifié côté serveur). |
| A15 | L'anneau d'avatar d'un ami comporte un segment par story active ; une story photo affiche sa légende en bas. |
| A16 | L'app est installable (manifeste, icônes, service worker) et, à l'entrée, propose de l'installer ; « Plus tard » reporte l'invite de 24 h et l'installation ne bloque jamais l'app. |
| A17 | On peut enregistrer, écouter, annuler et envoyer un vocal (max 60 s, 2 Mo) en privé et en groupe ; citation « 🎤 Message vocal » ; nettoyage 24 h. |
| A18 | L'auteur d'une story voit « 👁 N », ouvre la liste des vues (avatar, pseudo, date/heure) ; progression en pause ; non-auteur ne voit rien. |
| A19 | Cloche + badge + panneau notifications (message, vocal, vue_story), temps réel, clic → conversation ou vues, lu à l'ouverture, nettoyage 7 j. |

## 9. Stack et contraintes

- **Front** : HTML / CSS / JavaScript simple, sans framework ; **Supabase** (comptes, base, temps réel, stockage) ; **Netlify**. Application installable (PWA) sans dépendance ni build.
- **Coût** : 0 €/mois. Stockage Supabase inclus : **1 Go** → d'où les limites strictes et le nettoyage automatique à 24 h.
- **Design** : mobile-first Android, thème sombre violet / orange (identité actuelle), cartes arrondies, halos,
  mascotte dragon ; les maquettes du cahier des charges servent de référence d'esprit, et l'onglet Flamme suit
  la maquette validée le 27/12/2026.
- **Langue** : français. **Dates** : `jj/mm/aaaa`.

## 10. Étapes de la version bêta

| # | Étape | Résultat attendu | Séances (1 h) |
|---|---|---|---|
| 0 | Décisions & papiers | PRD bêta, backlog, avancement à jour | 1 (fait) |
| 1 | Squelette 4 onglets | Barre du bas, dernier onglet mémorisé, onglet Flamme = existant, 3 écrans « bientôt » | 3 |
| 2 | Profil | Avatar, nom affiché, bio, statistiques réelles, confidentialité de base | 4 |
| 3 | Amis | Recherche, demandes, liste, suggestions, retirer un ami | 5 |
| 4 | Bloquer & signaler | Bloquer / débloquer, signalement enregistré | 3 |
| 5 | Stories | Texte puis photo, 24 h, vues, privées amis, réponse privée, nettoyage | 5 |
| 6 | Messagerie texte | Conversations privées + Groupe Flamme, non-lus, expiration 24 h réelle | 7 |
| 7 | Finitions Flamme + notifications internes | États des membres, groupe incomplet, niveau, pastilles, rappel de flamme | 3 |
| 8 | Tests & mise en ligne bêta | Tests Android, réseau lent, accès non-autorisés, suppression 24 h, test à 2–3 | 3 |

**Total : environ 30 à 35 séances d'une heure** (≈ 5 semaines à 1 h/jour), hors imprévus.
