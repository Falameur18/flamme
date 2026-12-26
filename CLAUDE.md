# CLAUDE.md – Règles du projet Flamme

## Le projet
App web « Flamme » : groupes de 4 amis, flamme quotidienne (25 % par membre, 100 % =
flamme du jour validée), mascotte qui évolue, chat de groupe.
La source de vérité est `docs/PRD.md`. Les idées hors V1 vont dans `docs/BACKLOG.md`.

## Stack (à ne pas changer sans l'accord de l'utilisateur)
- Front : HTML / CSS / JavaScript simple, sans framework ni build (SDK Supabase JS via CDN)
- Back / données : Supabase (comptes, Postgres, temps réel) — projet `Flamme`
- Hébergement : Netlify
- Coût cible : 0 €/mois

## Périmètre
- Rien hors `docs/PRD.md`. Toute idée nouvelle va dans `docs/BACKLOG.md`, pas dans le code.
- Depuis le 23/12/2026 : le PRD de la **version bêta** (réseau social privé : 5 onglets dont Stories, profil, amis,
  bloquer/signaler, stories texte + photo 24 h, messages privés + Groupe Flamme texte 24 h,
  notifications internes) remplace la V1. Ce qui est hors bêta est listé dans `docs/BACKLOG.md` (V2).
- Pas de dépendance, de service payant ou d'outil en plus sans accord explicite.

## Façon de travailler
1. Plan d'abord : annoncer ce qu'on va faire avant de coder.
2. Une fonctionnalité par pull request, depuis une branche dédiée créée à partir de `main`.
3. Jamais de modification directe sur `main` : tout passe par une PR validée par l'utilisateur.
4. Mettre à jour `docs/AVANCEMENT.md` à la fin de chaque étape ou session.
5. L'utilisateur débute en code : expliquer simplement, sans jargon, une question à la fois.

## Sécurité
- Jamais de clé secrète (service_role, mot de passe, token) dans le code, le dépôt ou la conversation.
- Seules les clés publiques (URL Supabase + clé anon/publishable) vont côté client.
- `.env` et `.env.local` sont ignorés par Git.
- RLS activée sur toutes les tables Supabase : chaque utilisateur n'accède qu'à ce qu'il doit.

## Conventions
- Langue de l'interface : français.
- Dates affichées : `jj/mm/aaaa` ; la semaine commence le lundi.
- Montants éventuels : en euros, format `0,00 €`.
- Mobile-first (Android), puis PC. Style fun, coloré, mascotte mignonne.
- Code court, lisible, commenté simplement.
