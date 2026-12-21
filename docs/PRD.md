# PRD – Flamme (nom provisoire)

## Objectif
Une app web où des groupes de 4 amis entretiennent une flamme quotidienne : chaque membre « flamme » une fois par jour pour faire évoluer une mascotte commune, et à 100 % la flamme du jour est validée.

## Utilisateurs finaux
- **Moi et mes potes (lycée) — ~50 utilisateurs la 1re année.** Problème : garder une habitude quotidienne de discussion fun en petit groupe. L'app fait gagner un rituel de groupe et une mascotte commune à faire évoluer.
- **Grand public (plus tard, V2+).** Même besoin, à plus grande échelle.

## Fonctionnalités V1 (5 maximum)
1. **Comptes** — inscription / connexion avec pseudo et mot de passe.
2. **Groupes de 4** — créer un groupe (4 places maximum) ou rejoindre avec un code d'invitation.
3. **Flamme quotidienne** — chaque membre peut « flammer » une fois par jour : +25 %. À 100 %, la flamme du jour est validée pour le groupe.
4. **Mascotte** — évolue par stades simples selon les jours de flamme validés.
5. **Chat de groupe** — messages dans le groupe, en temps réel.

## Hors cadre (volontairement repoussé en V2)
- Chat individuel (DM) — coûteux (notifications, blocage/signalement) et contourne le rituel de groupe.
- Groupes de plus de 4 — à tester plus tard avec des pourcentages proportionnels.
- Stories.
- Demandes d'amis — remplacées en V1 par le code d'invitation.
- Notifications push.
- Mascotte animée / 3D.
- Monétisation (petits systèmes payants).

## V2 (après la mise en ligne)
- Chat individuel.
- Taille de groupe ajustable (5-6) avec pourcentages proportionnels.
- Stories.
- Notifications push.
- Monétisation (petits systèmes payants).

## Niveau d'ambition
- **Usage :** ~50 utilisateurs la 1re année, quelques groupes actifs au lycée.
- **Perte de données : grave** — les données sont stockées côté serveur, pas seulement dans le navigateur.

## Stack
- **Front :** HTML / CSS / JavaScript simple, sans framework (SDK Supabase JS via CDN). Zéro installation, zéro build. Alternative : React (plus puissant, mais nécessite Node et une étape de build).
- **Back / données :** Supabase (comptes, base de données Postgres, temps réel pour le chat). Nécessaire car comptes + données partagées + perte de données grave. Alternative : Firebase. Offre gratuite : 50 000 utilisateurs actifs/mois, 500 Mo.
- **Hébergement :** Netlify (gratuit). Alternative : Vercel ou Cloudflare Pages.
- **Coût mensuel total : 0 €.** À noter : un projet Supabase gratuit peut être mis en pause après une longue inactivité — sans risque avec des utilisateurs quotidiens.

## Design
- **Style :** fun, coloré, chaleureux ; mascotte mignonne style cartoon ; mobile-first (Android) puis PC.
- **Références :** Snapchat (flammes, stories), Duolingo (mascotte, série). Aucune image dans `Ressources/` pour l'instant.
