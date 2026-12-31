// Flamme – logique de l'app
// Phase 1 : comptes (inscription, connexion, déconnexion, session conservée).
// Phase 2 : groupes de 4 (créer, code d'invitation, rejoindre, membres).
// Bêta, étape 1 : barre des 4 onglets (Messages, Amis, Flamme, Profil), dernier onglet mémorisé.
// Bêta, étape 2 : profil (avatar, nom affiché, bio, statistiques réelles, confidentialité de base).
// Bêta, étape 3 : amis (recherche par pseudo, demandes, suggestions, liste et retrait).
// Bêta, étape 4 : bloquer et signaler (depuis l'onglet Amis, blocages listés dans le Profil).
// Bêta, étape 5 : stories (texte + photo 24 h, visionneuse plein écran).
// Bêta, étape 6 : messagerie (discussions privées + Groupe Flamme, 24 h, réponses, non lus).
// Ajouts : messages vocaux (60 s max), liste des vues d'une story (auteur), notifications internes.
(function () {
  "use strict";

  // --- Configuration ---
  const { SUPABASE_URL, SUPABASE_KEY } = window.FLAMME_CONFIG;
  const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

  // Supabase Auth fonctionne avec un email : on en fabrique un à partir du pseudo.
  // Exemple : "Falameur18" -> "falameur18@flamme.app" (invisible pour l'utilisateur).
  const DOMAINE_EMAIL = "flamme.app";
  const REGEX_PSEUDO = /^[A-Za-z0-9_]{3,20}$/;
  const REGEX_CODE = /^[A-Z0-9]{6}$/;
  const MAX_MEMBRES = 4;

  // Profil (bêta, étape 2).
  const MAX_NOM_PROFIL = 30;
  const MAX_BIO_PROFIL = 120;
  const TAILLE_AVATAR = 256;
  const QUALITE_AVATAR = 0.85;
  const POIDS_MAX_SOURCE_AVATAR = 15 * 1024 * 1024;

  const $ = (id) => document.getElementById(id);

  // Les 5 stades de la mascotte (images dans assets/mascotte/).
  const IMAGES_MASCOTTE = {
    1: "assets/mascotte/stade-1.webp",
    2: "assets/mascotte/stade-2.webp",
    3: "assets/mascotte/stade-3.webp",
    4: "assets/mascotte/stade-4.webp",
    5: "assets/mascotte/stade-5.webp"
  };
  // On précharge les images pour que l'animation plein écran soit instantanée.
  Object.keys(IMAGES_MASCOTTE).forEach((stade) => {
    const image = new Image();
    image.src = IMAGES_MASCOTTE[stade];
  });

  // Les 5 stades du dragon (mêmes seuils que le serveur) pour la carte du profil.
  const STADES_DRAGON = [
    { stade: 1, min: 0, nom: "Œuf" },
    { stade: 2, min: 1, nom: "Bébé dragon" },
    { stade: 3, min: 3, nom: "Jeune dragon" },
    { stade: 4, min: 7, nom: "Dragon vétéran" },
    { stade: 5, min: 14, nom: "Dragon légendaire" }
  ];

  const ecrans = {
    inscription: $("ecran-inscription"),
    connexion: $("ecran-connexion"),
    connecte: $("ecran-connecte")
  };

  let utilisateurCourant = null;
  let groupeActuel = null;
  let etatFlamme = null;
  let canalFlamme = null;
  let etatMascotte = null;
  let animationMascotteEnCours = false;
  let minuteursMascotte = [];
  let minuteurFermetureMascotte = null;
  let canalMessages = null;            // Temps réel global des messages (toutes conversations)
  let minuteurMessagesTempsReel = null; // Regroupe les rafraîchissements des messages (250 ms)
  let minuteurExpirationMessages = null; // Retire les bulles expirées pendant que le chat est ouvert
  let jetonMessages = 0;               // Ignore les réponses destinées à une conversation déjà fermée
  let messagesChat = [];               // Messages de la conversation ouverte (privée ou groupe)
  let idsMessagesAffiches = new Set();
  let premierChargementMessages = true;
  let chatActif = null;                // Conversation ouverte { type, conversationId, ... } (ou null)
  let reponseCible = null;             // Message précis auquel on répond { id, pseudo, extrait }
  // Liste des conversations (onglet Messages) et pastille de non-lus.
  let conversations = null;            // { discussions: [], groupes: [] } reçu de mes_conversations()
  let conversationsChargees = false;
  let conversationsErreur = false;
  let jetonConversations = 0;
  let filtreMessages = "discussions";  // Sous-onglet affiché : "discussions" ou "groupes"
  // Messages vocaux (enregistrement dans la conversation ouverte)
  const MAX_VOCAL_SECONDES = 60;
  const MAX_VOCAL_OCTETS = 2 * 1024 * 1024;
  let vocalEnregistreur = null;
  let vocalFlux = null;
  let vocalMorceaux = [];
  let vocalDebut = 0;
  let vocalDureeSecondes = 0;
  let vocalMinuteur = null;
  let vocalBlob = null;
  let vocalUrlApercu = null;
  let vocalEtat = "inactif";         // "inactif" | "demande" | "enregistrement" | "pret" | "envoi"
  let vocalAnnule = false;
  let vocalJeton = 0;                // Ignore une demande de micro / un envoi d'une conversation déjà quittée
  // Onde vocale : capture du volume en direct, cache des ondes par URL de vocal.
  const NB_BARRES_VOCAL = 30;
  let vocalOnde = { contexte: null, analyseur: null, source: null, minuteur: null, niveaux: [], tampon: [] };
  const vocalOndesCache = Object.create(null); // url -> niveaux[] | Promise | false (échec)
  let contexteDecodageAudio = null;
  // Notifications internes
  let notifications = { non_lues: 0, notifications: [] };
  let notificationsChargees = false;
  let jetonNotifications = 0;
  let canalNotifications = null;
  let minuteurNotificationsTempsReel = null;
  let notifsOuvert = false;
  let focusAvantNotifs = null;
  let profil = null;
  let profilFormulaireModifie = false;
  let envoiAvatarEnCours = false;
  let visibiliteEnCours = false;

  // --- Petits utilitaires d'affichage ---
  function montrerEcran(nom) {
    if (nom !== "connecte") {
      document.body.classList.remove("dans-groupe");
      document.body.classList.remove("profil-ouvert");
      document.body.classList.remove("amis-ouvert");
      document.body.classList.remove("stories-ouvert");
      document.body.classList.remove("messages-ouvert");
      document.body.classList.remove("flamme-ouverte");
    }
    Object.keys(ecrans).forEach((cle) => {
      ecrans[cle].classList.toggle("cache", cle !== nom);
    });
    window.scrollTo(0, 0);
  }

  // Classe de base d'un message (ex. "fl-toast", "fl-dialogue-message") :
  // on la garde pour que le thème sombre continue de s'appliquer aux pastilles.
  function classesBaseMessage(element) {
    return Array.from(element.classList).filter((classe) =>
      classe !== "message" && classe !== "erreur" && classe !== "succes"
    );
  }

  function afficherMessage(element, texte, type) {
    element.textContent = texte;
    element.className = ["message"].concat(classesBaseMessage(element), type ? [type] : []).join(" ");
  }

  function viderMessage(element) {
    element.textContent = "";
    element.className = ["message"].concat(classesBaseMessage(element)).join(" ");
  }

  // Affiche une confirmation qui s'efface toute seule au bout de quelques secondes.
  // Sur la page compacte du groupe, ces messages sont des pastilles flottantes :
  // ils ne doivent pas rester posés sur les membres.
  const minuteriesToast = {};
  function afficherToast(element, texte, type, duree) {
    if (minuteriesToast[element.id]) {
      clearTimeout(minuteriesToast[element.id]);
    }
    afficherMessage(element, texte, type);
    minuteriesToast[element.id] = setTimeout(() => {
      viderMessage(element);
      delete minuteriesToast[element.id];
    }, duree || 3000);
  }

  function emailDepuisPseudo(pseudo) {
    return pseudo.toLowerCase() + "@" + DOMAINE_EMAIL;
  }

  function activerBouton(bouton, actif, textePendant) {
    if (actif) {
      bouton.disabled = false;
      if (bouton.dataset.texte) {
        bouton.textContent = bouton.dataset.texte;
        delete bouton.dataset.texte;
      }
    } else {
      bouton.dataset.texte = bouton.textContent;
      bouton.disabled = true;
      bouton.textContent = textePendant;
    }
  }

  // --- Navigation entre les écrans ---
  // L'app s'ouvre directement sur la connexion ; l'inscription est à un clic.
  document.querySelectorAll("[data-vers]").forEach((bouton) => {
    bouton.addEventListener("click", () => {
      const cible = bouton.getAttribute("data-vers");
      viderMessage(cible === "connexion" ? $("msg-connexion") : $("msg-inscription"));
      montrerEcran(cible);
    });
  });

  document.querySelectorAll("[data-retour]").forEach((bouton) => {
    bouton.addEventListener("click", () => {
      viderMessage($("msg-inscription"));
      viderMessage($("msg-connexion"));
      montrerEcran(bouton.getAttribute("data-retour"));
    });
  });

  // --- Onglets principaux : Messages, Amis, Flamme, Stories, Profil ---
  const ONGLETS = ["messages", "amis", "flamme", "stories", "profil"];
  const ONGLET_DEFAUT = "messages";
  const CLE_ONGLET = "flamme_onglet";
  let ongletActif = null;

  // Se souvient du dernier onglet utilisé sur cet appareil (si le navigateur l'autorise).
  function lireOngletMemoire() {
    try {
      const valeur = localStorage.getItem(CLE_ONGLET);
      return ONGLETS.includes(valeur) ? valeur : null;
    } catch (erreur) {
      return null;
    }
  }

  function memoriserOnglet(nom) {
    try {
      localStorage.setItem(CLE_ONGLET, nom);
    } catch (erreur) {
      // Stockage indisponible : l'app s'ouvrira simplement sur l'onglet par défaut.
    }
  }

  function oublierOnglet() {
    try {
      localStorage.removeItem(CLE_ONGLET);
    } catch (erreur) {
      // Rien à faire.
    }
  }

  // La cloche de notifications est placée dans l'en-tête de l'onglet actif
  // (chaque thème sombre a son propre en-tête).
  function placerClocheNotifications(nom) {
    const bouton = $("btn-notifications");
    if (!bouton) return;
    const emplacement =
      document.querySelector('[data-notifs-onglet="' + nom + '"]') ||
      document.querySelector("[data-notifs-onglet]");
    if (emplacement && bouton.parentElement !== emplacement) {
      emplacement.appendChild(bouton);
    }
  }

  // Affiche le panneau demandé et met en évidence son bouton dans la barre du bas.
  function choisirOnglet(nom, memoriser) {
    if (!ONGLETS.includes(nom)) {
      nom = ONGLET_DEFAUT;
    }
    ongletActif = nom;
    if (memoriser !== false) {
      memoriserOnglet(nom);
    }
    ONGLETS.forEach((cle) => {
      const panneau = $("onglet-" + cle);
      if (panneau) {
        panneau.classList.toggle("cache", cle !== nom);
      }
    });
    document.querySelectorAll(".onglet").forEach((bouton) => {
      const actif = bouton.getAttribute("data-onglet") === nom;
      bouton.classList.toggle("actif", actif);
      if (actif) {
        bouton.setAttribute("aria-current", "page");
      } else {
        bouton.removeAttribute("aria-current");
      }
    });
    // Thèmes sombres : un seul onglet à la fois (Messages, Profil, Amis ou Stories).
    document.body.classList.toggle("profil-ouvert", nom === "profil");
    document.body.classList.toggle("amis-ouvert", nom === "amis");
    document.body.classList.toggle("stories-ouvert", nom === "stories");
    document.body.classList.toggle("messages-ouvert", nom === "messages");
    document.body.classList.toggle("flamme-ouverte", nom === "flamme");
    placerClocheNotifications(nom);
    // Si la visionneuse de story était restée ouverte, on la referme.
    if (nom !== "stories" && storyOuverte) {
      fermerStoryPleinEcran(false);
    }
    // Onglet Stories rouvert : on recharge mes statuts et ceux de mes amis.
    if (nom === "stories" && utilisateurCourant) {
      chargerStories(storiesChargees);
    }
    // Onglet Profil rouvert : on rafraîchit les statistiques réelles
    // (sans toucher au formulaire s'il est déjà chargé) et les comptes bloqués.
    if (nom === "profil" && utilisateurCourant) {
      if (profil) {
        chargerProfil(false);
      }
      chargerBloques();
    }
    // Onglet Amis rouvert : on recharge demandes, suggestions et amis.
    if (nom === "amis" && utilisateurCourant) {
      chargerAmis(amisCharges);
    }
    // Onglet Messages rouvert : on recharge discussions, groupes et non-lus.
    if (nom === "messages" && utilisateurCourant) {
      chargerConversations(conversationsChargees);
    }
    window.scrollTo(0, 0);
  }

  document.querySelectorAll(".onglet").forEach((bouton) => {
    bouton.addEventListener("click", () => {
      choisirOnglet(bouton.getAttribute("data-onglet"));
    });
  });

  // =====================================================================
  // COMPTES (Phase 1)
  // =====================================================================

  // --- Inscription ---
  $("form-inscription").addEventListener("submit", async (evenement) => {
    evenement.preventDefault();

    const message = $("msg-inscription");
    const bouton = $("btn-inscription");
    viderMessage(message);

    const pseudo = $("inscription-pseudo").value.trim();
    const motDePasse = $("inscription-mdp").value;
    const confirmation = $("inscription-mdp2").value;

    // 1. Vérifications côté navigateur (messages clairs)
    if (!REGEX_PSEUDO.test(pseudo)) {
      afficherMessage(message, "Le pseudo doit faire 3 à 20 caractères : lettres, chiffres ou _ (sans espace ni accent).", "erreur");
      $("inscription-pseudo").focus();
      return;
    }
    if (motDePasse.length < 6) {
      afficherMessage(message, "Le mot de passe doit contenir au moins 6 caractères.", "erreur");
      $("inscription-mdp").focus();
      return;
    }
    if (motDePasse !== confirmation) {
      afficherMessage(message, "Les deux mots de passe ne sont pas identiques.", "erreur");
      $("inscription-mdp2").focus();
      return;
    }

    activerBouton(bouton, false, "Création...");
    try {
      // 2. Le pseudo est-il libre ? (fonction sécurisée côté Supabase)
      const { data: dispo, error: erreurDispo } = await supabase.rpc("pseudo_disponible", { p_pseudo: pseudo });
      if (erreurDispo) {
        throw erreurDispo;
      }
      if (!dispo) {
        afficherMessage(message, "Ce pseudo est déjà pris. Choisis-en un autre.", "erreur");
        $("inscription-pseudo").focus();
        return;
      }

      // 3. Création du compte
      const { data, error } = await supabase.auth.signUp({
        email: emailDepuisPseudo(pseudo),
        password: motDePasse,
        options: { data: { pseudo: pseudo } }
      });

      if (error) {
        if (/already|registered|exists/i.test(error.message) || /database error/i.test(error.message)) {
          afficherMessage(message, "Ce pseudo est déjà pris. Choisis-en un autre.", "erreur");
        } else if (/password/i.test(error.message)) {
          afficherMessage(message, "Le mot de passe doit contenir au moins 6 caractères.", "erreur");
        } else if (/rate limit|too many/i.test(error.message)) {
          afficherMessage(message, "Trop d'essais d'affilée. Attends une minute puis réessaie.", "erreur");
        } else {
          afficherMessage(message, "Impossible de créer le compte pour le moment. Réessaie dans un instant.", "erreur");
        }
        return;
      }

      $("form-inscription").reset();

      if (data.session) {
        // Connecté automatiquement : onAuthStateChange affiche l'écran "connecté".
      } else {
        // Cas où la confirmation d'email serait encore active côté Supabase.
        afficherMessage(message, "Compte créé ! Tu peux te connecter.", "succes");
        setTimeout(() => {
          afficherMessage($("msg-connexion"), "Compte créé ! Connecte-toi.", "succes");
          montrerEcran("connexion");
        }, 1200);
      }
    } catch (erreur) {
      afficherMessage(message, "Oups, un problème est survenu. Vérifie ta connexion et réessaie.", "erreur");
    } finally {
      activerBouton(bouton, true);
    }
  });

  // --- Connexion ---
  $("form-connexion").addEventListener("submit", async (evenement) => {
    evenement.preventDefault();

    const message = $("msg-connexion");
    const bouton = $("btn-connexion");
    viderMessage(message);

    const pseudo = $("connexion-pseudo").value.trim();
    const motDePasse = $("connexion-mdp").value;

    if (!pseudo || !motDePasse) {
      afficherMessage(message, "Remplis ton pseudo et ton mot de passe.", "erreur");
      return;
    }
    if (!REGEX_PSEUDO.test(pseudo)) {
      afficherMessage(message, "Pseudo ou mot de passe incorrect.", "erreur");
      return;
    }

    activerBouton(bouton, false, "Connexion...");
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: emailDepuisPseudo(pseudo),
        password: motDePasse
      });

      if (error) {
        if (/rate limit|too many/i.test(error.message)) {
          afficherMessage(message, "Trop d'essais d'affilée. Attends une minute puis réessaie.", "erreur");
        } else {
          afficherMessage(message, "Pseudo ou mot de passe incorrect.", "erreur");
          $("connexion-mdp").value = "";
          $("connexion-mdp").focus();
        }
        return;
      }

      $("form-connexion").reset();
      // La connexion réussie déclenche onAuthStateChange -> écran "connecté".
    } catch (erreur) {
      afficherMessage(message, "Oups, un problème est survenu. Vérifie ta connexion et réessaie.", "erreur");
    } finally {
      activerBouton(bouton, true);
    }
  });

  // --- Déconnexion ---
  $("btn-deconnexion").addEventListener("click", async () => {
    const bouton = $("btn-deconnexion");
    activerBouton(bouton, false, "Déconnexion...");
    try {
      await supabase.auth.signOut();
      // onAuthStateChange repasse sur la connexion.
    } catch (erreur) {
      // Même en cas de souci réseau, on revient à la connexion.
      montrerEcran("connexion");
    } finally {
      activerBouton(bouton, true);
    }
  });

  // =====================================================================
  // GROUPES DE 4 (Phase 2)
  // =====================================================================

  // Traduit les erreurs renvoyées par les fonctions Supabase en messages clairs.
  function messageErreurGroupe(erreur) {
    const texte = erreur && erreur.message ? erreur.message : "";
    if (texte.indexOf("DEJA_DANS_UN_GROUPE") !== -1) return "Tu es déjà dans un groupe.";
    if (texte.indexOf("GROUPE_PLEIN") !== -1) return "Ce groupe est complet (4 membres max).";
    if (texte.indexOf("CODE_INVALIDE") !== -1) return "Ce code ne correspond à aucun groupe.";
    if (texte.indexOf("NOM_INVALIDE") !== -1) return "Le nom du groupe doit faire 1 à 30 caractères.";
    if (texte.indexOf("PAS_DE_GROUPE") !== -1) return "Tu n'es plus dans un groupe.";
    if (texte.indexOf("PAS_CREATEUR") !== -1) return "Seul le créateur du groupe peut retirer un membre.";
    if (texte.indexOf("MEMBRE_INTROUVABLE") !== -1) return "Ce membre n'est plus dans le groupe.";
    if (texte.indexOf("SOI_MEME") !== -1) return "Pour partir, utilise « Quitter le groupe ».";
    if (texte.indexOf("NON_CONNECTE") !== -1) return "Ta session a expiré. Reconnecte-toi.";
    return "Oups, un problème est survenu. Vérifie ta connexion et réessaie.";
  }

  // Charge le groupe de l'utilisateur connecté (ou constate qu'il n'en a pas).
  async function chargerGroupe() {
    if (!utilisateurCourant) {
      return;
    }
    desabonnerFlamme();
    etatFlamme = null;
    etatMascotte = null;
    try {
      // Le serveur renvoie le groupe du membre connecté et la liste des membres
      // (pseudo compris) sans exposer les profils des autres comptes.
      const { data: groupe, error: erreurGroupe } = await supabase.rpc("mon_groupe");

      if (erreurGroupe) {
        throw erreurGroupe;
      }

      if (!groupe) {
        groupeActuel = null;
      } else {
        groupeActuel = {
          id: groupe.id,
          nom: groupe.nom,
          code: groupe.code,
          createurId: groupe.createur_id || null,
          conversationId: groupe.conversation_id || null,
          membres: (groupe.membres || []).map((membre) => ({
            id: membre.id,
            pseudo: membre.pseudo || "?",
            avatarUrl: membre.avatar_url || ""
          }))
        };
      }
    } catch (erreur) {
      groupeActuel = null;
    }
    afficherGroupe();
    if (groupeActuel) {
      abonnerFlamme(groupeActuel.id);
      await chargerEtatFlamme();
    } else {
      etatFlamme = null;
      afficherEtatFlamme();
    }
    // La liste des conversations (dont le chat du groupe) est rechargée.
    if (utilisateurCourant) {
      chargerConversations(!!conversationsChargees);
    }
    // Le groupe (et donc les statistiques du profil) vient peut-être de changer.
    if (utilisateurCourant && profil) {
      chargerProfil(false);
    }
  }

  // Affiche soit les formulaires (pas de groupe), soit la carte du groupe.
  function afficherGroupe() {
    const blocSans = $("bloc-sans-groupe");
    const blocAvec = $("bloc-groupe");

    if (!groupeActuel) {
      if (chatActif && chatActif.type === "groupe") {
        fermerChatPlein(false);
      }
      blocSans.classList.remove("cache");
      blocAvec.classList.add("cache");
      return;
    }

    blocSans.classList.add("cache");
    blocAvec.classList.remove("cache");

    $("groupe-nom-affiche").textContent = groupeActuel.nom;
    $("groupe-nom-affiche").title = groupeActuel.nom;
    $("groupe-code-affiche").textContent = groupeActuel.code;
    $("groupe-nb").textContent = String(groupeActuel.membres.length);
    viderMessage($("msg-copier"));

    afficherMembres();
    majEnteteChat();
  }

  // Affiche les 4 places : membres présents (avatar, pseudo, statut du jour) puis places libres.
  const COULEURS_AVATAR_MEMBRE = ["#7c3aed", "#3b82f6", "#ec4899", "#f97316"];

  function afficherMembres() {
    // La déconnexion a pu arriver pendant un chargement : plus de groupe à afficher.
    if (!groupeActuel) {
      return;
    }
    const liste = $("liste-membres");
    if (!liste) {
      return;
    }
    liste.innerHTML = "";

    // Statuts "a flambé aujourd'hui" fournis par le serveur, associés par pseudo.
    const statuts = {};
    if (etatFlamme && Array.isArray(etatFlamme.membres_etat)) {
      etatFlamme.membres_etat.forEach((membre) => {
        statuts[membre.pseudo] = membre.a_flamme === true;
      });
    }
    const estCreateur = !!(utilisateurCourant && groupeActuel.createurId === utilisateurCourant.id);

    for (let i = 0; i < MAX_MEMBRES; i++) {
      const element = document.createElement("li");
      const membre = groupeActuel.membres[i];

      if (membre) {
        const estMoi = !!(utilisateurCourant && membre.id === utilisateurCourant.id);
        element.className = "fl-membre" + (estMoi ? " moi" : "");

        const enveloppe = document.createElement("span");
        enveloppe.className = "fl-membre-avatar-enveloppe";

        if (membre.avatarUrl) {
          const photo = document.createElement("img");
          photo.className = "fl-membre-avatar fl-membre-photo";
          photo.src = membre.avatarUrl;
          photo.alt = "";
          photo.loading = "lazy";
          enveloppe.appendChild(photo);
        } else {
          const initiale = document.createElement("span");
          initiale.className = "fl-membre-avatar";
          initiale.style.background = COULEURS_AVATAR_MEMBRE[i % COULEURS_AVATAR_MEMBRE.length];
          initiale.textContent = (membre.pseudo || "?").trim().charAt(0).toUpperCase() || "?";
          initiale.setAttribute("aria-hidden", "true");
          enveloppe.appendChild(initiale);
        }

        // Le créateur peut retirer les autres membres (jamais lui-même ici).
        if (estCreateur && !estMoi) {
          const retirer = document.createElement("button");
          retirer.type = "button";
          retirer.className = "fl-membre-retirer";
          retirer.dataset.retirerId = membre.id;
          retirer.dataset.retirerPseudo = membre.pseudo;
          retirer.setAttribute("aria-label", "Retirer @" + membre.pseudo + " du groupe");
          retirer.title = "Retirer du groupe";
          retirer.textContent = "×";
          enveloppe.appendChild(retirer);
        }
        element.appendChild(enveloppe);

        const pseudo = document.createElement("span");
        pseudo.className = "fl-membre-pseudo";
        pseudo.textContent = membre.pseudo;
        pseudo.title = membre.pseudo;
        element.appendChild(pseudo);

        const statut = document.createElement("span");
        const aFlamme = etatFlamme ? statuts[membre.pseudo] === true : false;
        statut.className = "fl-membre-statut" + (aFlamme ? " fait" : "");
        statut.innerHTML = '<span class="fl-point" aria-hidden="true"></span>';
        statut.appendChild(document.createTextNode(aFlamme ? "A flambé" : "En attente"));
        element.appendChild(statut);
      } else {
        element.className = "fl-membre fl-membre-libre";
        const enveloppe = document.createElement("span");
        enveloppe.className = "fl-membre-avatar-enveloppe";
        const vide = document.createElement("span");
        vide.className = "fl-membre-avatar fl-membre-vide";
        vide.textContent = "＋";
        vide.setAttribute("aria-hidden", "true");
        enveloppe.appendChild(vide);
        element.appendChild(enveloppe);

        const pseudo = document.createElement("span");
        pseudo.className = "fl-membre-pseudo";
        pseudo.textContent = "Place libre";
        element.appendChild(pseudo);

        const statut = document.createElement("span");
        statut.className = "fl-membre-statut";
        statut.textContent = "Inviter";
        element.appendChild(statut);
      }

      liste.appendChild(element);
    }
  }

  // --- Inviter un ami : ouvre le dialogue avec le code du groupe ---
  function ouvrirInviteFlamme() {
    if (!groupeActuel) return;
    viderMessage($("msg-copier"));
    $("fl-invite-dialogue").classList.remove("cache");
    $("btn-fermer-invite").focus({ preventScroll: true });
  }

  function fermerInviteFlamme() {
    $("fl-invite-dialogue").classList.add("cache");
  }

  $("btn-inviter-ami").addEventListener("click", ouvrirInviteFlamme);
  $("btn-fermer-invite").addEventListener("click", fermerInviteFlamme);
  $("btn-fermer-invite-x").addEventListener("click", fermerInviteFlamme);
  $("fl-invite-dialogue").addEventListener("click", (evenement) => {
    if (evenement.target === $("fl-invite-dialogue")) fermerInviteFlamme();
  });
  document.addEventListener("keydown", (evenement) => {
    if (evenement.key === "Escape" && !$("fl-invite-dialogue").classList.contains("cache")) {
      fermerInviteFlamme();
    }
  });

  // --- Retirer un membre (créateur) / quitter le groupe (tout le monde) ---
  let actionGroupeEnAttente = null;

  function fermerConfirmFlamme() {
    actionGroupeEnAttente = null;
    $("fl-confirm-dialogue").classList.add("cache");
    viderMessage($("fl-confirm-message"));
  }

  function ouvrirConfirmFlamme(action) {
    actionGroupeEnAttente = action;
    viderMessage($("fl-confirm-message"));
    if (action.type === "retirer") {
      $("fl-confirm-titre").textContent = "Retirer ce membre ?";
      $("fl-confirm-texte").textContent = "@" + action.pseudo + " sera retiré du groupe et ne verra plus le chat du groupe.";
      $("btn-confirm-valider").textContent = "Retirer";
    } else {
      $("fl-confirm-titre").textContent = "Quitter le groupe ?";
      const estCreateur = !!(utilisateurCourant && groupeActuel && groupeActuel.createurId === utilisateurCourant.id);
      const autres = groupeActuel ? groupeActuel.membres.filter((m) => !utilisateurCourant || m.id !== utilisateurCourant.id).length : 0;
      if (estCreateur && autres > 0) {
        $("fl-confirm-texte").textContent = "Tu es le créateur : le groupe continuera avec les autres membres, qui deviendront à leur tour créateur.";
      } else if (autres === 0) {
        $("fl-confirm-texte").textContent = "Tu es le dernier membre : le groupe, ses flammes et son chat seront supprimés.";
      } else {
        $("fl-confirm-texte").textContent = "Tu ne feras plus partie du groupe et tu ne verras plus son chat.";
      }
      $("btn-confirm-valider").textContent = "Quitter";
    }
    $("fl-confirm-dialogue").classList.remove("cache");
    $("btn-confirm-annuler").focus({ preventScroll: true });
  }

  $("liste-membres").addEventListener("click", (evenement) => {
    const bouton = evenement.target.closest(".fl-membre-retirer");
    if (bouton) {
      ouvrirConfirmFlamme({
        type: "retirer",
        membreId: bouton.dataset.retirerId,
        pseudo: bouton.dataset.retirerPseudo || "?"
      });
      return;
    }
    if (evenement.target.closest(".fl-membre-libre")) {
      ouvrirInviteFlamme();
    }
  });

  $("btn-quitter-groupe").addEventListener("click", () => {
    if (!groupeActuel) return;
    ouvrirConfirmFlamme({ type: "quitter" });
  });

  $("btn-confirm-annuler").addEventListener("click", fermerConfirmFlamme);
  $("fl-confirm-dialogue").addEventListener("click", (evenement) => {
    if (evenement.target === $("fl-confirm-dialogue")) fermerConfirmFlamme();
  });
  document.addEventListener("keydown", (evenement) => {
    if (evenement.key === "Escape" && !$("fl-confirm-dialogue").classList.contains("cache")) {
      fermerConfirmFlamme();
    }
  });

  $("btn-confirm-valider").addEventListener("click", async () => {
    if (!actionGroupeEnAttente) return;
    const action = actionGroupeEnAttente;
    const bouton = $("btn-confirm-valider");
    bouton.disabled = true;
    viderMessage($("fl-confirm-message"));
    try {
      let erreur = null;
      if (action.type === "retirer") {
        const reponse = await supabase.rpc("retirer_membre_groupe", { p_membre_id: action.membreId });
        erreur = reponse.error;
      } else {
        const reponse = await supabase.rpc("quitter_groupe");
        erreur = reponse.error;
      }
      if (erreur) {
        afficherMessage($("fl-confirm-message"), messageErreurGroupe(erreur), "erreur");
        return;
      }
      fermerConfirmFlamme();
      await chargerGroupe();
    } catch (erreur) {
      afficherMessage($("fl-confirm-message"), "Oups, un problème est survenu. Vérifie ta connexion et réessaie.", "erreur");
    } finally {
      bouton.disabled = false;
    }
  });

  // --- En-tête Flamme : raccourcis vers Amis et Réglages (Profil) ---
  if ($("btn-flamme-amis")) {
    $("btn-flamme-amis").addEventListener("click", () => choisirOnglet("amis"));
  }
  if ($("btn-flamme-reglages")) {
    $("btn-flamme-reglages").addEventListener("click", () => choisirOnglet("profil"));
  }

  // --- Créer un groupe ---
  $("form-creer-groupe").addEventListener("submit", async (evenement) => {
    evenement.preventDefault();

    const message = $("msg-creer-groupe");
    const bouton = $("btn-creer-groupe");
    viderMessage(message);

    const nom = $("groupe-nom").value.trim();
    if (nom.length < 1 || nom.length > 30) {
      afficherMessage(message, "Donne un nom à ton groupe (1 à 30 caractères).", "erreur");
      $("groupe-nom").focus();
      return;
    }

    activerBouton(bouton, false, "Création...");
    try {
      const { error } = await supabase.rpc("creer_groupe", { p_nom: nom });
      if (error) {
        afficherMessage(message, messageErreurGroupe(error), "erreur");
        return;
      }
      $("form-creer-groupe").reset();
      await chargerGroupe();
    } catch (erreur) {
      afficherMessage(message, "Oups, un problème est survenu. Vérifie ta connexion et réessaie.", "erreur");
    } finally {
      activerBouton(bouton, true);
    }
  });

  // --- Rejoindre un groupe avec un code ---
  $("form-rejoindre").addEventListener("submit", async (evenement) => {
    evenement.preventDefault();

    const message = $("msg-rejoindre");
    const bouton = $("btn-rejoindre");
    viderMessage(message);

    const code = $("groupe-code").value.trim().toUpperCase();
    if (!REGEX_CODE.test(code)) {
      afficherMessage(message, "Le code fait 6 caractères (lettres et chiffres), sans espace.", "erreur");
      $("groupe-code").focus();
      return;
    }

    activerBouton(bouton, false, "Connexion au groupe...");
    try {
      const { error } = await supabase.rpc("rejoindre_groupe", { p_code: code });
      if (error) {
        afficherMessage(message, messageErreurGroupe(error), "erreur");
        return;
      }
      $("form-rejoindre").reset();
      await chargerGroupe();
    } catch (erreur) {
      afficherMessage(message, "Oups, un problème est survenu. Vérifie ta connexion et réessaie.", "erreur");
    } finally {
      activerBouton(bouton, true);
    }
  });

  // --- Copier le code d'invitation ---
  $("btn-copier-code").addEventListener("click", async () => {
    if (!groupeActuel) {
      return;
    }
    const message = $("msg-copier");
    viderMessage(message);
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) {
        throw new Error("presse-papiers indisponible");
      }
      await navigator.clipboard.writeText(groupeActuel.code);
      afficherToast(message, "Code copié !", "succes", 2500);
    } catch (erreur) {
      afficherToast(message, "Copie impossible ici : note le code à la main.", "erreur", 4500);
    }
  });

  // =====================================================================
  // FLAMME DU JOUR (Phase 3)
  // =====================================================================

  // Écoute les changements de flammes du groupe en temps réel (Supabase Realtime).
  function abonnerFlamme(groupId) {
    desabonnerFlamme();
    if (!groupId) {
      return;
    }
    canalFlamme = supabase
      .channel("flamme-" + groupId)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "flames", filter: "group_id=eq." + groupId },
        () => {
          chargerEtatFlamme();
        }
      )
      .subscribe();
  }

  function desabonnerFlamme() {
    if (canalFlamme) {
      supabase.removeChannel(canalFlamme);
      canalFlamme = null;
    }
  }

  // Traduit les erreurs de la flamme en messages clairs.
  function messageErreurFlamme(erreur) {
    const texte = erreur && erreur.message ? erreur.message : "";
    if (texte.indexOf("DEJA_FLAMME") !== -1) return "Tu as déjà flambé aujourd'hui. Reviens demain !";
    if (texte.indexOf("PAS_DE_GROUPE") !== -1) return "Tu dois d'abord rejoindre un groupe.";
    if (texte.indexOf("NON_CONNECTE") !== -1) return "Ta session a expiré. Reconnecte-toi.";
    return "Oups, un problème est survenu. Vérifie ta connexion et réessaie.";
  }

  // Récupère l'état de la flamme du jour auprès du serveur.
  async function chargerEtatFlamme() {
    if (!utilisateurCourant || !groupeActuel) {
      return;
    }
    try {
      const { data, error } = await supabase.rpc("etat_flamme_du_jour");
      if (error) {
        throw error;
      }
      etatFlamme = data;
    } catch (erreur) {
      etatFlamme = null;
    }
    // Déconnecté ou groupe quitté pendant l'attente : on n'affiche rien.
    if (!utilisateurCourant || !groupeActuel) {
      return;
    }
    afficherEtatFlamme();
    afficherMembres();
    await chargerMascotte();
  }

  // Petit texte qui explique où en est la flamme.
  function texteFlamme(etat) {
    if (!etat) {
      return "Chargement de la flamme...";
    }
    if (etat.validee) {
      return "Flamme validée aujourd'hui ! 🔥";
    }
    if (etat.membres < MAX_MEMBRES) {
      const places = MAX_MEMBRES - etat.membres;
      return "Encore " + places + (places > 1 ? " places libres" : " place libre") +
        " : il faut 4 membres pour valider la flamme.";
    }
    const restants = MAX_MEMBRES - etat.flammes;
    if (restants === 1) {
      return "Plus qu'un pote à flammer pour valider la flamme !";
    }
    return "Il manque " + restants + " potes pour valider la flamme !";
  }

  // Met à jour la jauge, le message et le bouton.
  function afficherEtatFlamme() {
    const pct = etatFlamme && typeof etatFlamme.pourcentage === "number" ? etatFlamme.pourcentage : 0;

    $("flamme-pourcentage").textContent = String(pct);
    $("jauge-remplissage").style.width = pct + "%";
    $("jauge-flamme").setAttribute("aria-valuenow", String(pct));
    $("flamme-message").textContent = texteFlamme(etatFlamme);
    $("bloc-flamme-jour").classList.toggle("validee", !!(etatFlamme && etatFlamme.validee));

    const bouton = $("btn-flammer");
    const texteBouton = $("btn-flammer-texte");
    if (etatFlamme && etatFlamme.jai_flamme) {
      bouton.disabled = true;
      if (texteBouton) {
        texteBouton.textContent = "Participation enregistrée";
      } else {
        bouton.textContent = "Déjà flammé aujourd'hui ✅";
      }
    } else {
      bouton.disabled = !etatFlamme;
      if (texteBouton) {
        texteBouton.textContent = "Participer à la flamme";
      } else {
        bouton.textContent = "Participer à la flamme";
      }
    }
    majEnteteChat();
  }

  // --- Flammer ---
  $("btn-flammer").addEventListener("click", async () => {
    if (!utilisateurCourant || !groupeActuel) {
      return;
    }

    const message = $("msg-flammer");
    const bouton = $("btn-flammer");
    const texteBouton = $("btn-flammer-texte");
    viderMessage(message);

    bouton.disabled = true;
    if (texteBouton) {
      texteBouton.textContent = "Flamme...";
    } else {
      bouton.textContent = "Flamme...";
    }

    try {
      const { data, error } = await supabase.rpc("flammer");
      if (error) {
        afficherToast(message, messageErreurFlamme(error), "erreur", 4500);
        await chargerEtatFlamme();
        return;
      }
      etatFlamme = data;
      afficherEtatFlamme();
      afficherMembres();
      afficherToast(message, "Bien joué, tu as flambé ! 🔥", "succes", 3000);
    } catch (erreur) {
      afficherToast(message, "Oups, un problème est survenu. Vérifie ta connexion et réessaie.", "erreur", 4500);
    } finally {
      afficherEtatFlamme();
    }
  });

  // Rafraîchit l'état quand on revient sur l'onglet, et toutes les 45 secondes,
  // pour voir arriver les flammes des potes sans recharger la page.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && utilisateurCourant && groupeActuel) {
      chargerEtatFlamme();
    }
  });

  setInterval(() => {
    if (utilisateurCourant && groupeActuel) {
      chargerEtatFlamme();
      if (chatActif) {
        rafraichirChatDepuisTempsReel();
      }
    }
  }, 45000);

  // =====================================================================
  // MASCOTTE (Phase 4)
  // =====================================================================

  // Récupère le stade de la mascotte (calculé par le serveur).
  async function chargerMascotte() {
    if (!utilisateurCourant || !groupeActuel) {
      return;
    }
    try {
      const { data, error } = await supabase.rpc("etat_mascotte");
      if (error) {
        throw error;
      }
      etatMascotte = data;
    } catch (erreur) {
      return;
    }
    // Déconnecté pendant l'attente : on n'affiche pas la mascotte.
    if (!utilisateurCourant || !groupeActuel) {
      return;
    }
    afficherMascotte();
  }

  function detailMascotte(m) {
    let texte = m.jours_valides + (m.jours_valides > 1 ? " jours" : " jour") +
      " de flamme validé" + (m.jours_valides > 1 ? "s" : "");
    if (m.prochain && m.reste > 0) {
      texte += " · encore " + m.reste + (m.reste > 1 ? " jours" : " jour") +
        " avant « " + m.prochain_nom + " »";
    }
    return texte;
  }

  // Met à jour la carte mascotte, et lance l'animation si un nouveau stade n'a pas encore été vu.
  function afficherMascotte() {
    const m = etatMascotte;
    if (!m) {
      return;
    }

    const image = $("mascotte-image");
    image.src = IMAGES_MASCOTTE[m.stade];
    image.alt = "Mascotte du groupe : " + m.nom;
    for (let i = 1; i <= 5; i++) {
      image.classList.remove("stade-" + i);
    }
    image.classList.add("stade-" + m.stade);

    if ($("flamme-niveau")) {
      const jours = Math.max(0, Number(m.jours_valides) || 0);
      $("flamme-niveau").textContent = jours < 10 ? "0" + jours : String(jours);
    }
    $("mascotte-nom").textContent = m.nom;
    $("mascotte-detail").textContent = detailMascotte(m);
    if ($("flamme-serie")) {
      $("flamme-serie").textContent = m.jours_valides > 0 ? "🔥 Série en cours" : "🔥 Lance ta série";
    }

    const final = m.stade === 5;
    $("bloc-mascotte").classList.toggle("final", final);
    majEnteteChat();

    if (m.a_nouveau_stade && !animationMascotteEnCours) {
      ouvrirAnimationMascotte(m);
    }
  }

  function nettoyerMinuteursMascotte() {
    minuteursMascotte.forEach((id) => clearTimeout(id));
    minuteursMascotte = [];
    if (minuteurFermetureMascotte) {
      clearTimeout(minuteurFermetureMascotte);
      minuteurFermetureMascotte = null;
    }
  }

  // Animation plein écran : l'ancien stade s'affiche, puis évolue vers le nouveau.
  function ouvrirAnimationMascotte(m) {
    animationMascotteEnCours = true;
    nettoyerMinuteursMascotte();

    const overlay = $("overlay-mascotte");
    const image = $("overlay-image");

    // On montre d'abord l'ancien stade (un peu assombri), puis il évolue.
    const stadeAncien = Math.min(Math.max(m.stade_vu || 1, 1), m.stade);
    image.src = IMAGES_MASCOTTE[stadeAncien];
    image.className = "overlay-image stade-" + stadeAncien + " ancienne";
    overlay.classList.remove("transition", "final");
    overlay.classList.remove("cache");
    document.body.classList.add("overlay-ouvert");

    $("overlay-nom").textContent = m.nom;
    $("overlay-detail").textContent = detailMascotte(m);

    // Laisse un instant l'ancien stade visible, puis passe au nouveau.
    minuteursMascotte.push(setTimeout(() => {
      image.src = IMAGES_MASCOTTE[m.stade];
      image.className = "overlay-image stade-" + m.stade;
      overlay.classList.add("transition");
      if (m.stade === 5) {
        overlay.classList.add("final");
      }
    }, 1000));

    // Fermeture automatique pour ne pas bloquer l'écran.
    minuteurFermetureMascotte = setTimeout(() => {
      fermerAnimationMascotte();
    }, 7500);

    $("btn-fermer-overlay").focus();
  }

  function fermerAnimationMascotte() {
    if (!animationMascotteEnCours) {
      return;
    }
    nettoyerMinuteursMascotte();
    animationMascotteEnCours = false;
    $("overlay-mascotte").classList.add("cache");
    $("overlay-mascotte").classList.remove("transition", "final");
    document.body.classList.remove("overlay-ouvert");

    // Le stade est marqué comme vu : l'animation ne se rejouera pas pour ce stade.
    if (etatMascotte) {
      const stade = etatMascotte.stade;
      etatMascotte.stade_vu = stade;
      etatMascotte.a_nouveau_stade = false;
      supabase.rpc("marquer_mascotte_vue", { p_stade: stade }).then(
        () => {},
        () => {}
      );
    }
  }

  // Ferme tout sans rien marquer comme vu (déconnexion).
  function reinitialiserMascotte() {
    nettoyerMinuteursMascotte();
    animationMascotteEnCours = false;
    etatMascotte = null;
    $("overlay-mascotte").classList.add("cache");
    $("overlay-mascotte").classList.remove("transition", "final");
    document.body.classList.remove("overlay-ouvert");
  }

  $("btn-fermer-overlay").addEventListener("click", fermerAnimationMascotte);

  $("overlay-mascotte").addEventListener("click", (evenement) => {
    if (evenement.target === $("overlay-mascotte")) {
      fermerAnimationMascotte();
    }
  });

  document.addEventListener("keydown", (evenement) => {
    if (evenement.key !== "Escape") {
      return;
    }
    if (animationMascotteEnCours) {
      fermerAnimationMascotte();
    } else if (!$("ecran-chat").classList.contains("cache")) {
      fermerChatPlein();
    }
  });

  // =====================================================================
  // CHAT DE GROUPE (Phase 5)
  // =====================================================================

  const MAX_MESSAGE = 500;

  // =====================================================================
  // MESSAGERIE (bêta, étape 6) : discussions privées + Groupe Flamme
  // =====================================================================

  function donneesConversationsVides() {
    return { discussions: [], groupes: [] };
  }

  function toastMessages(texte, type, duree) {
    const element = $("msg-messages");
    if (element) {
      afficherToast(element, texte, type, duree || 3000);
    }
  }

  // --- Liste des conversations (onglet Messages) ---
  function totalNonLus() {
    if (!conversations) return 0;
    let total = 0;
    (conversations.discussions || []).forEach((d) => {
      total += Number(d.non_lus) || 0;
    });
    (conversations.groupes || []).forEach((g) => {
      total += Number(g.non_lus) || 0;
    });
    return total;
  }

  // Pastille de non-lus sur l'onglet Messages (visible depuis tous les onglets).
  function majBadgeOngletMessages() {
    const badge = $("onglet-messages-badge");
    const bouton = document.querySelector('.onglet[data-onglet="messages"]');
    if (!badge) return;
    const total = totalNonLus();
    if (total > 0) {
      badge.textContent = total > 99 ? "99+" : String(total);
      badge.classList.remove("cache");
    } else {
      badge.textContent = "";
      badge.classList.add("cache");
    }
    if (bouton) {
      if (total > 0) {
        bouton.setAttribute("aria-label", "Messages, " + total + (total > 1 ? " non lus" : " non lu"));
      } else {
        bouton.removeAttribute("aria-label");
      }
    }
  }

  // Heure du jour (« 14:35 ») ou date jj/mm/aaaa pour les messages plus anciens.
  function formaterHeureListe(iso) {
    const date = new Date(iso);
    if (isNaN(date.getTime())) return "";
    const maintenant = new Date();
    const memeJour = date.getFullYear() === maintenant.getFullYear() &&
      date.getMonth() === maintenant.getMonth() &&
      date.getDate() === maintenant.getDate();
    return memeJour ? formaterHeureCourte(iso) : formatDateFr(iso);
  }

  // Durée d'un vocal au format "0:05" (minutes:secondes).
  function formaterDureeVocal(secondes) {
    const total = Math.max(0, Math.round(Number(secondes) || 0));
    const minutes = Math.floor(total / 60);
    const reste = total % 60;
    return minutes + ":" + (reste < 10 ? "0" : "") + reste;
  }

  // Texte court du dernier message, affiché sous le nom dans la liste.
  function apercuDernierMessage(dernier, estGroupe) {
    if (!dernier) {
      return estGroupe ? "Lance la discussion ! 🔥" : "Commence la discussion";
    }
    const estMoi = utilisateurCourant && dernier.auteur_id === utilisateurCourant.id;
    const estVocal = dernier.type === "vocal";
    let texte = estVocal
      ? "🎤 Message vocal" + (dernier.duree_sec ? " (" + formaterDureeVocal(dernier.duree_sec) + ")" : "")
      : String(dernier.contenu || "").replace(/\s+/g, " ").trim();
    let contenu = texte;
    if (dernier.reponse_story) {
      contenu = (estMoi ? "Réponse à sa story · " : "Réponse à ta story · ") + texte;
    } else if (dernier.repond_a_pseudo) {
      contenu = "↪ @" + dernier.repond_a_pseudo + " · " + texte;
    }
    if (estMoi) {
      return "Tu : " + contenu;
    }
    if (estGroupe && dernier.pseudo) {
      return dernier.pseudo + " : " + contenu;
    }
    return contenu;
  }

  function creerLigneConversation(element, type) {
    const estPrive = type === "prive";
    const nonLus = Number(element.non_lus) || 0;
    const pseudo = element.pseudo || "?";
    const nom = estPrive ? "@" + pseudo : (element.nom || "Groupe");

    const li = document.createElement("li");
    li.className = "messages-element";

    const bouton = document.createElement("button");
    bouton.type = "button";
    bouton.className = "messages-ligne" + (nonLus > 0 ? " non-lue" : "");
    bouton.dataset.conversationType = type;
    if (estPrive) {
      bouton.dataset.amiId = element.ami_id || "";
    } else {
      bouton.dataset.groupId = element.group_id || "";
    }
    bouton.setAttribute(
      "aria-label",
      (estPrive ? "Discussion privée avec " + nom : "Groupe " + nom) +
        (nonLus > 0 ? ", " + nonLus + (nonLus > 1 ? " messages non lus" : " message non lu") : "")
    );

    // Avatar : photo/initiale de l'ami, ou mascotte du groupe.
    const avatar = document.createElement("span");
    avatar.className = "messages-avatar";
    if (estPrive) {
      avatar.appendChild(creerAvatarAmis(pseudo, element.avatar_url));
    } else {
      const image = document.createElement("img");
      image.className = "messages-avatar-mascotte";
      const stade = etatMascotte && etatMascotte.stade ? etatMascotte.stade : 1;
      image.src = IMAGES_MASCOTTE[stade] || IMAGES_MASCOTTE[1];
      image.alt = "";
      image.decoding = "async";
      avatar.appendChild(image);
    }
    bouton.appendChild(avatar);

    const infos = document.createElement("span");
    infos.className = "messages-ligne-infos";

    const haut = document.createElement("span");
    haut.className = "messages-ligne-haut";
    const titre = document.createElement("span");
    titre.className = "messages-ligne-nom";
    titre.textContent = nom;
    haut.appendChild(titre);
    const dernier = element.dernier_message || null;
    if (dernier) {
      const quand = document.createElement("span");
      quand.className = "messages-ligne-quand";
      quand.textContent = formaterHeureListe(dernier.envoye_le);
      haut.appendChild(quand);
    }
    infos.appendChild(haut);

    const bas = document.createElement("span");
    bas.className = "messages-ligne-bas";
    const apercu = document.createElement("span");
    apercu.className = "messages-ligne-apercu";
    apercu.textContent = apercuDernierMessage(dernier, !estPrive);
    bas.appendChild(apercu);
    if (nonLus > 0) {
      const pastille = document.createElement("span");
      pastille.className = "messages-non-lus";
      pastille.setAttribute("aria-hidden", "true");
      pastille.textContent = nonLus > 99 ? "99+" : String(nonLus);
      bas.appendChild(pastille);
    }
    infos.appendChild(bas);

    bouton.appendChild(infos);
    li.appendChild(bouton);
    return li;
  }

  function remplirListeConversations(idListe, idVide, liste, type) {
    const ul = $(idListe);
    const vide = $(idVide);
    ul.replaceChildren();

    if (!conversationsChargees) {
      // Chargement en cours : seul le texte « Chargement… » est affiché.
      ul.classList.add("cache");
      vide.classList.add("cache");
      return;
    }
    ul.classList.remove("cache");
    if (liste.length === 0) {
      if (conversationsErreur) {
        vide.textContent = "Impossible de charger tes conversations. Rouvre l'onglet Messages pour réessayer.";
      } else if (type === "prive") {
        vide.textContent = "Ajoute des amis pour commencer une discussion privée.";
      } else {
        vide.textContent = "Tu n'as pas encore de groupe. Crée ton groupe de 4 dans l'onglet Flamme.";
      }
      vide.classList.remove("cache");
      return;
    }
    vide.classList.add("cache");
    liste.forEach((element) => {
      ul.appendChild(creerLigneConversation(element, type));
    });
  }

  function afficherConversations() {
    const discussions = (conversations && conversations.discussions) || [];
    const groupes = (conversations && conversations.groupes) || [];

    $("messages-chargement").classList.toggle("cache", conversationsChargees);

    document.querySelectorAll("[data-filtre-messages]").forEach((bouton) => {
      const actif = bouton.dataset.filtreMessages === filtreMessages;
      bouton.classList.toggle("actif", actif);
      bouton.setAttribute("aria-selected", actif ? "true" : "false");
    });
    $("messages-liste-discussions").classList.toggle("cache", filtreMessages !== "discussions");
    $("messages-liste-groupes").classList.toggle("cache", filtreMessages !== "groupes");

    remplirListeConversations("messages-discussions", "messages-discussions-vide", discussions, "prive");
    remplirListeConversations("messages-groupes", "messages-groupes-vide", groupes, "groupe");
    majBadgeOngletMessages();
    majApercuChat();
  }

  async function chargerConversations(silencieux) {
    if (!utilisateurCourant) return;
    const uid = utilisateurCourant.id;
    const jeton = ++jetonConversations;
    try {
      const data = await appelAmis("mes_conversations");
      if (jeton !== jetonConversations || !utilisateurCourant || utilisateurCourant.id !== uid) return;
      conversations = {
        discussions: data && Array.isArray(data.discussions) ? data.discussions : [],
        groupes: data && Array.isArray(data.groupes) ? data.groupes : []
      };
      conversationsChargees = true;
      conversationsErreur = false;
      afficherConversations();
    } catch (erreur) {
      if (jeton !== jetonConversations || !utilisateurCourant || utilisateurCourant.id !== uid) return;
      if (!conversations) {
        conversations = donneesConversationsVides();
      }
      conversationsChargees = true;
      conversationsErreur = true;
      afficherConversations();
      if (!silencieux) {
        toastMessages(messageErreurChat(erreur), "erreur", 4500);
      }
    }
  }

  // --- Ouvrir une conversation depuis la liste ---
  async function ouvrirDiscussionPrivee(amiId) {
    if (!utilisateurCourant || !amiId) return;
    let discussion = ((conversations && conversations.discussions) || [])
      .find((d) => String(d.ami_id) === String(amiId));
    if (!discussion) {
      await chargerConversations(true);
      discussion = ((conversations && conversations.discussions) || [])
        .find((d) => String(d.ami_id) === String(amiId));
    }
    if (!discussion) {
      toastMessages("Cette personne n'est plus dans ta liste d'amis.", "erreur", 4000);
      return;
    }
    let conversationId = discussion.conversation_id || null;
    if (!conversationId) {
      // Première discussion avec cet ami : la conversation est créée à la demande.
      try {
        const data = await appelAmis("conversation_privee", { p_ami_id: discussion.ami_id });
        if (!utilisateurCourant) return;
        if (!data || !data.conversation_id) {
          throw new Error("CONVERSATION_INTROUVABLE");
        }
        conversationId = data.conversation_id;
        discussion.conversation_id = conversationId;
        if (data.pseudo) discussion.pseudo = data.pseudo;
        if (typeof data.avatar_url === "string") discussion.avatar_url = data.avatar_url;
      } catch (erreur) {
        if (!utilisateurCourant) return;
        toastMessages(messageErreurChat(erreur), "erreur", 4500);
        chargerConversations(true);
        return;
      }
    }
    await ouvrirChat({
      type: "prive",
      conversationId: conversationId,
      amiId: discussion.ami_id,
      pseudo: discussion.pseudo || "?",
      avatarUrl: discussion.avatar_url || ""
    });
  }

  async function ouvrirDiscussionGroupe(groupId) {
    if (!utilisateurCourant || !groupId) return;
    let groupe = ((conversations && conversations.groupes) || [])
      .find((g) => String(g.group_id) === String(groupId));
    if ((!groupe || !groupe.conversation_id) && groupeActuel &&
        String(groupeActuel.id) === String(groupId) && groupeActuel.conversationId) {
      groupe = {
        group_id: groupeActuel.id,
        conversation_id: groupeActuel.conversationId,
        nom: groupeActuel.nom,
        nb_membres: groupeActuel.membres.length
      };
    }
    if (!groupe || !groupe.conversation_id) {
      await chargerConversations(true);
      groupe = ((conversations && conversations.groupes) || [])
        .find((g) => String(g.group_id) === String(groupId));
    }
    if (!groupe || !groupe.conversation_id) {
      toastMessages("Ce groupe n'est plus disponible.", "erreur", 4000);
      return;
    }
    await ouvrirChat({
      type: "groupe",
      conversationId: groupe.conversation_id,
      groupId: groupe.group_id,
      nom: groupe.nom || "Groupe",
      nbMembres: Number(groupe.nb_membres) || 0
    });
  }

  // --- Temps réel : un seul canal pour tous les messages (filtré par la RLS) ---
  const DELAI_RAFRAICHISSEMENT_MESSAGES = 250;

  function abonnerMessagesTempsReel() {
    desabonnerMessagesTempsReel();
    if (!utilisateurCourant) return;
    canalMessages = supabase
      .channel("messages-temps-reel-" + utilisateurCourant.id)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "messages" },
        () => {
          planifierRafraichissementMessages();
        }
      )
      .subscribe();
  }

  function desabonnerMessagesTempsReel() {
    clearTimeout(minuteurMessagesTempsReel);
    minuteurMessagesTempsReel = null;
    if (canalMessages) {
      supabase.removeChannel(canalMessages);
      canalMessages = null;
    }
  }

  function planifierRafraichissementMessages() {
    if (!utilisateurCourant) return;
    clearTimeout(minuteurMessagesTempsReel);
    minuteurMessagesTempsReel = setTimeout(() => {
      minuteurMessagesTempsReel = null;
      if (!utilisateurCourant) return;
      chargerConversations(true);
      if (chatActif) {
        rafraichirChatDepuisTempsReel();
      }
    }, DELAI_RAFRAICHISSEMENT_MESSAGES);
  }

  // Un message est arrivé (ou a expiré) : on recharge la conversation ouverte et on la marque lue.
  async function rafraichirChatDepuisTempsReel() {
    if (!utilisateurCourant || !chatActif) return;
    await chargerMessages();
    if (!utilisateurCourant || !chatActif) return;
    await marquerConversationLue();
  }

  async function marquerConversationLue() {
    if (!utilisateurCourant || !chatActif || !chatActif.conversationId) return;
    const conversationId = chatActif.conversationId;
    try {
      const { error } = await supabase.rpc("marquer_conversation_lue", {
        p_conversation_id: conversationId
      });
      if (error) throw error;
    } catch (erreur) {
      // Non bloquant : la conversation sera marquée lue au prochain affichage.
      return;
    }
    if (!utilisateurCourant || !chatActif || chatActif.conversationId !== conversationId) return;
    // Les notifications de cette conversation sont lues aussi (la pastille se met à jour).
    marquerNotificationsLues(conversationId);
    // La liste se met à jour (non-lus à zéro, conversation créée si besoin).
    chargerConversations(true);
  }

  function rafraichirMessagerieSilencieusement() {
    if (!utilisateurCourant) return;
    if (conversationsChargees) {
      chargerConversations(true);
    }
    if (chatActif) {
      rafraichirChatDepuisTempsReel();
    }
  }

  // Au retour dans l'app (onglet réaffiché, réseau revenu) : on se remet à jour.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && utilisateurCourant) {
      rafraichirMessagerieSilencieusement();
      chargerNotifications(true);
    }
  });

  window.addEventListener("online", () => {
    if (utilisateurCourant) {
      rafraichirMessagerieSilencieusement();
      chargerNotifications(true);
    }
  });

  function reinitialiserConversations() {
    jetonConversations += 1;
    clearTimeout(minuteurMessagesTempsReel);
    minuteurMessagesTempsReel = null;
    conversations = null;
    conversationsChargees = false;
    conversationsErreur = false;
    filtreMessages = "discussions";
    const chargement = $("messages-chargement");
    if (chargement) {
      chargement.classList.remove("cache");
      $("messages-discussions").replaceChildren();
      $("messages-groupes").replaceChildren();
      $("messages-discussions").classList.remove("cache");
      $("messages-groupes").classList.remove("cache");
      $("messages-discussions-vide").classList.add("cache");
      $("messages-groupes-vide").classList.add("cache");
      $("messages-liste-discussions").classList.remove("cache");
      $("messages-liste-groupes").classList.add("cache");
    }
    majBadgeOngletMessages();
  }

  function reinitialiserMessagerie() {
    desabonnerMessagesTempsReel();
    reinitialiserChat();
    reinitialiserConversations();
    viderMessage($("msg-messages"));
    majApercuChat();
  }

  // --- Écouteurs de l'onglet Messages ---
  document.querySelectorAll("[data-filtre-messages]").forEach((bouton) => {
    bouton.addEventListener("click", () => {
      const filtre = bouton.dataset.filtreMessages;
      if (filtre !== "discussions" && filtre !== "groupes") return;
      filtreMessages = filtre;
      afficherConversations();
    });
  });

  ["messages-discussions", "messages-groupes"].forEach((id) => {
    $(id).addEventListener("click", (evenement) => {
      const ligne = evenement.target.closest(".messages-ligne");
      if (!ligne || !utilisateurCourant) return;
      if (ligne.dataset.conversationType === "prive") {
        ouvrirDiscussionPrivee(ligne.dataset.amiId);
      } else {
        ouvrirDiscussionGroupe(ligne.dataset.groupId);
      }
    });
  });

  // --- Petits utilitaires d'affichage ---
  function deuxChiffres(n) {
    return String(n).padStart(2, "0");
  }

  // Heure courte dans les bulles : "14:35".
  function formaterHeureCourte(iso) {
    const date = new Date(iso);
    if (isNaN(date.getTime())) {
      return "";
    }
    return deuxChiffres(date.getHours()) + ":" + deuxChiffres(date.getMinutes());
  }

  // Temps écoulé pour les stories : "à l'instant", "il y a 12 min", "il y a 3 h".
  function formaterTempsEcouleStory(iso) {
    const temps = new Date(iso).getTime();
    if (isNaN(temps)) return "";
    const minutes = Math.max(0, Math.floor((Date.now() - temps) / 60000));
    if (minutes < 1) return "à l'instant";
    if (minutes < 60) return "il y a " + minutes + " min";
    return "il y a " + Math.floor(minutes / 60) + " h";
  }

  // Séparateur de jour : "Aujourd'hui", "Hier" ou "22/12/2026".
  function etiquetteJour(iso) {
    const date = new Date(iso);
    if (isNaN(date.getTime())) {
      return "";
    }
    const maintenant = new Date();
    const jourDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const jourMaintenant = new Date(
      maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate()
    ).getTime();
    const ecart = Math.round((jourMaintenant - jourDate) / 86400000);
    if (ecart === 0) return "Aujourd'hui";
    if (ecart === 1) return "Hier";
    return deuxChiffres(date.getDate()) + "/" + deuxChiffres(date.getMonth() + 1) + "/" +
      date.getFullYear();
  }

  // Couleur stable par pseudo (nom du pote + pastille de son avatar).
  const COULEURS_PSEUDOS = ["#ffb347", "#7ee0ff", "#ff9ecb", "#b7f28a", "#d7b3ff", "#ffe066", "#ff9a7a"];

  function couleurPseudo(pseudo) {
    const texte = pseudo || "?";
    let somme = 0;
    for (let i = 0; i < texte.length; i++) {
      somme = (somme * 31 + texte.charCodeAt(i)) % 9973;
    }
    return COULEURS_PSEUDOS[somme % COULEURS_PSEUDOS.length];
  }

  function initialePseudo(pseudo) {
    const texte = (pseudo || "?").trim();
    return texte ? texte.charAt(0).toUpperCase() : "?";
  }

  // Traduit les erreurs de la messagerie en messages clairs.
  function messageErreurChat(erreur) {
    const texte = erreur && erreur.message ? erreur.message : "";
    if (texte.indexOf("MESSAGE_VIDE") !== -1) return "Écris un message avant de l'envoyer.";
    if (texte.indexOf("MESSAGE_TROP_LONG") !== -1) return "Message trop long : 500 caractères maximum.";
    if (texte.indexOf("PAS_DE_GROUPE") !== -1) return "Tu dois d'abord rejoindre un groupe.";
    if (texte.indexOf("SOI_MEME") !== -1) return "Tu ne peux pas t'envoyer un message à toi-même.";
    if (texte.indexOf("AMI_INTROUVABLE") !== -1) return "Cette personne n'est plus dans ta liste d'amis.";
    if (texte.indexOf("PAS_AMIS") !== -1) return "Vous devez être amis pour discuter en privé.";
    if (texte.indexOf("BLOQUAGE") !== -1) return "Impossible : un blocage est en place entre vous.";
    if (texte.indexOf("MESSAGE_CIBLE_INTROUVABLE") !== -1) return "Le message auquel tu réponds n'est plus disponible.";
    if (texte.indexOf("CONVERSATION_INTERDITE") !== -1) return "Tu n'as pas accès à cette conversation.";
    if (texte.indexOf("CONVERSATION_INTROUVABLE") !== -1) return "Cette conversation n'existe plus.";
    if (texte.indexOf("STORY_INTROUVABLE") !== -1) return "Cette story n'est plus disponible.";
    if (texte.indexOf("VOCAL_VIDE") !== -1) return "Enregistre un vocal avant de l'envoyer.";
    if (texte.indexOf("VOCAL_DUREE_INVALIDE") !== -1) return "Vocal trop court ou trop long (60 secondes maximum).";
    if (texte.indexOf("VOCAL_INVALIDE") !== -1) return "Impossible d'envoyer ce vocal. Réessaie.";
    if (texte.indexOf("NON_CONNECTE") !== -1) return "Ta session a expiré. Reconnecte-toi.";
    return "Oups, impossible d'envoyer le message. Vérifie ta connexion et réessaie.";
  }

  // --- Chat unifié : conversation privée (ami) ou Groupe Flamme ---
  // En-tête : nom, sous-titre, avatar (photo/initiale de l'ami ou mascotte), flamme du jour (groupe).
  function majEnteteChat() {
    if (!chatActif) {
      return;
    }
    const estGroupe = chatActif.type === "groupe";
    const badge = $("chat-flamme-badge");
    const image = $("chat-avatar-image");
    const initiale = $("chat-avatar-initiale");

    if (!estGroupe) {
      const pseudo = chatActif.pseudo || "?";
      $("chat-nom-groupe").textContent = "@" + pseudo;
      $("chat-sous-titre").textContent = "Discussion privée";
      badge.classList.add("cache");
      if (chatActif.avatarUrl) {
        image.src = chatActif.avatarUrl;
        image.alt = "";
        image.classList.remove("cache");
        initiale.classList.add("cache");
        initiale.textContent = "";
      } else {
        image.classList.add("cache");
        initiale.classList.remove("cache");
        initiale.textContent = initialePseudo(pseudo);
        initiale.style.background = couleurPseudo(pseudo);
      }
      return;
    }

    // Groupe : le nom et le nombre de membres viennent du groupe chargé si possible.
    const estMonGroupe = groupeActuel && (!chatActif.groupId || chatActif.groupId === groupeActuel.id);
    const nom = estMonGroupe && groupeActuel ? groupeActuel.nom : (chatActif.nom || "Groupe");
    const nb = estMonGroupe && groupeActuel
      ? groupeActuel.membres.length
      : (Number(chatActif.nbMembres) || 0);
    $("chat-nom-groupe").textContent = nom;
    $("chat-sous-titre").textContent = nb + (nb > 1 ? " membres" : " membre");
    const stade = etatMascotte && etatMascotte.stade ? etatMascotte.stade : 1;
    image.src = IMAGES_MASCOTTE[stade] || IMAGES_MASCOTTE[1];
    image.alt = "";
    image.classList.remove("cache");
    initiale.classList.add("cache");
    initiale.textContent = "";
    const pct = etatFlamme && typeof etatFlamme.pourcentage === "number" ? etatFlamme.pourcentage : 0;
    $("chat-flamme-pct").textContent = String(pct);
    badge.classList.remove("cache");
    badge.classList.toggle("validee", !!(etatFlamme && etatFlamme.validee));
  }

  // Aperçu du dernier message sur la carte d'accès au chat du groupe (onglet Flamme).
  function majApercuChat() {
    const apercu = $("chat-apercu");
    if (!apercu) {
      return;
    }
    const groupe = ((conversations && conversations.groupes) || [])
      .find((g) => groupeActuel && String(g.group_id) === String(groupeActuel.id)) ||
      ((conversations && conversations.groupes) || [])[0];
    if (!groupe || !groupe.dernier_message) {
      apercu.textContent = "Lance la discussion ! 🔥";
      return;
    }
    apercu.textContent = apercuDernierMessage(groupe.dernier_message, true);
  }

  // Message affiché quand la conversation ouverte n'a aucun message.
  function afficherChatVide() {
    const boite = $("chat-messages");
    boite.innerHTML = "";
    const vide = document.createElement("p");
    vide.className = "chat-vide";
    if (chatActif && chatActif.type === "prive") {
      vide.textContent = "Écris le premier message à @" + (chatActif.pseudo || "?") + " !";
    } else {
      vide.textContent = "Lance la discussion ! 🔥";
    }
    boite.appendChild(vide);
  }

  // --- Répondre à un message précis (citation dans la bulle) ---
  function extraitCourt(texte, max) {
    const propre = String(texte || "").replace(/\s+/g, " ").trim();
    const caracteres = [...propre];
    const limite = max || 90;
    return caracteres.length > limite ? caracteres.slice(0, limite).join("") + "…" : propre;
  }

  function majBarreReponse() {
    const barre = $("chat-reponse");
    if (!barre) return;
    if (!reponseCible) {
      barre.classList.add("cache");
      return;
    }
    $("chat-reponse-auteur").textContent = "Réponse à @" + (reponseCible.pseudo || "?");
    $("chat-reponse-extrait").textContent = reponseCible.extrait || "";
    barre.classList.remove("cache");
  }

  function majSelectionBulle() {
    const zone = $("chat-messages");
    const zoneVisible = zone.getBoundingClientRect();
    zone.querySelectorAll(".chat-bulle").forEach((bulle) => {
      const choisi = !!reponseCible && String(reponseCible.id) === String(bulle.dataset.repondreId);
      bulle.classList.toggle("choisie", choisi);
      bulle.setAttribute("aria-pressed", choisi ? "true" : "false");
      // La barre « Réponse à … » réduit la zone visible : on garde la bulle choisie entière à l'écran.
      if (choisi) {
        const repere = bulle.getBoundingClientRect();
        if (repere.bottom > zoneVisible.bottom - 8) {
          zone.scrollTo({ top: zone.scrollTop + repere.bottom - zoneVisible.bottom + 8, behavior: "instant" });
        } else if (repere.top < zoneVisible.top + 8) {
          zone.scrollTo({ top: zone.scrollTop - (zoneVisible.top + 8 - repere.top), behavior: "instant" });
        }
      }
    });
  }

  function choisirReponseMessage(id, pseudo, extrait) {
    if (!chatActif || !id) return;
    if (reponseCible && String(reponseCible.id) === String(id)) {
      annulerReponseMessage();
      return;
    }
    reponseCible = { id: id, pseudo: pseudo || "?", extrait: extraitCourt(extrait, 90) };
    majBarreReponse();
    majSelectionBulle();
    $("chat-saisie").focus();
  }

  function annulerReponseMessage(rendreFocus) {
    if (!reponseCible) return;
    reponseCible = null;
    majBarreReponse();
    majSelectionBulle();
    if (rendreFocus !== false) {
      $("chat-saisie").focus();
    }
  }

  // Ouvre la conversation plein écran (privée ou groupe).
  async function ouvrirChat(donnees) {
    if (!utilisateurCourant || !donnees || !donnees.conversationId) return;
    jetonMessages += 1;
    chatActif = {
      type: donnees.type === "groupe" ? "groupe" : "prive",
      conversationId: donnees.conversationId,
      amiId: donnees.amiId || null,
      groupId: donnees.groupId || null,
      pseudo: donnees.pseudo || "",
      nom: donnees.nom || "",
      avatarUrl: donnees.avatarUrl || "",
      nbMembres: Number(donnees.nbMembres) || 0
    };
    messagesChat = [];
    idsMessagesAffiches = new Set();
    premierChargementMessages = true;
    reponseCible = null;
    clearTimeout(minuteurExpirationMessages);
    minuteurExpirationMessages = null;
    $("chat-saisie").value = "";
    majCompteurChat();
    majBarreReponse();
    arreterVocalEtReinitialiser();
    viderMessage($("msg-chat"));
    majEnteteChat();
    afficherChatVide();
    $("chat-messages").scrollTop = 0;
    $("ecran-chat").classList.remove("cache");
    document.body.classList.add("chat-ouvert");
    ajusterHauteurSaisie();

    await chargerMessages();
    if (!utilisateurCourant || !chatActif) return;
    majSelectionBulle();
    await marquerConversationLue();
  }

  function fermerChatPlein(rendreFocus) {
    const ecran = $("ecran-chat");
    if (!ecran || ecran.classList.contains("cache")) {
      return;
    }
    ecran.classList.add("cache");
    document.body.classList.remove("chat-ouvert");
    viderMessage($("msg-chat"));
    arreterVocalEtReinitialiser();
    pauseTousLesVocaux(null);
    // La conversation n'est plus ouverte : on arrête les minuteurs et on oublie la réponse en cours.
    jetonMessages += 1;
    clearTimeout(minuteurExpirationMessages);
    minuteurExpirationMessages = null;
    chatActif = null;
    reponseCible = null;
    messagesChat = [];
    idsMessagesAffiches = new Set();
    premierChargementMessages = true;
    majBarreReponse();
    if (rendreFocus !== false) {
      $("btn-ouvrir-chat").focus();
    }
  }

  // Remet le chat à zéro (déconnexion, changement de compte).
  function reinitialiserChat() {
    fermerChatPlein(false);
    jetonMessages += 1;
    clearTimeout(minuteurExpirationMessages);
    minuteurExpirationMessages = null;
    chatActif = null;
    reponseCible = null;
    messagesChat = [];
    idsMessagesAffiches = new Set();
    premierChargementMessages = true;
    viderMessage($("msg-chat"));
    arreterVocalEtReinitialiser();
    $("chat-saisie").value = "";
    $("chat-saisie").style.height = "";
    $("chat-saisie").style.overflowY = "";
    majCompteurChat();
    majBarreReponse();
    afficherChatVide();
    const image = $("chat-avatar-image");
    if (image) image.src = IMAGES_MASCOTTE[1];
  }

  // Charge les 50 derniers messages (non expirés) de la conversation ouverte.
  async function chargerMessages() {
    if (!utilisateurCourant || !chatActif) return;
    const conversationId = chatActif.conversationId;
    const jeton = ++jetonMessages;
    try {
      const data = await appelAmis("messages_conversation", {
        p_conversation_id: conversationId,
        p_limite: 50
      });
      if (jeton !== jetonMessages || !utilisateurCourant || !chatActif ||
          chatActif.conversationId !== conversationId) {
        return;
      }
      const maintenant = Date.now();
      messagesChat = (Array.isArray(data) ? data : []).filter((message) => {
        const expiration = new Date(message.expire_le).getTime();
        return isNaN(expiration) || expiration > maintenant;
      });
    } catch (erreur) {
      if (jeton !== jetonMessages || !utilisateurCourant || !chatActif ||
          chatActif.conversationId !== conversationId) {
        return;
      }
      const code = erreur && erreur.message ? erreur.message : "";
      if (code.indexOf("CONVERSATION_INTERDITE") !== -1 ||
          code.indexOf("CONVERSATION_INTROUVABLE") !== -1 ||
          code.indexOf("NON_CONNECTE") !== -1) {
        // Accès perdu (ami retiré, blocage, session expirée) : on referme et on prévient.
        fermerChatPlein(false);
        toastMessages(messageErreurChat(erreur), "erreur", 4500);
        if (utilisateurCourant) chargerConversations(true);
      }
      // Sinon (souci réseau), on garde les messages déjà affichés.
      return;
    }
    if (!utilisateurCourant || !chatActif || chatActif.conversationId !== conversationId) {
      return;
    }
    // Au premier chargement on descend tout en bas ; ensuite seulement si on y est déjà.
    afficherMessages(premierChargementMessages);
  }

  // Retire les messages expirés des données affichées.
  function retirerMessagesExpires() {
    const maintenant = Date.now();
    const restants = messagesChat.filter((message) => {
      const expiration = new Date(message.expire_le).getTime();
      return isNaN(expiration) || expiration > maintenant;
    });
    if (restants.length !== messagesChat.length) {
      messagesChat = restants;
    }
  }

  // Programme la disparition des bulles à leur heure d'expiration (24 h après l'envoi).
  function planifierExpirationMessages() {
    clearTimeout(minuteurExpirationMessages);
    minuteurExpirationMessages = null;
    if (!messagesChat.length) return;
    const maintenant = Date.now();
    let prochaine = Infinity;
    messagesChat.forEach((message) => {
      const expiration = new Date(message.expire_le).getTime();
      if (!isNaN(expiration) && expiration < prochaine) prochaine = expiration;
    });
    if (!isFinite(prochaine)) return;
    // Petit délai après l'heure d'expiration pour être sûr que le serveur la considère aussi expiré.
    const delai = Math.max(1000, prochaine - maintenant + 500);
    minuteurExpirationMessages = setTimeout(() => {
      minuteurExpirationMessages = null;
      if (!utilisateurCourant || !chatActif) return;
      retirerMessagesExpires();
      if (reponseCible && !messagesChat.some((m) => String(m.id) === String(reponseCible.id))) {
        reponseCible = null;
        majBarreReponse();
      }
      afficherMessages(false);
      // La liste des conversations (aperçu, non-lus) doit aussi oublier ce message expiré.
      chargerConversations(true);
    }, delai);
  }

  // Construit les bulles (texte simple : aucun code exécuté). Chaque bulle est cliquable pour répondre.
  function afficherMessages(forceBas) {
    if (!chatActif) return;
    retirerMessagesExpires();
    if (reponseCible && !messagesChat.some((m) => String(m.id) === String(reponseCible.id))) {
      reponseCible = null;
      majBarreReponse();
    }
    const boite = $("chat-messages");
    const etaitEnBas = boite.scrollHeight - boite.scrollTop - boite.clientHeight < 60;

    if (messagesChat.length === 0) {
      afficherChatVide();
      idsMessagesAffiches = new Set();
      premierChargementMessages = false;
      planifierExpirationMessages();
      return;
    }

    boite.innerHTML = "";
    const nouveauxIds = new Set();
    let precedent = null;
    let dernierJour = "";

    messagesChat.forEach((message) => {
      const id = String(message.id);
      const estMoi = utilisateurCourant && message.auteur_id === utilisateurCourant.id;
      nouveauxIds.add(id);

      // Nouveau jour -> séparateur centré ("Aujourd'hui", "Hier" ou la date).
      const jour = etiquetteJour(message.envoye_le);
      if (jour !== dernierJour) {
        const separateur = document.createElement("p");
        separateur.className = "chat-jour";
        separateur.textContent = jour;
        boite.appendChild(separateur);
        dernierJour = jour;
        precedent = null;
      }

      // Même auteur juste après (moins de 5 min) : on masque avatar et pseudo.
      const dateMessage = new Date(message.envoye_le).getTime();
      const datePrecedente = precedent ? new Date(precedent.envoye_le).getTime() : NaN;
      const suite = !!precedent &&
        precedent.auteur_id === message.auteur_id &&
        !isNaN(dateMessage) && !isNaN(datePrecedente) &&
        Math.abs(dateMessage - datePrecedente) < 5 * 60000;

      const ligne = document.createElement("div");
      ligne.className = "chat-ligne " + (estMoi ? "moi" : "autre") + (suite ? " suite" : "");
      if (!premierChargementMessages && !idsMessagesAffiches.has(id)) {
        ligne.classList.add("nouveau");
      }

      if (!estMoi) {
        const avatar = document.createElement("span");
        avatar.className = "chat-avatar-msg" + (suite ? " vide" : "");
        avatar.setAttribute("aria-hidden", "true");
        if (!suite) {
          if (message.avatar_url) {
            const imageAvatar = document.createElement("img");
            imageAvatar.src = message.avatar_url;
            imageAvatar.alt = "";
            imageAvatar.decoding = "async";
            imageAvatar.addEventListener("error", () => {
              avatar.replaceChildren();
              avatar.textContent = initialePseudo(message.pseudo);
              avatar.style.background = couleurPseudo(message.pseudo);
            });
            avatar.appendChild(imageAvatar);
          } else {
            avatar.textContent = initialePseudo(message.pseudo);
            avatar.style.background = couleurPseudo(message.pseudo);
          }
        }
        ligne.appendChild(avatar);
      }

      const colonne = document.createElement("div");
      colonne.className = "chat-colonne";

      if (!estMoi && !suite) {
        const auteur = document.createElement("p");
        auteur.className = "chat-auteur";
        auteur.textContent = message.pseudo || "?";
        auteur.style.color = couleurPseudo(message.pseudo);
        colonne.appendChild(auteur);
      }

      // Message vocal : bulle avec lecteur audio (pas de texte).
      const estVocal = message.type === "vocal";
      const extraitMessage = estVocal ? "🎤 Message vocal" : message.contenu;

      // La bulle est un bouton (ou une zone cliquable pour un vocal) : un clic cite ce message.
      const bulle = document.createElement(estVocal ? "div" : "button");
      if (estVocal) {
        bulle.tabIndex = 0;
        bulle.setAttribute("role", "button");
        bulle.classList.add("chat-bulle-vocal");
      } else {
        bulle.type = "button";
      }
      bulle.className = "chat-bulle" + (estVocal ? " chat-bulle-vocal" : "");
      bulle.dataset.repondreId = id;
      bulle.dataset.repondrePseudo = message.pseudo || "?";
      bulle.dataset.repondreExtrait = extraitCourt(extraitMessage, 120);
      const choisie = !!reponseCible && String(reponseCible.id) === id;
      if (choisie) bulle.classList.add("choisie");
      bulle.setAttribute("aria-pressed", choisie ? "true" : "false");
      bulle.setAttribute(
        "aria-label",
        "Message de @" + (message.pseudo || "?") + " : " + extraitCourt(extraitMessage, 80) +
          (choisie ? " (sélectionné pour répondre)" : ". Touche pour répondre à ce message.")
      );

      // Réponse à une story : petite étiquette dans la bulle.
      if (message.reponse_story) {
        const etiquette = document.createElement("span");
        etiquette.className = "chat-reponse-story";
        etiquette.textContent = estMoi ? "Réponse à sa story" : "Réponse à ta story";
        bulle.appendChild(etiquette);
      }

      // Réponse à un message précis : citation de l'auteur et du début du message.
      if (message.repond_a_id || message.repond_a_pseudo) {
        const citation = document.createElement("span");
        citation.className = "chat-citation";
        const auteurCitation = document.createElement("span");
        auteurCitation.className = "chat-citation-auteur";
        auteurCitation.textContent = "@" + (message.repond_a_pseudo || "?");
        citation.appendChild(auteurCitation);
        if (message.repond_a_extrait) {
          const extrait = document.createElement("span");
          extrait.className = "chat-citation-texte";
          extrait.textContent = message.repond_a_extrait;
          citation.appendChild(extrait);
        }
        bulle.appendChild(citation);
      }

      if (estVocal) {
        // Lecteur du vocal : bouton lecture/pause, barre de progression et durée.
        const lecteur = document.createElement("span");
        lecteur.className = "chat-vocal-lecteur";
        const boutonLecture = document.createElement("button");
        boutonLecture.type = "button";
        boutonLecture.className = "chat-vocal-play";
        boutonLecture.setAttribute("aria-label", "Lire le message vocal");
        boutonLecture.textContent = "▶";
        const piste = document.createElement("span");
        piste.className = "chat-vocal-piste";
        piste.title = "Touche l'onde pour te déplacer dans le vocal";
        const barres = [];
        for (let i = 0; i < NB_BARRES_VOCAL; i++) {
          const barre = document.createElement("span");
          barre.className = "chat-vocal-barre";
          // Petite hauteur d'attente en attendant l'onde réelle du fichier audio.
          barre.style.height = (18 + ((i * 7) % 5) * 4) + "%";
          piste.appendChild(barre);
          barres.push(barre);
        }
        const majBarresVocal = (ratio) => {
          const part = Math.max(0, Math.min(1, Number(ratio) || 0));
          barres.forEach((barre, i) => {
            barre.classList.toggle("remplie", (i + 0.5) / barres.length <= part);
          });
        };
        // Onde réelle : cache local tout de suite, sinon décodage du fichier audio.
        const ondeDejaConnue = message.media_url ? vocalOndesCache[message.media_url] : null;
        if (Array.isArray(ondeDejaConnue)) {
          appliquerOndesBarres(barres, ondeDejaConnue);
        } else if (message.media_url) {
          chargerOndesVocal(message.media_url).then((niveaux) => {
            if (niveaux && piste.isConnected) appliquerOndesBarres(barres, niveaux);
          });
        }
        const duree = document.createElement("span");
        duree.className = "chat-vocal-duree";
        duree.textContent = formaterDureeVocal(message.duree_sec);
        lecteur.appendChild(boutonLecture);
        lecteur.appendChild(piste);
        lecteur.appendChild(duree);
        bulle.appendChild(lecteur);

        const audio = document.createElement("audio");
        audio.className = "chat-vocal-source";
        audio.preload = "metadata";
        audio.src = message.media_url || "";
        audio.hidden = true;
        audio.addEventListener("play", () => {
          pauseTousLesVocaux(audio);
          boutonLecture.textContent = "❚❚";
          boutonLecture.setAttribute("aria-label", "Mettre en pause le message vocal");
        });
        audio.addEventListener("pause", () => {
          boutonLecture.textContent = "▶";
          boutonLecture.setAttribute("aria-label", "Lire le message vocal");
        });
        audio.addEventListener("timeupdate", () => {
          const total = isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : Number(message.duree_sec) || 0;
          const ecoule = audio.currentTime || 0;
          majBarresVocal(total > 0 ? ecoule / total : 0);
          if (total > 0) duree.textContent = formaterDureeVocal(ecoule) + " / " + formaterDureeVocal(total);
        });
        audio.addEventListener("ended", () => {
          majBarresVocal(0);
          duree.textContent = formaterDureeVocal(message.duree_sec);
          boutonLecture.textContent = "▶";
          boutonLecture.setAttribute("aria-label", "Lire le message vocal");
        });
        audio.addEventListener("error", () => {
          duree.textContent = "Indisponible";
          boutonLecture.disabled = true;
        });
        bulle.appendChild(audio);
      } else {
        const texte = document.createElement("span");
        texte.className = "chat-texte";
        texte.textContent = message.contenu;
        bulle.appendChild(texte);
      }

      const heure = document.createElement("span");
      heure.className = "chat-heure";
      heure.textContent = formaterHeureCourte(message.envoye_le);
      bulle.appendChild(heure);

      colonne.appendChild(bulle);
      ligne.appendChild(colonne);
      boite.appendChild(ligne);
      precedent = message;
    });

    idsMessagesAffiches = nouveauxIds;
    premierChargementMessages = false;
    planifierExpirationMessages();

    if (forceBas || etaitEnBas) {
      // Tout en bas d'un coup à l'ouverture / après envoi, en douceur pour un message reçu.
      boite.scrollTo({ top: boite.scrollHeight, behavior: forceBas ? "instant" : "smooth" });
    }
  }

  // La zone de saisie grandit avec le message (jusqu'à 110 px).
  function ajusterHauteurSaisie() {
    const champ = $("chat-saisie");
    if ($("ecran-chat").classList.contains("cache")) {
      return;
    }
    champ.style.height = "auto";
    const hauteurContenu = champ.scrollHeight || 38;
    const hauteurMax = 110;
    champ.style.height = Math.min(hauteurContenu, hauteurMax) + "px";
    // La barre de défilement n'apparaît que si le texte dépasse la hauteur max.
    champ.style.overflowY = hauteurContenu > hauteurMax ? "auto" : "hidden";
  }

  // Met à jour le compteur de caractères sous la zone de saisie.
  function majCompteurChat() {
    const longueur = [...$("chat-saisie").value].length;
    $("chat-compteur").textContent = longueur + "/" + MAX_MESSAGE;
    $("chat-compteur").classList.toggle("limite", longueur >= MAX_MESSAGE);
  }

  $("chat-saisie").addEventListener("input", () => {
    majCompteurChat();
    ajusterHauteurSaisie();
    // Dès que l'utilisateur retape, l'ancien message d'erreur disparaît.
    if ($("msg-chat").textContent) {
      viderMessage($("msg-chat"));
    }
  });

  // Un clic sur une bulle (ou Entrée/Espace) la choisit comme message auquel répondre.
  // Pour un vocal, le bouton lecture/pause est indépendant du clic sur la bulle.
  $("chat-messages").addEventListener("click", (evenement) => {
    // Toucher l'onde d'un vocal déplace la lecture à cet endroit.
    const pisteVocale = evenement.target.closest(".chat-vocal-piste");
    if (pisteVocale) {
      const bulleVocale = pisteVocale.closest(".chat-bulle");
      const audio = bulleVocale ? bulleVocale.querySelector("audio.chat-vocal-source") : null;
      if (audio && isFinite(audio.duration) && audio.duration > 0) {
        const rect = pisteVocale.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (evenement.clientX - rect.left) / (rect.width || 1)));
        try {
          audio.currentTime = ratio * audio.duration;
        } catch (erreur) {
          // Le navigateur n'accepte pas encore le déplacement : on garde la lecture simple.
        }
        if (audio.paused) {
          const lecture = audio.play();
          if (lecture && typeof lecture.catch === "function") lecture.catch(() => {});
        }
      }
      return;
    }
    const boutonLecture = evenement.target.closest(".chat-vocal-play");
    if (boutonLecture) {
      const bulleVocale = boutonLecture.closest(".chat-bulle");
      const audio = bulleVocale ? bulleVocale.querySelector("audio.chat-vocal-source") : null;
      if (audio) {
        if (audio.paused) {
          const lecture = audio.play();
          if (lecture && typeof lecture.catch === "function") {
            lecture.catch(() => {});
          }
        } else {
          audio.pause();
        }
      }
      return;
    }
    const bulle = evenement.target.closest(".chat-bulle");
    if (!bulle || !chatActif) return;
    choisirReponseMessage(
      bulle.dataset.repondreId,
      bulle.dataset.repondrePseudo,
      bulle.dataset.repondreExtrait
    );
  });

  // Accessibilité : Entrée/Espace sur une bulle vocale (hors bouton lecture) la cite en réponse.
  $("chat-messages").addEventListener("keydown", (evenement) => {
    if (evenement.key !== "Enter" && evenement.key !== " ") return;
    const cible = evenement.target;
    if (!cible || cible.closest(".chat-vocal-play")) return;
    const bulle = cible.closest(".chat-bulle-vocal");
    if (!bulle || !chatActif) return;
    evenement.preventDefault();
    choisirReponseMessage(
      bulle.dataset.repondreId,
      bulle.dataset.repondrePseudo,
      bulle.dataset.repondreExtrait
    );
  });

  $("btn-annuler-reponse").addEventListener("click", () => {
    annulerReponseMessage();
  });

  // Depuis l'onglet Flamme : la carte du groupe ouvre le chat du Groupe Flamme.
  $("btn-ouvrir-chat").addEventListener("click", () => {
    if (groupeActuel) {
      ouvrirDiscussionGroupe(groupeActuel.id);
    }
  });
  $("btn-fermer-chat").addEventListener("click", () => {
    fermerChatPlein();
  });

  // --- Envoyer un message (bouton uniquement : Entrée fait un retour à la ligne) ---
  $("form-chat").addEventListener("submit", async (evenement) => {
    evenement.preventDefault();
    if (!utilisateurCourant || !chatActif) {
      return;
    }
    const conversation = chatActif;
    const conversationId = conversation.conversationId;

    const message = $("msg-chat");
    const bouton = $("btn-envoyer-message");
    const champ = $("chat-saisie");
    viderMessage(message);

    const texte = champ.value.trim();
    if (texte.length === 0) {
      afficherMessage(message, "Écris un message avant de l'envoyer.", "erreur");
      champ.focus();
      return;
    }
    if ([...texte].length > MAX_MESSAGE) {
      afficherMessage(message, "Message trop long : 500 caractères maximum.", "erreur");
      champ.focus();
      return;
    }

    // Le message auquel on répond (facultatif) : son identifiant part avec le message.
    const cibleId = reponseCible ? reponseCible.id : null;

    bouton.disabled = true;
    bouton.setAttribute("aria-busy", "true");
    try {
      const params = { p_contenu: texte, p_repond_a_id: cibleId };
      if (conversation.type === "prive") {
        params.p_destinataire_id = conversation.amiId;
      }
      const { data, error } = await supabase.rpc(
        conversation.type === "prive" ? "envoyer_message_prive" : "envoyer_message_groupe",
        params
      );
      // Déconnecté ou conversation changée pendant l'envoi : on n'affiche rien ici.
      if (!utilisateurCourant || !chatActif || chatActif.conversationId !== conversationId) {
        return;
      }
      if (error) {
        afficherMessage(message, messageErreurChat(error), "erreur");
        if (error.message && error.message.indexOf("MESSAGE_CIBLE_INTROUVABLE") !== -1) {
          reponseCible = null;
          majBarreReponse();
          majSelectionBulle();
        }
        return;
      }
      champ.value = "";
      majCompteurChat();
      ajusterHauteurSaisie();
      reponseCible = null;
      majBarreReponse();
      // Ajoute le message tout de suite, sans attendre le temps réel.
      if (data && data.id && !messagesChat.some((m) => String(m.id) === String(data.id))) {
        messagesChat.push(data);
      }
      afficherMessages(true);
      majSelectionBulle();
      // La liste des conversations (aperçu, heure) et le badge se mettent à jour.
      chargerConversations(true);
      champ.focus();
    } catch (erreur) {
      if (!utilisateurCourant || !chatActif || chatActif.conversationId !== conversationId) {
        return;
      }
      afficherMessage(message, "Oups, impossible d'envoyer le message. Vérifie ta connexion et réessaie.", "erreur");
    } finally {
      bouton.disabled = false;
      bouton.removeAttribute("aria-busy");
    }
  });

  // =====================================================================
  // MESSAGES VOCAUX (60 secondes maximum, bucket "vocaux")
  // =====================================================================

  // Met en pause tous les vocaux affichés, sauf celui qu'on veut jouer.
  function pauseTousLesVocaux(sauf) {
    document.querySelectorAll("#chat-messages audio.chat-vocal-source").forEach((audio) => {
      if (sauf && audio === sauf) return;
      if (!audio.paused) {
        try {
          audio.pause();
        } catch (erreur) {
          // Rien à faire : le lecteur n'est plus utilisable.
        }
      }
    });
  }

  // Petit identifiant unique pour le nom du fichier audio (sans dépendance).
  function identifiantAleatoire() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === "function") {
        return window.crypto.randomUUID();
      }
    } catch (erreur) {
      // On retombe sur l'identifiant ci-dessous.
    }
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
  }

  // Type audio de base envoyé au stockage (sans le suffixe ";codecs=...").
  function typeBaseAudio(type) {
    const base = String(type || "").split(";")[0].trim().toLowerCase();
    return base || "audio/webm";
  }

  // Extension du fichier audio selon le type enregistré par le navigateur.
  function extensionAudio(type) {
    const base = typeBaseAudio(type);
    if (base.indexOf("mp4") !== -1 || base.indexOf("m4a") !== -1 || base.indexOf("aac") !== -1) return "m4a";
    if (base.indexOf("ogg") !== -1) return "ogg";
    if (base.indexOf("mpeg") !== -1 || base.indexOf("mp3") !== -1) return "mp3";
    if (base.indexOf("wav") !== -1) return "wav";
    return "webm";
  }

  // Type audio accepté par le navigateur pour l'enregistrement (Chrome, Firefox, Safari).
  function choisirTypeVocal() {
    if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
      return "";
    }
    const candidats = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
      "audio/ogg;codecs=opus",
      "audio/ogg"
    ];
    for (let i = 0; i < candidats.length; i++) {
      if (MediaRecorder.isTypeSupported(candidats[i])) return candidats[i];
    }
    return "";
  }

  // --- Onde vocale : transformation des niveaux en barres et dessin ---

  // Rééchantillonne une liste de niveaux (0 à 1) pour obtenir exactement `nb` barres.
  function redimensionnerOndes(niveaux, nb) {
    const resultat = new Array(nb).fill(0);
    if (!niveaux || !niveaux.length) return resultat;
    for (let i = 0; i < nb; i++) {
      const debut = Math.floor((i * niveaux.length) / nb);
      const fin = Math.max(debut + 1, Math.floor(((i + 1) * niveaux.length) / nb));
      let valeur = 0;
      for (let j = debut; j < fin && j < niveaux.length; j++) {
        if (niveaux[j] > valeur) valeur = niveaux[j];
      }
      resultat[i] = Math.max(0, Math.min(1, valeur));
    }
    return resultat;
  }

  // Dessine une onde symétrique (barres arrondies) dans un canvas.
  // progression : null = tout dans la couleur principale ; 0 à 1 = partie écoutée en couleurActive.
  function dessinerOndes(canvas, niveaux, options) {
    if (!canvas) return;
    const opts = options || {};
    const rect = canvas.getBoundingClientRect();
    const largeur = Math.max(40, Math.round(rect.width || 200));
    const hauteur = Math.max(16, Math.round(rect.height || 34));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pxL = Math.round(largeur * dpr);
    const pxH = Math.round(hauteur * dpr);
    if (canvas.width !== pxL || canvas.height !== pxH) {
      canvas.width = pxL;
      canvas.height = pxH;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, largeur, hauteur);

    const couleur = opts.couleur || "rgba(255,255,255,0.42)";
    const couleurActive = opts.couleurActive || "#ffc53d";
    const progression = typeof opts.progression === "number" ? opts.progression : null;
    const barre = 3;
    const espace = 2;
    const nb = Math.max(6, Math.floor((largeur + espace) / (barre + espace)));
    const niveauxBarres = redimensionnerOndes(niveaux || [], nb);
    const largeurTotale = nb * barre + (nb - 1) * espace;
    const departX = (largeur - largeurTotale) / 2;
    const hauteurMax = hauteur - 4;
    const centreY = hauteur / 2;

    for (let i = 0; i < nb; i++) {
      const niveau = Math.max(0.06, niveauxBarres[i]);
      const h = Math.max(3, hauteurMax * (0.12 + 0.88 * niveau));
      const x = departX + i * (barre + espace);
      const y = centreY - h / 2;
      const remplie = progression === null ? true : (i + 0.5) / nb <= progression;
      ctx.fillStyle = remplie ? (progression === null ? couleur : couleurActive) : couleur;
      if (typeof ctx.roundRect === "function") {
        ctx.beginPath();
        ctx.roundRect(x, y, barre, h, barre / 2);
        ctx.fill();
      } else {
        ctx.fillRect(x, y, barre, h);
      }
    }
  }

  // Démarre l'écoute du micro pour dessiner l'onde en direct et garder les niveaux du vocal.
  function demarrerCaptureOndeVocal(flux) {
    arreterCaptureOndeVocal(true);
    vocalOnde.niveaux = [];
    vocalOnde.tampon = new Array(40).fill(0);
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx || !flux) return;
      const contexte = new Ctx();
      const source = contexte.createMediaStreamSource(flux);
      const analyseur = contexte.createAnalyser();
      analyseur.fftSize = 512;
      analyseur.smoothingTimeConstant = 0.55;
      // Gain à 0 : le micro est analysé sans être renvoyé dans les haut-parleurs.
      const muet = contexte.createGain();
      muet.gain.value = 0;
      source.connect(analyseur);
      analyseur.connect(muet);
      muet.connect(contexte.destination);
      vocalOnde.contexte = contexte;
      vocalOnde.source = source;
      vocalOnde.analyseur = analyseur;
      if (contexte.state === "suspended" && typeof contexte.resume === "function") {
        try {
          const reprise = contexte.resume();
          if (reprise && typeof reprise.catch === "function") reprise.catch(() => {});
        } catch (erreur) {
          // Le contexte reste utilisable pour l'analyse même suspendu sur certains navigateurs.
        }
      }
      const donnees = new Uint8Array(analyseur.fftSize);
      let dernierEchantillon = 0;
      vocalOnde.minuteur = setInterval(() => {
        if (vocalEtat !== "enregistrement" || !vocalOnde.analyseur) return;
        try {
          analyseur.getByteTimeDomainData(donnees);
        } catch (erreur) {
          return;
        }
        let somme = 0;
        for (let i = 0; i < donnees.length; i++) {
          const valeur = (donnees[i] - 128) / 128;
          somme += valeur * valeur;
        }
        const rms = Math.sqrt(somme / donnees.length);
        // Seuil de silence : le bruit de fond reste une petite ondulation, la parole monte franchement.
        // La courbe en racine évite de bloquer toutes les barres au maximum dès qu'on parle normalement.
        const amplitude = rms < 0.018
          ? 0.02
          : Math.max(0.04, Math.min(1, Math.pow(Math.min(1, rms / 0.4), 0.55) * 1.05));
        vocalOnde.tampon.push(amplitude);
        if (vocalOnde.tampon.length > 40) vocalOnde.tampon.shift();
        const maintenant = Date.now();
        if (maintenant - dernierEchantillon >= 80) {
          vocalOnde.niveaux.push(amplitude);
          dernierEchantillon = maintenant;
        }
        const canvas = $("chat-vocal-onde");
        if (canvas && !canvas.classList.contains("cache")) {
          dessinerOndes(canvas, vocalOnde.tampon, { couleur: "#ffb36b", couleurActive: "#ffb36b" });
        }
      }, 55);
    } catch (erreur) {
      // Pas d'onde en direct possible : l'enregistrement vocal continue normalement.
    }
  }

  // Arrête l'analyse du micro. effacer = true remet les niveaux à zéro (annulation / fermeture).
  function arreterCaptureOndeVocal(effacer) {
    if (vocalOnde.minuteur) {
      clearInterval(vocalOnde.minuteur);
      vocalOnde.minuteur = null;
    }
    try {
      if (vocalOnde.source) vocalOnde.source.disconnect();
    } catch (erreur) {
      // Rien à faire.
    }
    try {
      if (vocalOnde.contexte && vocalOnde.contexte.state !== "closed" &&
          typeof vocalOnde.contexte.close === "function") {
        const fermeture = vocalOnde.contexte.close();
        if (fermeture && typeof fermeture.catch === "function") fermeture.catch(() => {});
      }
    } catch (erreur) {
      // Rien à faire.
    }
    vocalOnde.contexte = null;
    vocalOnde.source = null;
    vocalOnde.analyseur = null;
    if (effacer) {
      vocalOnde.niveaux = [];
      vocalOnde.tampon = [];
    }
  }

  // Calcule les niveaux d'onde (0 à 1) depuis un fichier audio décodé.
  function calculerOndesDepuisBuffer(bufferAudio, nb) {
    try {
      const donnees = bufferAudio.getChannelData(0);
      if (!donnees || !donnees.length) return null;
      const niveauxBruts = [];
      let max = 0;
      for (let i = 0; i < nb; i++) {
        const debut = Math.floor((i * donnees.length) / nb);
        const fin = Math.max(debut + 1, Math.floor(((i + 1) * donnees.length) / nb));
        let somme = 0;
        let n = 0;
        for (let j = debut; j < fin && j < donnees.length; j++) {
          const valeur = donnees[j];
          somme += valeur * valeur;
          n++;
        }
        const rms = n ? Math.sqrt(somme / n) : 0;
        niveauxBruts.push(rms);
        if (rms > max) max = rms;
      }
      if (max <= 0) return new Array(nb).fill(0.05);
      return niveauxBruts.map((valeur) => Math.min(1, Math.sqrt(valeur / max)));
    } catch (erreur) {
      return null;
    }
  }

  function contexteAudioDecodage() {
    if (contexteDecodageAudio && contexteDecodageAudio.state !== "closed") return contexteDecodageAudio;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      contexteDecodageAudio = new Ctx();
    } catch (erreur) {
      contexteDecodageAudio = null;
    }
    return contexteDecodageAudio;
  }

  // Charge (et met en cache) l'onde d'un vocal envoyé, à partir de son fichier audio.
  function chargerOndesVocal(url) {
    if (!url) return Promise.resolve(null);
    const deja = vocalOndesCache[url];
    if (Array.isArray(deja)) return Promise.resolve(deja);
    if (deja === false) return Promise.resolve(null);
    if (deja && typeof deja.then === "function") return deja;
    const promesse = (async () => {
      try {
        if (typeof fetch !== "function") throw new Error("fetch indisponible");
        const reponse = await fetch(url, { mode: "cors" });
        if (!reponse.ok) throw new Error("telechargement");
        const donnees = await reponse.arrayBuffer();
        const contexte = contexteAudioDecodage();
        if (!contexte || typeof contexte.decodeAudioData !== "function") throw new Error("decodage");
        const bufferAudio = await new Promise((resolve, reject) => {
          let fini = false;
          const ok = (resultat) => { if (!fini) { fini = true; resolve(resultat); } };
          const ko = (erreur) => { if (!fini) { fini = true; reject(erreur || new Error("decodage")); } };
          try {
            const resultat = contexte.decodeAudioData(donnees, ok, ko);
            if (resultat && typeof resultat.then === "function") resultat.then(ok, ko);
          } catch (erreur) {
            ko(erreur);
          }
        });
        const niveaux = calculerOndesDepuisBuffer(bufferAudio, NB_BARRES_VOCAL);
        if (!niveaux || !niveaux.length) throw new Error("onde vide");
        vocalOndesCache[url] = niveaux;
        return niveaux;
      } catch (erreur) {
        vocalOndesCache[url] = false;
        return null;
      }
    })();
    vocalOndesCache[url] = promesse;
    return promesse;
  }

  // Applique des niveaux à des barres DOM (bulle vocale).
  function appliquerOndesBarres(barres, niveaux) {
    if (!barres || !barres.length) return;
    const valeurs = redimensionnerOndes(niveaux, barres.length);
    barres.forEach((barre, i) => {
      const niveau = Math.max(valeurs[i] || 0, 0.06);
      barre.style.height = Math.round(18 + 82 * niveau) + "%";
    });
  }

  // Pendant un vocal (enregistrement, écoute ou envoi), on empêche d'envoyer un texte par erreur.
  function majControlesPendantVocal(actif) {
    const champ = $("chat-saisie");
    const envoyer = $("btn-envoyer-message");
    const micro = $("btn-enregistrer-vocal");
    if (champ) champ.disabled = !!actif;
    if (envoyer) envoyer.disabled = !!actif;
    if (micro) {
      micro.disabled = !!actif;
      micro.classList.toggle("actif", !!actif);
    }
  }

  function libererFluxVocal() {
    if (vocalFlux) {
      vocalFlux.getTracks().forEach((piste) => {
        try {
          piste.stop();
        } catch (erreur) {
          // Le micro est déjà relâché.
        }
      });
      vocalFlux = null;
    }
  }

  function libererApercuVocal() {
    const audio = $("chat-vocal-audio");
    if (audio) {
      try {
        audio.pause();
      } catch (erreur) {
        // Rien à faire.
      }
      audio.removeAttribute("src");
      try {
        audio.load();
      } catch (erreur) {
        // Rien à faire.
      }
    }
    if (vocalUrlApercu) {
      try {
        URL.revokeObjectURL(vocalUrlApercu);
      } catch (erreur) {
        // Rien à faire.
      }
      vocalUrlApercu = null;
    }
    vocalBlob = null;
  }

  // Remet complètement l'enregistrement vocal à zéro (fermeture du chat, annulation, déconnexion).
  function arreterVocalEtReinitialiser() {
    vocalJeton += 1;
    clearInterval(vocalMinuteur);
    vocalMinuteur = null;
    if (vocalEnregistreur) {
      vocalAnnule = true;
      const enregistreur = vocalEnregistreur;
      vocalEnregistreur = null;
      try {
        if (enregistreur.state !== "inactive") enregistreur.stop();
      } catch (erreur) {
        // L'enregistreur est déjà arrêté.
      }
    }
    arreterCaptureOndeVocal(true);
    libererFluxVocal();
    libererApercuVocal();
    vocalMorceaux = [];
    vocalEtat = "inactif";
    vocalDureeSecondes = 0;
    const bloc = $("chat-vocal");
    if (bloc) bloc.classList.add("cache");
    const audio = $("chat-vocal-audio");
    if (audio) audio.classList.add("cache");
    const ondeCanvas = $("chat-vocal-onde");
    if (ondeCanvas) {
      ondeCanvas.classList.add("cache");
      const ctxOnde = ondeCanvas.getContext("2d");
      if (ctxOnde) ctxOnde.clearRect(0, 0, ondeCanvas.width, ondeCanvas.height);
    }
    const etat = $("chat-vocal-etat");
    if (etat) etat.classList.remove("cache");
    const point = $("chat-vocal-point");
    if (point) point.classList.add("cache");
    const temps = $("chat-vocal-temps");
    if (temps) temps.textContent = "0:00";
    const info = $("chat-vocal-info");
    if (info) info.textContent = "";
    const boutonEnvoyer = $("btn-vocal-envoyer");
    if (boutonEnvoyer) {
      boutonEnvoyer.disabled = false;
      boutonEnvoyer.textContent = "✓";
      boutonEnvoyer.setAttribute("aria-label", "Arrêter l'enregistrement");
    }
    majControlesPendantVocal(false);
  }

  // Chronomètre affiché pendant l'enregistrement ; arrêt automatique à 60 secondes.
  function majChronoVocal() {
    if (vocalEtat !== "enregistrement") return;
    const ecouleMs = Date.now() - vocalDebut;
    const secondes = Math.min(MAX_VOCAL_SECONDES, Math.floor(ecouleMs / 1000));
    vocalDureeSecondes = secondes;
    const temps = $("chat-vocal-temps");
    if (temps) temps.textContent = formaterDureeVocal(secondes);
    if (ecouleMs >= MAX_VOCAL_SECONDES * 1000) {
      const info = $("chat-vocal-info");
      if (info) info.textContent = "60 secondes atteintes : vocal prêt à être envoyé.";
      arreterEnregistrementVocal();
    }
  }

  // Stoppe l'enregistrement : le vocal devient écoutable puis envoyable (ou annulable).
  function arreterEnregistrementVocal() {
    if (vocalEtat !== "enregistrement" || !vocalEnregistreur) return;
    try {
      if (vocalEnregistreur.state !== "inactive") {
        vocalEnregistreur.stop();
      }
    } catch (erreur) {
      arreterVocalEtReinitialiser();
      afficherMessage($("msg-chat"), "L'enregistrement a échoué. Réessaie.", "erreur");
    }
  }

  async function demarrerVocal() {
    if (!utilisateurCourant || !chatActif) return;
    if (vocalEtat === "demande" || vocalEtat === "enregistrement" || vocalEtat === "envoi") return;
    const message = $("msg-chat");
    viderMessage(message);

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function" ||
        typeof MediaRecorder === "undefined") {
      afficherMessage(
        message,
        "Ton navigateur ne permet pas d'enregistrer un vocal. Essaie avec Chrome, Edge ou Firefox à jour.",
        "erreur"
      );
      return;
    }

    // Un aperçu précédent est remplacé par le nouvel enregistrement.
    libererApercuVocal();
    vocalMorceaux = [];
    vocalAnnule = false;
    const jeton = ++vocalJeton;

    // Pendant la demande d'accès au micro, la barre indique l'attente et permet d'annuler.
    vocalEtat = "demande";
    majControlesPendantVocal(true);
    const bloc = $("chat-vocal");
    bloc.classList.remove("cache");
    const apercu = $("chat-vocal-audio");
    apercu.classList.add("cache");
    const ondeCanvas = $("chat-vocal-onde");
    if (ondeCanvas) ondeCanvas.classList.add("cache");
    const etat = $("chat-vocal-etat");
    if (etat) etat.classList.remove("cache");
    const point = $("chat-vocal-point");
    if (point) point.classList.add("cache");
    $("chat-vocal-temps").textContent = "0:00";
    $("chat-vocal-info").textContent = "Demande d'accès au micro…";
    const boutonEnvoyer = $("btn-vocal-envoyer");
    boutonEnvoyer.disabled = true;
    boutonEnvoyer.textContent = "✓";
    boutonEnvoyer.setAttribute("aria-label", "Arrêter l'enregistrement et écouter le vocal");

    let flux = null;
    try {
      flux = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (erreur) {
      // Annulé ou conversation quittée pendant la demande : on ne touche à rien.
      if (jeton !== vocalJeton) return;
      arreterVocalEtReinitialiser();
      const nom = erreur && erreur.name ? erreur.name : "";
      if (nom === "NotAllowedError" || nom === "PermissionDeniedError" || nom === "SecurityError") {
        afficherMessage(message, "Micro refusé. Autorise le micro dans ton navigateur pour envoyer un vocal.", "erreur");
      } else if (nom === "NotFoundError" || nom === "DevicesNotFoundError") {
        afficherMessage(message, "Aucun micro détecté sur cet appareil.", "erreur");
      } else {
        afficherMessage(message, "Impossible d'accéder au micro. Vérifie qu'il est libre et réessaie.", "erreur");
      }
      return;
    }

    // Déconnecté, conversation fermée/changée ou demande annulée pendant l'autorisation : on relâche le micro.
    if (jeton !== vocalJeton || !utilisateurCourant || !chatActif) {
      if (flux) {
        try {
          flux.getTracks().forEach((piste) => piste.stop());
        } catch (erreur) {
          // Rien à faire : le micro est déjà relâché.
        }
      }
      return;
    }
    vocalFlux = flux;

    const type = choisirTypeVocal();
    try {
      vocalEnregistreur = type ? new MediaRecorder(vocalFlux, { mimeType: type }) : new MediaRecorder(vocalFlux);
    } catch (erreur) {
      try {
        vocalEnregistreur = new MediaRecorder(vocalFlux);
      } catch (erreur2) {
        arreterVocalEtReinitialiser();
        afficherMessage(message, "Impossible de démarrer l'enregistrement sur ce navigateur.", "erreur");
        return;
      }
    }

    const enregistreur = vocalEnregistreur;
    enregistreur.ondataavailable = (evenement) => {
      if (evenement.data && evenement.data.size > 0) {
        vocalMorceaux.push(evenement.data);
      }
    };
    enregistreur.onerror = () => {
      if (vocalEnregistreur !== enregistreur) return;
      arreterVocalEtReinitialiser();
      afficherMessage($("msg-chat"), "L'enregistrement a échoué. Réessaie.", "erreur");
    };
    enregistreur.onstop = () => {
      // Arrêt tardif d'un enregistreur déjà annulé/remplacé : on ignore son événement.
      if (vocalEnregistreur !== enregistreur || jeton !== vocalJeton) return;
      const annule = vocalAnnule;
      const dureeMs = Date.now() - vocalDebut;
      const morceaux = vocalMorceaux.slice();
      vocalEnregistreur = null;
      clearInterval(vocalMinuteur);
      vocalMinuteur = null;
      arreterCaptureOndeVocal(false);
      libererFluxVocal();
      vocalMorceaux = [];

      if (annule || !utilisateurCourant || !chatActif) {
        if (vocalEtat === "enregistrement") {
          arreterVocalEtReinitialiser();
        }
        return;
      }

      const messageChat = $("msg-chat");
      if (dureeMs < 500) {
        arreterVocalEtReinitialiser();
        afficherMessage(messageChat, "Vocal trop court : maintiens l'enregistrement au moins une seconde.", "erreur");
        return;
      }

      const typeBlob = (morceaux[0] && morceaux[0].type) || type || "audio/webm";
      const blob = new Blob(morceaux, { type: typeBlob });
      if (blob.size === 0) {
        arreterVocalEtReinitialiser();
        afficherMessage(messageChat, "L'enregistrement est vide. Réessaie.", "erreur");
        return;
      }
      if (blob.size > MAX_VOCAL_OCTETS) {
        arreterVocalEtReinitialiser();
        afficherMessage(messageChat, "Vocal trop lourd (2 Mo maximum). Réessaie avec un vocal plus court.", "erreur");
        return;
      }

      vocalBlob = blob;
      vocalDureeSecondes = Math.max(1, Math.min(MAX_VOCAL_SECONDES, Math.floor(dureeMs / 1000)));
      if (vocalUrlApercu) {
        try {
          URL.revokeObjectURL(vocalUrlApercu);
        } catch (erreur) {
          // Rien à faire.
        }
      }
      vocalUrlApercu = URL.createObjectURL(blob);
      const audio = $("chat-vocal-audio");
      audio.src = vocalUrlApercu;
      audio.classList.remove("cache");
      vocalEtat = "pret";

      // En aperçu, seule la barre audio (avec lecture/pause) reste visible à côté des boutons.
      const etat = $("chat-vocal-etat");
      if (etat) etat.classList.add("cache");
      $("chat-vocal-info").textContent = "Vocal prêt : écoute-le, puis envoie-le.";
      const boutonEnvoyer = $("btn-vocal-envoyer");
      boutonEnvoyer.disabled = false;
      boutonEnvoyer.textContent = "Envoyer";
      boutonEnvoyer.setAttribute("aria-label", "Envoyer le message vocal");
      // Onde figée du vocal enregistré (aperçu avant envoi).
      const canvasOnde = $("chat-vocal-onde");
      if (canvasOnde) {
        canvasOnde.classList.remove("cache");
        dessinerOndes(canvasOnde, vocalOnde.niveaux, { couleur: "#ffb36b", couleurActive: "#ffc53d" });
      }
    };

    vocalDebut = Date.now();
    vocalDureeSecondes = 0;
    vocalEtat = "enregistrement";
    majControlesPendantVocal(true);

    // La barre est déjà affichée depuis la demande de micro : on passe à l'enregistrement.
    if (etat) etat.classList.remove("cache");
    if (point) point.classList.remove("cache");
    $("chat-vocal-temps").textContent = "0:00";
    $("chat-vocal-info").textContent = "Enregistrement… (60 s max)";
    boutonEnvoyer.disabled = false;
    boutonEnvoyer.textContent = "✓";
    boutonEnvoyer.setAttribute("aria-label", "Arrêter l'enregistrement et écouter le vocal");

    try {
      enregistreur.start();
    } catch (erreur) {
      arreterVocalEtReinitialiser();
      afficherMessage(message, "Impossible de démarrer l'enregistrement sur ce navigateur.", "erreur");
      return;
    }
    // Onde en direct : les barres ondulent selon le volume du micro.
    const canvasOnde = $("chat-vocal-onde");
    if (canvasOnde) {
      canvasOnde.classList.remove("cache");
      dessinerOndes(canvasOnde, new Array(40).fill(0), { couleur: "#ffb36b", couleurActive: "#ffb36b" });
    }
    demarrerCaptureOndeVocal(vocalFlux);
    vocalMinuteur = setInterval(majChronoVocal, 200);
    majChronoVocal();
  }

  // Envoie le vocal : dépôt du fichier dans le bucket "vocaux" puis création du message.
  async function envoyerVocal() {
    if (!utilisateurCourant || !chatActif || !vocalBlob || vocalEtat !== "pret") return;
    const conversation = chatActif;
    const conversationId = conversation.conversationId;
    const uid = utilisateurCourant.id;
    const message = $("msg-chat");
    viderMessage(message);

    if (vocalBlob.size > MAX_VOCAL_OCTETS) {
      afficherMessage(message, "Vocal trop lourd (2 Mo maximum).", "erreur");
      return;
    }
    const duree = Math.max(1, Math.min(MAX_VOCAL_SECONDES, Math.round(Number(vocalDureeSecondes) || 1)));
    const cibleId = reponseCible ? reponseCible.id : null;
    const blob = vocalBlob;
    const typeEnvoi = typeBaseAudio(blob.type);
    const chemin = uid + "/messages/" + identifiantAleatoire() + "." + extensionAudio(blob.type);

    vocalEtat = "envoi";
    const jetonEnvoi = ++vocalJeton;
    const bouton = $("btn-vocal-envoyer");
    bouton.disabled = true;
    bouton.textContent = "Envoi…";
    $("chat-vocal-info").textContent = "Envoi du vocal…";

    let fichierEnvoye = false;
    try {
      const { error: erreurEnvoi } = await supabase.storage.from("vocaux").upload(chemin, blob, {
        contentType: typeEnvoi,
        upsert: false
      });
      if (erreurEnvoi) throw erreurEnvoi;
      fichierEnvoye = true;

      // Déconnecté ou conversation changée pendant l'envoi du fichier : on retire le fichier orphelin.
      if (!utilisateurCourant || utilisateurCourant.id !== uid || !chatActif ||
          chatActif.conversationId !== conversationId) {
        try {
          await supabase.storage.from("vocaux").remove([chemin]);
        } catch (erreurNettoyage) {
          // Nettoyage non bloquant.
        }
        return;
      }

      const { data: donneesUrl } = supabase.storage.from("vocaux").getPublicUrl(chemin);
      const mediaUrl = donneesUrl && donneesUrl.publicUrl ? donneesUrl.publicUrl : "";
      if (!mediaUrl) throw new Error("VOCAL_INVALIDE");
      // On garde l'onde captée pendant l'enregistrement pour l'afficher tout de suite dans la bulle.
      if (vocalOnde.niveaux && vocalOnde.niveaux.length) {
        vocalOndesCache[mediaUrl] = redimensionnerOndes(vocalOnde.niveaux, NB_BARRES_VOCAL);
      }

      const params = { p_media_url: mediaUrl, p_duree: duree, p_repond_a_id: cibleId };
      if (conversation.type === "prive") {
        params.p_destinataire_id = conversation.amiId;
      }
      const { data, error } = await supabase.rpc(
        conversation.type === "prive" ? "envoyer_vocal_prive" : "envoyer_vocal_groupe",
        params
      );
      if (error) throw error;

      if (!utilisateurCourant || utilisateurCourant.id !== uid || !chatActif ||
          chatActif.conversationId !== conversationId) {
        return;
      }
      reponseCible = null;
      majBarreReponse();
      if (data && data.id && !messagesChat.some((m) => String(m.id) === String(data.id))) {
        messagesChat.push(data);
      }
      afficherMessages(true);
      majSelectionBulle();
      // La liste des conversations (aperçu, heure) et le badge se mettent à jour.
      chargerConversations(true);
      if (jetonEnvoi === vocalJeton) arreterVocalEtReinitialiser();
    } catch (erreur) {
      if (fichierEnvoye) {
        try {
          await supabase.storage.from("vocaux").remove([chemin]);
        } catch (erreurNettoyage) {
          // Nettoyage non bloquant.
        }
      }
      if (!utilisateurCourant || utilisateurCourant.id !== uid || !chatActif ||
          chatActif.conversationId !== conversationId) {
        return;
      }
      // Conversation quittée puis rouverte pendant l'envoi : l'état du vocal a déjà été remis à zéro.
      if (jetonEnvoi !== vocalJeton) return;
      // Le vocal reste prêt : on peut réécouter et réessayer l'envoi.
      vocalEtat = "pret";
      bouton.disabled = false;
      bouton.textContent = "Envoyer";
      bouton.setAttribute("aria-label", "Envoyer le message vocal");
      const info = $("chat-vocal-info");
      if (info) info.textContent = "L'envoi a échoué. Tu peux réessayer.";
      afficherMessage(message, messageErreurChat(erreur), "erreur");
      if (erreur && String(erreur.message || "").indexOf("MESSAGE_CIBLE_INTROUVABLE") !== -1) {
        reponseCible = null;
        majBarreReponse();
        majSelectionBulle();
      }
    }
  }

  // --- Écouteurs des messages vocaux ---
  $("btn-enregistrer-vocal").addEventListener("click", () => {
    if (!utilisateurCourant || !chatActif) return;
    if (vocalEtat === "demande" || vocalEtat === "enregistrement" || vocalEtat === "envoi") return;
    demarrerVocal();
  });

  $("btn-vocal-envoyer").addEventListener("click", () => {
    if (vocalEtat === "enregistrement") {
      arreterEnregistrementVocal();
    } else if (vocalEtat === "pret") {
      envoyerVocal();
    }
  });

  $("btn-vocal-annuler").addEventListener("click", () => {
    if (vocalEtat === "envoi") return;
    arreterVocalEtReinitialiser();
    viderMessage($("msg-chat"));
    if (!$("chat-saisie").disabled) $("chat-saisie").focus();
  });

  $("chat-vocal-audio").addEventListener("play", () => {
    pauseTousLesVocaux(null);
  });

  // Pendant l'écoute de l'aperçu, l'onde se remplit au fil de la lecture.
  $("chat-vocal-audio").addEventListener("timeupdate", () => {
    if (vocalEtat !== "pret") return;
    const audio = $("chat-vocal-audio");
    const canvasOnde = $("chat-vocal-onde");
    if (!audio || !canvasOnde || canvasOnde.classList.contains("cache")) return;
    const total = isFinite(audio.duration) && audio.duration > 0
      ? audio.duration
      : Number(vocalDureeSecondes) || 0;
    const progression = total > 0 ? Math.min(1, (audio.currentTime || 0) / total) : 0;
    dessinerOndes(canvasOnde, vocalOnde.niveaux, {
      couleur: "#ffb36b",
      couleurActive: "#ffc53d",
      progression
    });
  });

  $("chat-vocal-audio").addEventListener("ended", () => {
    if (vocalEtat !== "pret") return;
    const canvasOnde = $("chat-vocal-onde");
    if (canvasOnde && !canvasOnde.classList.contains("cache")) {
      dessinerOndes(canvasOnde, vocalOnde.niveaux, { couleur: "#ffb36b", couleurActive: "#ffc53d" });
    }
  });

  // =====================================================================
  // PROFIL (bêta, étape 2)
  // =====================================================================

  // Traduit les erreurs du profil en messages clairs.
  function messageErreurProfil(erreur) {
    const texte = erreur && erreur.message ? erreur.message : "";
    if (texte.indexOf("NOM_TROP_LONG") !== -1) return "Le nom affiché doit faire 30 caractères maximum.";
    if (texte.indexOf("BIO_TROP_LONG") !== -1) return "La bio doit faire 120 caractères maximum.";
    if (texte.indexOf("VISIBILITE_INVALIDE") !== -1) return "Ce réglage de confidentialité n'est pas valide.";
    if (texte.indexOf("AVATAR_INVALIDE") !== -1) return "L'adresse de la photo n'est pas valide.";
    if (texte.indexOf("NON_CONNECTE") !== -1) return "Ta session a expiré. Reconnecte-toi.";
    if (texte.indexOf("PROFIL_INTROUVABLE") !== -1) return "Profil introuvable. Recharge la page.";
    return "Oups, un problème est survenu. Vérifie ta connexion et réessaie.";
  }

  function initialeAvatar(pseudo) {
    const texte = (pseudo || "?").trim();
    return texte ? texte.charAt(0).toUpperCase() : "?";
  }

  function majCompteurBio() {
    const longueur = [...$("profil-bio").value].length;
    $("profil-bio-compteur").textContent = longueur + "/" + MAX_BIO_PROFIL;
    $("profil-bio-compteur").classList.toggle("limite", longueur >= MAX_BIO_PROFIL);
  }

  function majBoutonsVisibilite() {
    const visibilite = profil && profil.visibilite === "tous" ? "tous" : "amis";
    document.querySelectorAll(".profil-choix").forEach((bouton) => {
      const actif = bouton.getAttribute("data-visibilite") === visibilite;
      bouton.classList.toggle("actif", actif);
      bouton.setAttribute("aria-checked", actif ? "true" : "false");
    });
  }

  // Calcule le stade du dragon à partir des jours de flamme validés
  // (mêmes seuils que la fonction serveur etat_mascotte).
  function stadeDragonPour(jours) {
    let courant = STADES_DRAGON[0];
    let suivant = STADES_DRAGON[1];
    STADES_DRAGON.forEach((stade, index) => {
      if (jours >= stade.min) {
        courant = stade;
        suivant = STADES_DRAGON[index + 1] || null;
      }
    });
    return { courant, suivant };
  }

  function afficherDragonProfil(jours) {
    const total = Math.max(0, Number(jours) || 0);
    const { courant, suivant } = stadeDragonPour(total);

    const carte = $("profil-dragon");
    const estFinal = courant.stade === 5;
    carte.classList.toggle("final", estFinal);

    $("profil-dragon-niv").textContent = String(total);
    $("profil-dragon-nom").textContent = courant.nom + (estFinal ? " 👑" : "");

    let detail = total + (total > 1 ? " jours" : " jour") +
      " de flamme validé" + (total > 1 ? "s" : "");
    let pct = 100;
    if (suivant) {
      const reste = Math.max(suivant.min - total, 0);
      detail += " · encore " + reste + (reste > 1 ? " jours" : " jour") +
        " avant « " + suivant.nom + " »";
      pct = Math.round(((total - courant.min) / (suivant.min - courant.min)) * 100);
      pct = Math.max(0, Math.min(99, pct));
    }
    $("profil-dragon-detail").textContent = detail;
    $("profil-dragon-remplissage").style.width = pct + "%";
    $("profil-dragon-jauge").setAttribute("aria-valuenow", String(pct));

    const image = $("profil-dragon-image");
    const source = IMAGES_MASCOTTE[courant.stade] || IMAGES_MASCOTTE[1];
    if (image.getAttribute("src") !== source) {
      image.src = source;
    }
  }

  // Affiche le profil et ses statistiques (remplit le formulaire seulement si demandé,
  // pour ne pas écraser une saisie en cours lors d'un simple rafraîchissement).
  function afficherProfil(remplirFormulaire) {
    const p = profil;
    if (!p) {
      return;
    }

    $("profil-nom-affiche").textContent = p.nom_affiche || p.pseudo || "?";
    $("profil-pseudo").textContent = "@" + (p.pseudo || "?");

    const bio = p.bio ? "« " + p.bio + " »" : "";
    $("profil-bio-affiche").textContent = bio;
    $("profil-bio-affiche").classList.toggle("cache", !bio);

    const image = $("profil-avatar-image");
    const initiale = $("profil-avatar-initiale");
    if (p.avatar_url) {
      if (image.getAttribute("src") !== p.avatar_url) {
        image.src = p.avatar_url;
      }
      image.alt = "Photo de profil de " + (p.pseudo || "?");
      image.classList.remove("cache");
      initiale.classList.add("cache");
    } else {
      image.classList.add("cache");
      image.removeAttribute("src");
      initiale.textContent = initialeAvatar(p.pseudo);
      initiale.classList.remove("cache");
    }

    $("profil-nb-amis").textContent = String(Number(p.nb_amis) || 0);
    $("profil-nb-groupes").textContent = p.a_groupe ? "1" : "0";
    const nomGroupe = p.a_groupe ? (p.nom_groupe || "Mon groupe") : "Aucun groupe";
    $("profil-groupe-nom").textContent = nomGroupe;
    $("profil-groupe-nom").title = nomGroupe;
    $("profil-nb-flammes").textContent = String(Number(p.jours_valides) || 0);

    afficherDragonProfil(p.jours_valides);
    majBoutonsVisibilite();

    if (remplirFormulaire) {
      $("profil-nom").value = p.nom_affiche || "";
      $("profil-bio").value = p.bio || "";
      profilFormulaireModifie = false;
      majCompteurBio();
    }
    // La photo de profil vient peut-être d'arriver : on rafraîchit l'avatar de « Mon statut ».
    afficherMonStatutStory();
  }

  // Récupère le profil et les statistiques réelles auprès du serveur.
  async function chargerProfil(remplirFormulaire) {
    if (!utilisateurCourant) {
      return;
    }
    try {
      const { data, error } = await supabase.rpc("mon_profil");
      if (error) {
        throw error;
      }
      if (!data) {
        return;
      }
      profil = data;
      afficherProfil(remplirFormulaire === true);
    } catch (erreur) {
      // Silence réseau : on garde ce qui est déjà affiché.
    }
  }

  function reinitialiserProfil() {
    profil = null;
    profilFormulaireModifie = false;
    envoiAvatarEnCours = false;
    visibiliteEnCours = false;
    viderMessage($("msg-profil"));
    $("form-profil").reset();
    majCompteurBio();

    $("profil-nom-affiche").textContent = "…";
    $("profil-pseudo").textContent = "@…";
    $("profil-bio-affiche").textContent = "";
    $("profil-bio-affiche").classList.add("cache");
    $("profil-avatar-image").classList.add("cache");
    $("profil-avatar-image").removeAttribute("src");
    $("profil-avatar-initiale").textContent = "?";
    $("profil-avatar-initiale").classList.remove("cache");
    $("profil-nb-amis").textContent = "0";
    $("profil-nb-groupes").textContent = "0";
    $("profil-groupe-nom").textContent = "Aucun groupe";
    $("profil-groupe-nom").title = "Aucun groupe";
    $("profil-nb-flammes").textContent = "0";

    $("btn-avatar").disabled = false;
    $("btn-avatar").classList.remove("envoi");
    $("btn-enregistrer-profil").disabled = false;
    document.querySelectorAll(".profil-choix").forEach((bouton) => {
      bouton.disabled = false;
    });
    afficherDragonProfil(0);
    majBoutonsVisibilite();
    reinitialiserBloques();
  }

  // --- Enregistrer le nom affiché et la bio ---
  $("profil-nom").addEventListener("input", () => {
    profilFormulaireModifie = true;
  });

  $("profil-bio").addEventListener("input", () => {
    profilFormulaireModifie = true;
    majCompteurBio();
  });

  $("form-profil").addEventListener("submit", async (evenement) => {
    evenement.preventDefault();
    if (!utilisateurCourant) {
      return;
    }
    const message = $("msg-profil");
    const bouton = $("btn-enregistrer-profil");
    viderMessage(message);

    const nom = $("profil-nom").value.trim();
    const bio = $("profil-bio").value.trim();
    if ([...nom].length > MAX_NOM_PROFIL) {
      afficherToast(message, "Le nom affiché doit faire 30 caractères maximum.", "erreur", 4000);
      $("profil-nom").focus();
      return;
    }
    if ([...bio].length > MAX_BIO_PROFIL) {
      afficherToast(message, "La bio doit faire 120 caractères maximum.", "erreur", 4000);
      $("profil-bio").focus();
      return;
    }

    activerBouton(bouton, false, "Enregistrement...");
    try {
      const { data, error } = await supabase.rpc("maj_mon_profil", {
        p_nom_affiche: nom,
        p_bio: bio
      });
      if (error) {
        throw error;
      }
      if (profil && data) {
        profil.nom_affiche = data.nom_affiche;
        profil.bio = data.bio;
      }
      // Le serveur a nettoyé les espaces : on réaffiche les valeurs enregistrées.
      $("profil-nom").value = (data && data.nom_affiche) || "";
      $("profil-bio").value = (data && data.bio) || "";
      profilFormulaireModifie = false;
      majCompteurBio();
      afficherProfil(false);
      afficherToast(message, "Profil enregistré ✅", "succes", 2500);
    } catch (erreur) {
      afficherToast(message, messageErreurProfil(erreur), "erreur", 4500);
    } finally {
      activerBouton(bouton, true);
    }
  });

  // --- Confidentialité : amis seulement (par défaut) ou tout le monde ---
  document.querySelectorAll(".profil-choix").forEach((bouton) => {
    bouton.addEventListener("click", async () => {
      if (!utilisateurCourant || visibiliteEnCours) {
        return;
      }
      const cible = bouton.getAttribute("data-visibilite");
      if (!profil || profil.visibilite === cible) {
        return;
      }
      const message = $("msg-profil");
      viderMessage(message);
      visibiliteEnCours = true;
      document.querySelectorAll(".profil-choix").forEach((b) => {
        b.disabled = true;
      });
      try {
        const { data, error } = await supabase.rpc("maj_visibilite", { p_visibilite: cible });
        if (error) {
          throw error;
        }
        if (profil) {
          profil.visibilite = data || cible;
        }
        majBoutonsVisibilite();
        afficherToast(message, "Confidentialité enregistrée ✅", "succes", 2500);
      } catch (erreur) {
        afficherToast(message, messageErreurProfil(erreur), "erreur", 4500);
        majBoutonsVisibilite();
      } finally {
        visibiliteEnCours = false;
        document.querySelectorAll(".profil-choix").forEach((b) => {
          b.disabled = false;
        });
      }
    });
  });

  // --- Avatar : photo réduite en 256 x 256 dans l'appareil puis envoyée ---
  $("btn-avatar").addEventListener("click", () => {
    if (!utilisateurCourant || envoiAvatarEnCours) {
      return;
    }
    $("fichier-avatar").value = "";
    $("fichier-avatar").click();
  });

  // Réduit l'image choisie en carré 256 x 256 (webp si possible, sinon jpeg).
  function compresserAvatar(fichier) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(fichier);
      const image = new Image();
      image.onload = () => {
        try {
          const largeur = image.naturalWidth || image.width;
          const hauteur = image.naturalHeight || image.height;
          const cote = Math.min(largeur, hauteur);
          if (!cote) {
            URL.revokeObjectURL(url);
            reject(new Error("IMAGE_INVALIDE"));
            return;
          }
          const canvas = document.createElement("canvas");
          canvas.width = TAILLE_AVATAR;
          canvas.height = TAILLE_AVATAR;
          const contexte = canvas.getContext("2d");
          if (!contexte) {
            URL.revokeObjectURL(url);
            reject(new Error("IMAGE_INVALIDE"));
            return;
          }
          contexte.imageSmoothingEnabled = true;
          contexte.imageSmoothingQuality = "high";
          const departX = (largeur - cote) / 2;
          const departY = (hauteur - cote) / 2;
          contexte.drawImage(image, departX, departY, cote, cote, 0, 0, TAILLE_AVATAR, TAILLE_AVATAR);
          URL.revokeObjectURL(url);

          let type = "image/webp";
          try {
            if (canvas.toDataURL("image/webp").indexOf("data:image/webp") !== 0) {
              type = "image/jpeg";
            }
          } catch (erreur) {
            type = "image/jpeg";
          }
          canvas.toBlob((blob) => {
            if (blob) {
              resolve(blob);
            } else {
              reject(new Error("IMAGE_INVALIDE"));
            }
          }, type, QUALITE_AVATAR);
        } catch (erreur) {
          URL.revokeObjectURL(url);
          reject(new Error("IMAGE_INVALIDE"));
        }
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("IMAGE_INVALIDE"));
      };
      image.src = url;
    });
  }

  $("fichier-avatar").addEventListener("change", async () => {
    const input = $("fichier-avatar");
    const fichier = input.files && input.files[0];
    input.value = "";
    if (!fichier || !utilisateurCourant || envoiAvatarEnCours) {
      return;
    }

    const message = $("msg-profil");
    viderMessage(message);
    if (!/^image\//i.test(fichier.type)) {
      afficherToast(message, "Choisis une image (photo de ton téléphone ou de ton ordinateur).", "erreur", 4000);
      return;
    }
    if (fichier.size > POIDS_MAX_SOURCE_AVATAR) {
      afficherToast(message, "Image trop lourde (15 Mo maximum).", "erreur", 4000);
      return;
    }

    envoiAvatarEnCours = true;
    const bouton = $("btn-avatar");
    bouton.disabled = true;
    bouton.classList.add("envoi");
    afficherToast(message, "Préparation de ta photo...", "", 60000);

    try {
      const blob = await compresserAvatar(fichier);
      const extension = blob.type === "image/jpeg" ? "jpg" : "webp";
      const chemin = utilisateurCourant.id + "/avatar." + extension;

      const { error: erreurEnvoi } = await supabase.storage
        .from("avatars")
        .upload(chemin, blob, { contentType: blob.type, upsert: true, cacheControl: "3600" });
      if (erreurEnvoi) {
        throw erreurEnvoi;
      }

      const { data: donneesUrl } = supabase.storage.from("avatars").getPublicUrl(chemin);
      const url = donneesUrl.publicUrl + "?v=" + Date.now();
      const { data: urlEnregistree, error: erreurRpc } = await supabase.rpc("maj_mon_avatar", {
        p_avatar_url: url
      });
      if (erreurRpc) {
        throw erreurRpc;
      }
      if (profil) {
        profil.avatar_url = urlEnregistree || url;
        afficherProfil(false);
      } else {
        await chargerProfil(true);
      }
      afficherToast(message, "Photo de profil enregistrée ✅", "succes", 2500);
    } catch (erreur) {
      const code = erreur && erreur.message ? erreur.message : String(erreur || "");
      if (code.indexOf("IMAGE_INVALIDE") !== -1) {
        afficherToast(message, "Impossible de lire cette image. Essaie avec une autre photo.", "erreur", 4500);
      } else if (/bucket|mime|size|exceeded|too large|payload/i.test(code)) {
        afficherToast(message, "Photo refusée (format ou taille). Essaie une autre image.", "erreur", 4500);
      } else {
        afficherToast(message, messageErreurProfil(erreur), "erreur", 4500);
      }
    } finally {
      envoiAvatarEnCours = false;
      bouton.disabled = false;
      bouton.classList.remove("envoi");
    }
  });

  // « Voir mon dragon » ouvre l'onglet Flamme (la page du groupe).
  $("btn-voir-dragon").addEventListener("click", () => {
    choisirOnglet("flamme");
  });

  // =====================================================================
  // AMIS (bêta, étape 3)
  // =====================================================================

  let amis = null;                 // Dernières données reçues de mes_amis()
  let amisCharges = false;         // Vrai dès que l'onglet Amis a été chargé une fois
  let amisEnCours = false;         // Une action Amis est en cours (évite les doubles clics)
  let demandesOuvertes = null;     // null = automatique, true/false = choix de l'utilisateur
  let minuteurRechercheAmis = null;
  let jetonRechercheAmis = 0;      // Ignore les réponses d'une recherche dépassée
  let derniersResultatsAmis = [];
  let boutonRetraitArme = null;
  let minuteurRetrait = null;
  let canalAmis = null;            // Écoute le temps réel des demandes et amitiés
  let minuteurAmisTempsReel = null;
  const DELAI_RAFRAICHISSEMENT_AMIS = 250;
  const INTERVALLE_VERIF_AMIS = 20000;

  // Bloquer / signaler (bêta, étape 4)
  let dialogueAmis = null;         // Dialogue ouvert : menu, blocage ou signalement
  let bloques = null;              // Comptes bloqués affichés dans le Profil
  let bloquesCharges = false;
  let bloquesErreur = false;
  let deblocageEnCours = false;
  const MOTIFS_SIGNALEMENT = [
    "Harcèlement ou insultes",
    "Contenu inapproprié",
    "Spam ou arnaque",
    "Usurpation d'identité",
    "Autre"
  ];

  function donneesAmisVides() {
    return { demandes_recues: [], demandes_envoyees: [], amis: [], suggestions: [] };
  }

  // Traduit les erreurs des fonctions Amis en messages clairs.
  function messageErreurAmis(erreur) {
    const texte = erreur && erreur.message ? erreur.message : "";
    if (texte.indexOf("PSEUDO_INTROUVABLE") !== -1) return "Ce pseudo n'existe pas.";
    if (texte.indexOf("SOI_MEME") !== -1) return "Tu ne peux pas t'ajouter toi-même.";
    if (texte.indexOf("DEJA_AMIS") !== -1) return "Vous êtes déjà amis.";
    if (texte.indexOf("DEMANDE_DEJA_ENVOYEE") !== -1) return "Une demande est déjà partie vers ce pseudo.";
    if (texte.indexOf("DEMANDE_DEJA_RECUE") !== -1) return "Cette personne t'a déjà envoyé une demande.";
    if (texte.indexOf("DEMANDE_DEJA_TRAITEE") !== -1) return "Cette demande a déjà été traitée.";
    if (texte.indexOf("DEMANDE_INTROUVABLE") !== -1) return "Cette demande n'existe plus.";
    if (texte.indexOf("AMI_INTROUVABLE") !== -1) return "Cette personne n'est plus dans ta liste d'amis.";
    if (texte.indexOf("BLOQUE_INTROUVABLE") !== -1) return "Ce compte n'est plus dans ta liste de comptes bloqués.";
    if (texte.indexOf("BLOQUAGE") !== -1) return "Impossible : un blocage est en place entre vous.";
    if (texte.indexOf("MOTIF_INVALIDE") !== -1) return "Choisis un motif pour ton signalement.";
    if (texte.indexOf("DEJA_SIGNALE") !== -1) return "Tu as déjà signalé cette personne pour ce motif.";
    if (texte.indexOf("STORY_INTROUVABLE") !== -1) return "Cette story n'est plus disponible.";
    if (texte.indexOf("STORY_VIDE") !== -1) return "Ajoute du texte ou une photo.";
    if (texte.indexOf("STORY_TROP_LONGUE") !== -1) return "Le texte fait plus de 300 caractères.";
    if (texte.indexOf("NON_CONNECTE") !== -1) return "Ta session a expiré. Reconnecte-toi.";
    return "Oups, un problème est survenu. Vérifie ta connexion et réessaie.";
  }

  function toastAmis(texte, type, duree) {
    afficherToast($("msg-amis"), texte, type, duree || 3000);
  }

  async function appelAmis(nom, params) {
    const { data, error } = await supabase.rpc(nom, params || {});
    if (error) {
      throw error;
    }
    return data;
  }

  // Date simple au format jj/mm/aaaa (convention de l'app).
  function formatDateFr(valeur) {
    const date = valeur ? new Date(valeur) : null;
    if (!date || isNaN(date.getTime())) {
      return "";
    }
    return deuxChiffres(date.getDate()) + "/" + deuxChiffres(date.getMonth() + 1) + "/" + date.getFullYear();
  }

  // Avatar rond : photo de profil si elle existe, sinon l'initiale du pseudo.
  function creerAvatarAmis(pseudo, avatarUrl) {
    const enveloppe = document.createElement("span");
    enveloppe.className = "amis-avatar";
    if (avatarUrl) {
      const image = document.createElement("img");
      image.className = "amis-avatar-image";
      image.src = avatarUrl;
      image.alt = "Photo de profil de " + (pseudo || "?");
      image.loading = "lazy";
      image.decoding = "async";
      image.addEventListener("error", () => {
        const initiale = document.createElement("span");
        initiale.className = "amis-avatar-initiale";
        initiale.textContent = initialeAvatar(pseudo);
        enveloppe.replaceChildren(initiale);
      });
      enveloppe.appendChild(image);
    } else {
      const initiale = document.createElement("span");
      initiale.className = "amis-avatar-initiale";
      initiale.textContent = initialeAvatar(pseudo);
      enveloppe.appendChild(initiale);
    }
    return enveloppe;
  }

  function creerBoutonAmis(texte, action, classes, infos) {
    const bouton = document.createElement("button");
    bouton.type = "button";
    bouton.className = "amis-btn " + classes;
    bouton.textContent = texte;
    bouton.setAttribute("data-action-amis", action);
    Object.keys(infos || {}).forEach((cle) => {
      bouton.dataset[cle] = infos[cle];
    });
    return bouton;
  }

  // Petit bouton « ⋯ » qui ouvre le menu Signaler / Bloquer sur une personne.
  function creerBoutonMenuPersonne(personne, classeEnPlus) {
    const bouton = creerBoutonAmis("⋯", "menu", "amis-btn-menu" + (classeEnPlus ? " " + classeEnPlus : ""), {
      pseudo: personne.pseudo,
      avatarUrl: personne.avatar_url || ""
    });
    bouton.setAttribute("aria-label", "Actions pour @" + personne.pseudo);
    bouton.setAttribute("aria-haspopup", "dialog");
    bouton.title = "Actions";
    return bouton;
  }

  // Une ligne : avatar + @pseudo (+ petite ligne d'info) + état et/ou boutons.
  function creerLigneAmi(personne, options) {
    const ligne = document.createElement("li");
    ligne.className = "amis-ligne";
    ligne.appendChild(creerAvatarAmis(personne.pseudo, personne.avatar_url));

    const infos = document.createElement("div");
    infos.className = "amis-ligne-infos";
    const pseudo = document.createElement("span");
    pseudo.className = "amis-ligne-pseudo";
    pseudo.textContent = "@" + personne.pseudo;
    infos.appendChild(pseudo);
    if (options.sous) {
      const sous = document.createElement("span");
      sous.className = "amis-ligne-sous";
      sous.textContent = options.sous;
      infos.appendChild(sous);
    }
    ligne.appendChild(infos);

    const actions = document.createElement("div");
    actions.className = "amis-ligne-actions";
    if (options.etat) {
      const etat = document.createElement("span");
      etat.className = "amis-ligne-etat";
      etat.textContent = options.etat;
      actions.appendChild(etat);
    }
    (options.actions || []).forEach((bouton) => actions.appendChild(bouton));
    if (personne.pseudo) {
      actions.appendChild(creerBoutonMenuPersonne(personne));
    }
    ligne.appendChild(actions);
    return ligne;
  }

  // --- Bannière des demandes (reçues + envoyées) ---
  function afficherDemandesAmis() {
    const recues = (amis && amis.demandes_recues) || [];
    const envoyees = (amis && amis.demandes_envoyees) || [];
    const total = recues.length + envoyees.length;

    let compteur = "Aucune demande en attente";
    if (recues.length && envoyees.length) {
      compteur = recues.length + (recues.length > 1 ? " demandes reçues" : " demande reçue") +
        " · " + envoyees.length + (envoyees.length > 1 ? " envoyées" : " envoyée");
    } else if (recues.length) {
      compteur = recues.length + (recues.length > 1 ? " demandes reçues" : " demande reçue");
    } else if (envoyees.length) {
      compteur = envoyees.length + (envoyees.length > 1 ? " demandes envoyées" : " demande envoyée");
    }
    $("amis-demandes-compteur").textContent = compteur;

    // Par défaut, on montre tout de suite les demandes reçues (il faut y répondre).
    const ouvert = demandesOuvertes === null ? recues.length > 0 : demandesOuvertes;
    const bouton = $("btn-voir-demandes");
    bouton.classList.toggle("cache", total === 0);
    bouton.setAttribute("aria-expanded", ouvert ? "true" : "false");
    bouton.textContent = ouvert ? "Réduire ‹" : "Voir tout ›";

    $("amis-demandes-liste").classList.toggle("cache", total === 0 || !ouvert);
    $("amis-demandes-recues-bloc").classList.toggle("cache", recues.length === 0);
    $("amis-demandes-envoyees-bloc").classList.toggle("cache", envoyees.length === 0);

    const ulRecues = $("amis-demandes-recues");
    ulRecues.replaceChildren();
    recues.forEach((demande) => {
      const date = formatDateFr(demande.created_at);
      ulRecues.appendChild(creerLigneAmi(demande, {
        sous: date ? "Demande du " + date : "",
        actions: [
          creerBoutonAmis("Accepter", "repondre", "amis-btn-accepter", { demandeId: demande.id, accepter: "true" }),
          creerBoutonAmis("Refuser", "repondre", "amis-btn-refuser", { demandeId: demande.id, accepter: "false" })
        ]
      }));
    });

    const ulEnvoyees = $("amis-demandes-envoyees");
    ulEnvoyees.replaceChildren();
    envoyees.forEach((demande) => {
      const date = formatDateFr(demande.created_at);
      ulEnvoyees.appendChild(creerLigneAmi(demande, {
        sous: date ? "Envoyée le " + date : "",
        actions: [
          creerBoutonAmis("Annuler", "annuler", "amis-btn-annuler", { demandeId: demande.id })
        ]
      }));
    });
  }

  // --- Suggestions : uniquement des personnes avec au moins 1 ami en commun ---
  function afficherSuggestionsAmis() {
    const conteneur = $("amis-suggestions");
    const suggestions = (amis && amis.suggestions) || [];
    conteneur.replaceChildren();

    suggestions.forEach((suggestion) => {
      const carte = document.createElement("div");
      carte.className = "amis-suggestion";
      carte.appendChild(creerAvatarAmis(suggestion.pseudo, suggestion.avatar_url));

      const pseudo = document.createElement("span");
      pseudo.className = "amis-suggestion-pseudo";
      pseudo.textContent = "@" + suggestion.pseudo;
      carte.appendChild(pseudo);

      const communs = document.createElement("span");
      communs.className = "amis-suggestion-communs";
      const nombre = Number(suggestion.amis_en_commun) || 0;
      communs.textContent = nombre + (nombre > 1 ? " amis en commun" : " ami en commun");
      carte.appendChild(communs);

      carte.appendChild(creerBoutonAmis("Ajouter", "envoyer", "amis-btn-ajouter", { pseudo: suggestion.pseudo }));
      carte.appendChild(creerBoutonMenuPersonne(suggestion, "amis-btn-menu-suggestion"));
      conteneur.appendChild(carte);
    });

    conteneur.classList.toggle("cache", suggestions.length === 0);
    $("amis-suggestions-vide").classList.toggle("cache", suggestions.length > 0);
  }

  // --- Mes amis (avec retrait en deux clics : « Retirer » puis « Sûr ? ») ---
  function afficherListeAmis() {
    annulerConfirmationRetrait();
    const ul = $("amis-liste");
    const liste = (amis && amis.amis) || [];
    ul.replaceChildren();

    liste.forEach((ami) => {
      const depuis = formatDateFr(ami.depuis);
      const bouton = creerBoutonAmis("Retirer", "retirer", "amis-btn-retirer", { pseudo: ami.pseudo });
      bouton.setAttribute("aria-label", "Retirer @" + ami.pseudo + " de mes amis");
      ul.appendChild(creerLigneAmi(ami, {
        sous: depuis ? "Ami depuis le " + depuis : "",
        actions: [bouton]
      }));
    });

    $("amis-nb-amis").textContent = String(liste.length);
    ul.classList.toggle("cache", liste.length === 0);
    $("amis-liste-vide").classList.toggle("cache", liste.length > 0);
  }

  function afficherAmis() {
    $("amis-chargement").classList.toggle("cache", amisCharges);
    afficherDemandesAmis();
    afficherSuggestionsAmis();
    afficherListeAmis();
  }

  // Charge (ou recharge) tout l'onglet Amis depuis le serveur.
  async function chargerAmis(silencieux) {
    if (!utilisateurCourant) {
      return;
    }
    const uid = utilisateurCourant.id;
    try {
      const data = await appelAmis("mes_amis");
      if (!utilisateurCourant || utilisateurCourant.id !== uid) {
        return;
      }
      amis = data || donneesAmisVides();
      amisCharges = true;
      afficherAmis();
    } catch (erreur) {
      if (!utilisateurCourant || utilisateurCourant.id !== uid) {
        return;
      }
      if (!amis) {
        amis = donneesAmisVides();
      }
      amisCharges = true;
      afficherAmis();
      toastAmis(messageErreurAmis(erreur), "erreur", 4500);
    }
  }

  // --- Recherche par pseudo (pseudo + avatar seulement) ---
  function masquerResultatsAmis() {
    jetonRechercheAmis += 1;
    derniersResultatsAmis = [];
    $("bloc-resultats-recherche").classList.add("cache");
    $("amis-resultats").replaceChildren();
    $("amis-recherche-vide").classList.add("cache");
  }

  function afficherResultatsAmis() {
    const ul = $("amis-resultats");
    const vide = $("amis-recherche-vide");
    ul.replaceChildren();
    $("bloc-resultats-recherche").classList.remove("cache");

    if (derniersResultatsAmis.length === 0) {
      vide.textContent = "Aucun compte trouvé pour ce pseudo.";
      vide.classList.remove("cache");
      return;
    }
    vide.classList.add("cache");

    derniersResultatsAmis.forEach((resultat) => {
      const options = { actions: [] };
      if (resultat.relation === "amis") {
        options.etat = "Ami ✓";
      } else if (resultat.relation === "demande_envoyee") {
        options.etat = "Demande envoyée";
      } else if (resultat.relation === "demande_recue") {
        options.sous = "Te demande en ami";
        if (resultat.demande_id) {
          options.actions.push(
            creerBoutonAmis("Accepter", "repondre", "amis-btn-accepter", { demandeId: resultat.demande_id, accepter: "true" }),
            creerBoutonAmis("Refuser", "repondre", "amis-btn-refuser", { demandeId: resultat.demande_id, accepter: "false" })
          );
        }
      } else {
        options.actions.push(creerBoutonAmis("Ajouter", "envoyer", "amis-btn-ajouter", { pseudo: resultat.pseudo }));
      }
      ul.appendChild(creerLigneAmi(resultat, options));
    });
  }

  async function rechercherAmis(texte) {
    if (!utilisateurCourant) {
      return;
    }
    const uid = utilisateurCourant.id;
    const texteCherche = (texte !== undefined ? texte : $("amis-recherche").value).trim();
    if (texteCherche.length < 2) {
      masquerResultatsAmis();
      return;
    }
    const jeton = ++jetonRechercheAmis;
    try {
      const data = await appelAmis("rechercher_personnes", { p_recherche: texteCherche });
      if (!utilisateurCourant || utilisateurCourant.id !== uid || jeton !== jetonRechercheAmis) {
        return;
      }
      derniersResultatsAmis = Array.isArray(data) ? data : [];
      afficherResultatsAmis();
    } catch (erreur) {
      if (!utilisateurCourant || utilisateurCourant.id !== uid || jeton !== jetonRechercheAmis) {
        return;
      }
      derniersResultatsAmis = [];
      $("amis-resultats").replaceChildren();
      $("bloc-resultats-recherche").classList.remove("cache");
      const vide = $("amis-recherche-vide");
      vide.textContent = "Recherche impossible pour le moment. Vérifie ta connexion et réessaie.";
      vide.classList.remove("cache");
    }
  }

  function planifierRechercheAmis() {
    clearTimeout(minuteurRechercheAmis);
    const valeur = $("amis-recherche").value;
    $("btn-effacer-recherche").classList.toggle("cache", valeur.length === 0);
    const texte = valeur.trim();
    if (texte.length < 2) {
      masquerResultatsAmis();
      return;
    }
    minuteurRechercheAmis = setTimeout(() => {
      rechercherAmis(texte);
    }, 300);
  }

  // --- Confirmation du retrait d'un ami (deux clics sur le même bouton) ---
  function annulerConfirmationRetrait() {
    clearTimeout(minuteurRetrait);
    minuteurRetrait = null;
    if (boutonRetraitArme) {
      boutonRetraitArme.classList.remove("confirmer");
      boutonRetraitArme.textContent = "Retirer";
      boutonRetraitArme.setAttribute("aria-label", "Retirer @" + (boutonRetraitArme.dataset.pseudo || "") + " de mes amis");
      boutonRetraitArme = null;
    }
  }

  function armerConfirmationRetrait(bouton) {
    annulerConfirmationRetrait();
    boutonRetraitArme = bouton;
    bouton.classList.add("confirmer");
    bouton.textContent = "Sûr ?";
    bouton.setAttribute("aria-label", "Confirmer le retrait de @" + (bouton.dataset.pseudo || "") + " de mes amis");
    minuteurRetrait = setTimeout(() => {
      annulerConfirmationRetrait();
    }, 3500);
  }

  // Recharge l'onglet Amis, la recherche en cours et le profil (nombre d'amis).
  async function rafraichirAmisSilencieusement() {
    if (!utilisateurCourant) {
      return;
    }
    if (amisCharges) {
      await chargerAmis(true);
      if (!utilisateurCourant) {
        return;
      }
      const texte = $("amis-recherche").value.trim();
      if (texte.length >= 2) {
        await rechercherAmis(texte);
      }
    }
    if (profil) {
      chargerProfil(false);
    }
  }

  // Après une action de ma part : même remise à jour complète.
  async function rafraichirApresActionAmis() {
    await rafraichirAmisSilencieusement();
  }

  // --- Temps réel : les demandes et amitiés des autres arrivent sans recharger la page ---
  function abonnerAmis() {
    desabonnerAmis();
    if (!utilisateurCourant) {
      return;
    }
    canalAmis = supabase
      .channel("amis-" + utilisateurCourant.id)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "friendships" },
        () => {
          planifierRafraichissementAmis();
        }
      )
      .subscribe();
  }

  function desabonnerAmis() {
    clearTimeout(minuteurAmisTempsReel);
    minuteurAmisTempsReel = null;
    if (canalAmis) {
      supabase.removeChannel(canalAmis);
      canalAmis = null;
    }
  }

  // Plusieurs changements d'un coup = un seul rechargement (250 ms après le dernier).
  function planifierRafraichissementAmis() {
    if (!utilisateurCourant) {
      return;
    }
    clearTimeout(minuteurAmisTempsReel);
    minuteurAmisTempsReel = setTimeout(() => {
      minuteurAmisTempsReel = null;
      rafraichirAmisSilencieusement();
    }, DELAI_RAFRAICHISSEMENT_AMIS);
  }

  function reinitialiserAmis() {
    desabonnerAmis();
    fermerDialogueAmis(true, true);
    clearTimeout(minuteurRechercheAmis);
    annulerConfirmationRetrait();
    jetonRechercheAmis += 1;
    amis = null;
    amisCharges = false;
    amisEnCours = false;
    demandesOuvertes = null;
    derniersResultatsAmis = [];

    viderMessage($("msg-amis"));
    $("amis-recherche").value = "";
    $("btn-effacer-recherche").classList.add("cache");
    $("bloc-resultats-recherche").classList.add("cache");
    $("amis-resultats").replaceChildren();
    $("amis-recherche-vide").classList.add("cache");
    $("amis-chargement").classList.remove("cache");

    $("amis-demandes-compteur").textContent = "Aucune demande en attente";
    $("btn-voir-demandes").classList.add("cache");
    $("btn-voir-demandes").setAttribute("aria-expanded", "false");
    $("amis-demandes-liste").classList.add("cache");
    $("amis-demandes-recues").replaceChildren();
    $("amis-demandes-envoyees").replaceChildren();

    $("amis-suggestions").replaceChildren();
    $("amis-suggestions").classList.remove("cache");
    $("amis-suggestions-vide").classList.add("cache");
    $("amis-liste").replaceChildren();
    $("amis-liste").classList.remove("cache");
    $("amis-liste-vide").classList.add("cache");
    $("amis-nb-amis").textContent = "0";
  }

  // =====================================================================
  // BLOQUER / SIGNALER (bêta, étape 4)
  // =====================================================================

  // --- Comptes bloqués (carte dans l'onglet Profil) ---
  function reinitialiserBloques() {
    bloques = null;
    bloquesCharges = false;
    bloquesErreur = false;
    deblocageEnCours = false;
    afficherBloques();
  }

  function afficherBloques() {
    const ul = $("profil-bloques-liste");
    const vide = $("profil-bloques-vide");
    ul.replaceChildren();

    if (!bloquesCharges) {
      vide.textContent = "Chargement des comptes bloqués…";
      vide.classList.remove("cache");
      ul.classList.add("cache");
      return;
    }
    if (bloquesErreur) {
      vide.textContent = "Impossible de charger les comptes bloqués. Rouvre l'onglet Profil pour réessayer.";
      vide.classList.remove("cache");
      ul.classList.add("cache");
      return;
    }

    const liste = bloques || [];
    if (liste.length === 0) {
      vide.textContent = "Aucun compte bloqué.";
      vide.classList.remove("cache");
      ul.classList.add("cache");
      return;
    }

    vide.classList.add("cache");
    ul.classList.remove("cache");

    liste.forEach((compte) => {
      const ligne = document.createElement("li");
      ligne.className = "profil-bloque";
      ligne.appendChild(creerAvatarAmis(compte.pseudo, compte.avatar_url));

      const infos = document.createElement("div");
      infos.className = "profil-bloque-infos";
      const pseudo = document.createElement("span");
      pseudo.className = "profil-bloque-pseudo";
      pseudo.textContent = "@" + compte.pseudo;
      infos.appendChild(pseudo);

      const date = formatDateFr(compte.depuis);
      const quand = document.createElement("span");
      quand.className = "profil-bloque-date";
      quand.textContent = date ? "Bloqué le " + date : "Bloqué";
      infos.appendChild(quand);
      ligne.appendChild(infos);

      const bouton = document.createElement("button");
      bouton.type = "button";
      bouton.className = "profil-btn-debloquer";
      bouton.textContent = "Débloquer";
      bouton.setAttribute("data-debloquer-pseudo", compte.pseudo);
      bouton.setAttribute("aria-label", "Débloquer @" + compte.pseudo);
      ligne.appendChild(bouton);
      ul.appendChild(ligne);
    });
  }

  async function chargerBloques() {
    if (!utilisateurCourant) {
      return;
    }
    const uid = utilisateurCourant.id;
    try {
      const data = await appelAmis("mes_bloques");
      if (!utilisateurCourant || utilisateurCourant.id !== uid) {
        return;
      }
      bloques = Array.isArray(data) ? data : [];
      bloquesCharges = true;
      bloquesErreur = false;
      afficherBloques();
    } catch (erreur) {
      if (!utilisateurCourant || utilisateurCourant.id !== uid) {
        return;
      }
      bloquesCharges = true;
      bloquesErreur = true;
      if (!bloques) {
        bloques = [];
      }
      afficherBloques();
    }
  }

  $("profil-bloques-liste").addEventListener("click", async (evenement) => {
    const bouton = evenement.target.closest("[data-debloquer-pseudo]");
    if (!bouton || !utilisateurCourant || deblocageEnCours) {
      return;
    }
    const uid = utilisateurCourant.id;
    const pseudo = bouton.getAttribute("data-debloquer-pseudo") || "";
    deblocageEnCours = true;
    $("profil-bloques-liste").querySelectorAll("button").forEach((b) => {
      b.disabled = true;
    });
    bouton.textContent = "Déblocage...";
    try {
      await appelAmis("debloquer_personne", { p_pseudo: pseudo });
      if (!utilisateurCourant || utilisateurCourant.id !== uid) {
        return;
      }
      afficherToast($("msg-profil"), "@" + pseudo + " est débloqué.", "succes", 3000);
      await chargerBloques();
      // Si l'onglet Amis a déjà été chargé, on le remet à jour en arrière-plan
      // (la recherche en cours peut maintenant retrouver cette personne).
      if (amisCharges) {
        await rafraichirAmisSilencieusement();
      }
    } catch (erreur) {
      if (!utilisateurCourant || utilisateurCourant.id !== uid) {
        return;
      }
      afficherToast($("msg-profil"), messageErreurAmis(erreur), "erreur", 4500);
      await chargerBloques();
    } finally {
      deblocageEnCours = false;
    }
  });

  // --- Dialogue d'actions (menu Signaler / Bloquer, confirmation, motifs) ---
  function creerTitreDialogue(texte) {
    const titre = document.createElement("h3");
    titre.id = "amis-dialogue-titre";
    titre.className = "amis-dialogue-titre";
    titre.textContent = texte;
    return titre;
  }

  function creerPersonneDialogue(personne) {
    const bloc = document.createElement("div");
    bloc.className = "amis-dialogue-personne";
    bloc.appendChild(creerAvatarAmis(personne.pseudo, personne.avatarUrl));
    const pseudo = document.createElement("span");
    pseudo.className = "amis-dialogue-pseudo";
    pseudo.textContent = "@" + personne.pseudo;
    bloc.appendChild(pseudo);
    return bloc;
  }

  function creerBoutonDialogue(texte, action, classes) {
    const bouton = document.createElement("button");
    bouton.type = "button";
    bouton.className = "amis-dialogue-btn" + (classes ? " " + classes : "");
    bouton.textContent = texte;
    bouton.setAttribute("data-dialogue-action", action);
    return bouton;
  }

  function creerZoneErreurDialogue() {
    const message = document.createElement("p");
    message.id = "amis-dialogue-message";
    message.className = "message";
    message.setAttribute("role", "alert");
    message.setAttribute("aria-live", "assertive");
    return message;
  }

  function afficherDialogueAmis() {
    if (!dialogueAmis) {
      return;
    }
    const cadre = $("amis-dialogue-cadre");
    const { mode, personne } = dialogueAmis;
    cadre.replaceChildren();
    let focusInitial = null;

    if (mode === "menu") {
      cadre.appendChild(creerTitreDialogue("Actions"));
      cadre.appendChild(creerPersonneDialogue(personne));

      const actions = document.createElement("div");
      actions.className = "amis-dialogue-actions";
      const signaler = creerBoutonDialogue("🚩 Signaler", "ouvrir-signalement", "amis-dialogue-btn-signaler");
      const bloquer = creerBoutonDialogue("🚫 Bloquer", "ouvrir-blocage", "amis-dialogue-btn-danger");
      const annuler = creerBoutonDialogue("Annuler", "fermer", "amis-dialogue-btn-annuler");
      actions.append(signaler, bloquer, annuler);
      cadre.appendChild(actions);
      focusInitial = signaler;
    } else if (mode === "bloquer") {
      cadre.appendChild(creerTitreDialogue("Bloquer @" + personne.pseudo + " ?"));
      cadre.appendChild(creerPersonneDialogue(personne));

      const texte = document.createElement("p");
      texte.className = "amis-dialogue-texte";
      texte.textContent = "Vous ne pourrez plus vous chercher, vous ajouter ni vous écrire. Votre amitié et vos demandes en attente seront supprimées. Tu pourras débloquer ce compte depuis ton Profil.";
      cadre.appendChild(texte);
      cadre.appendChild(creerZoneErreurDialogue());

      const actions = document.createElement("div");
      actions.className = "amis-dialogue-actions";
      const annuler = creerBoutonDialogue("Annuler", "fermer", "amis-dialogue-btn-annuler");
      const confirmer = creerBoutonDialogue("Bloquer", "confirmer-blocage", "amis-dialogue-btn-danger");
      actions.append(annuler, confirmer);
      cadre.appendChild(actions);
      focusInitial = annuler;
    } else if (mode === "signaler") {
      cadre.appendChild(creerTitreDialogue("Signaler @" + personne.pseudo));
      cadre.appendChild(creerPersonneDialogue(personne));

      const intro = document.createElement("p");
      intro.className = "amis-dialogue-texte";
      intro.textContent = "Choisis le motif du signalement :";
      cadre.appendChild(intro);

      const formulaire = document.createElement("form");
      formulaire.id = "form-signalement-amis";
      formulaire.className = "amis-signalement-form";
      formulaire.noValidate = true;

      const liste = document.createElement("fieldset");
      liste.className = "amis-signalement-liste";
      const legende = document.createElement("legend");
      legende.className = "amis-sr-only";
      legende.textContent = "Motif du signalement";
      liste.appendChild(legende);

      MOTIFS_SIGNALEMENT.forEach((motif, index) => {
        const choix = document.createElement("label");
        choix.className = "amis-signalement-choix";
        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = "motif-signalement";
        radio.value = motif;
        const texte = document.createElement("span");
        texte.textContent = motif;
        choix.append(radio, texte);
        liste.appendChild(choix);
        if (index === 0) {
          focusInitial = radio;
        }
      });
      formulaire.appendChild(liste);
      formulaire.appendChild(creerZoneErreurDialogue());

      const actions = document.createElement("div");
      actions.className = "amis-dialogue-actions";
      const envoyer = document.createElement("button");
      envoyer.type = "submit";
      envoyer.id = "btn-envoyer-signalement";
      envoyer.className = "amis-dialogue-btn amis-dialogue-btn-principal";
      envoyer.textContent = "Envoyer le signalement";
      envoyer.disabled = true;
      const annuler = creerBoutonDialogue("Annuler", "fermer", "amis-dialogue-btn-annuler");
      actions.append(envoyer, annuler);
      formulaire.appendChild(actions);
      cadre.appendChild(formulaire);
    }

    if (focusInitial) {
      focusInitial.focus({ preventScroll: true });
    }
  }

  function ouvrirDialogueAmis(mode, personne) {
    if (!utilisateurCourant || !personne || !personne.pseudo) {
      return;
    }
    if (dialogueAmis) {
      dialogueAmis.mode = mode;
      dialogueAmis.personne = personne;
      dialogueAmis.enCours = false;
    } else {
      const actif = document.activeElement;
      dialogueAmis = {
        mode,
        personne,
        precedent: actif && actif !== document.body ? actif : null,
        enCours: false
      };
    }
    $("amis-dialogue").classList.remove("cache");
    afficherDialogueAmis();
  }

  function fermerDialogueAmis(force, sansFocus) {
    if (!dialogueAmis) {
      return;
    }
    if (dialogueAmis.enCours && force !== true) {
      return;
    }
    const precedent = dialogueAmis.precedent;
    dialogueAmis = null;
    $("amis-dialogue").classList.add("cache");
    $("amis-dialogue-cadre").replaceChildren();
    if (!sansFocus && precedent && typeof precedent.focus === "function" && document.contains(precedent)) {
      precedent.focus({ preventScroll: true });
    }
  }

  function ouvrirMenuPersonne(bouton) {
    const pseudo = bouton.dataset.pseudo || "";
    if (!pseudo) {
      return;
    }
    ouvrirDialogueAmis("menu", { pseudo, avatarUrl: bouton.dataset.avatarUrl || "" });
  }

  async function executerBlocageAmis() {
    if (!dialogueAmis || dialogueAmis.enCours || !utilisateurCourant) {
      return;
    }
    const uid = utilisateurCourant.id;
    const personne = dialogueAmis.personne;
    dialogueAmis.enCours = true;

    const cadre = $("amis-dialogue-cadre");
    const boutons = cadre.querySelectorAll("button");
    boutons.forEach((bouton) => {
      bouton.disabled = true;
    });
    const confirmer = cadre.querySelector('[data-dialogue-action="confirmer-blocage"]');
    if (confirmer) {
      confirmer.textContent = "Blocage...";
    }

    try {
      await appelAmis("bloquer_personne", { p_pseudo: personne.pseudo });
      if (!utilisateurCourant || utilisateurCourant.id !== uid) {
        return;
      }
      fermerDialogueAmis(true);
      toastAmis("@" + personne.pseudo + " est bloqué. Vous ne pouvez plus vous voir ni vous contacter.", "", 3500);
      await rafraichirApresActionAmis();
      await chargerBloques();
    } catch (erreur) {
      if (!utilisateurCourant || utilisateurCourant.id !== uid) {
        return;
      }
      const code = erreur && erreur.message ? erreur.message : "";
      if (code.indexOf("PSEUDO_INTROUVABLE") !== -1 || code.indexOf("SOI_MEME") !== -1) {
        fermerDialogueAmis(true);
        toastAmis(messageErreurAmis(erreur), "erreur", 4500);
        await rafraichirApresActionAmis();
        await chargerBloques();
        return;
      }
      if (dialogueAmis) {
        dialogueAmis.enCours = false;
        boutons.forEach((bouton) => {
          bouton.disabled = false;
        });
        if (confirmer) {
          confirmer.textContent = "Bloquer";
        }
        const message = $("amis-dialogue-message");
        if (message) {
          afficherMessage(message, messageErreurAmis(erreur), "erreur");
        }
      }
    }
  }

  async function executerSignalementAmis(motif) {
    if (!dialogueAmis || dialogueAmis.enCours || !utilisateurCourant) {
      return;
    }
    const zone = $("amis-dialogue-message");
    if (!motif) {
      if (zone) {
        afficherMessage(zone, "Choisis un motif pour ton signalement.", "erreur");
      }
      return;
    }
    const uid = utilisateurCourant.id;
    const personne = dialogueAmis.personne;
    dialogueAmis.enCours = true;

    const cadre = $("amis-dialogue-cadre");
    const champs = cadre.querySelectorAll("button, input");
    champs.forEach((champ) => {
      champ.disabled = true;
    });
    const envoyer = $("btn-envoyer-signalement");
    if (envoyer) {
      envoyer.textContent = "Envoi...";
    }

    try {
      await appelAmis("signaler_personne", { p_pseudo: personne.pseudo, p_motif: motif });
      if (!utilisateurCourant || utilisateurCourant.id !== uid) {
        return;
      }
      fermerDialogueAmis(true);
      toastAmis("Merci, ton signalement a été enregistré. ✅", "succes", 3500);
    } catch (erreur) {
      if (!utilisateurCourant || utilisateurCourant.id !== uid) {
        return;
      }
      const code = erreur && erreur.message ? erreur.message : "";
      if (code.indexOf("DEJA_SIGNALE") !== -1 || code.indexOf("PSEUDO_INTROUVABLE") !== -1 || code.indexOf("SOI_MEME") !== -1) {
        fermerDialogueAmis(true);
        toastAmis(messageErreurAmis(erreur), "erreur", 4500);
        return;
      }
      if (dialogueAmis) {
        dialogueAmis.enCours = false;
        champs.forEach((champ) => {
          champ.disabled = false;
        });
        const choisi = cadre.querySelector('input[name="motif-signalement"]:checked');
        if (envoyer) {
          envoyer.textContent = "Envoyer le signalement";
          envoyer.disabled = !choisi;
        }
        if (zone) {
          afficherMessage(zone, messageErreurAmis(erreur), "erreur");
        }
      }
    }
  }

  $("amis-dialogue-cadre").addEventListener("click", (evenement) => {
    const bouton = evenement.target.closest("[data-dialogue-action]");
    if (!bouton || !dialogueAmis || dialogueAmis.enCours) {
      return;
    }
    const action = bouton.getAttribute("data-dialogue-action");
    if (action === "fermer") {
      fermerDialogueAmis();
    } else if (action === "ouvrir-signalement") {
      ouvrirDialogueAmis("signaler", dialogueAmis.personne);
    } else if (action === "ouvrir-blocage") {
      ouvrirDialogueAmis("bloquer", dialogueAmis.personne);
    } else if (action === "confirmer-blocage") {
      executerBlocageAmis();
    }
  });

  $("amis-dialogue-cadre").addEventListener("change", (evenement) => {
    if (evenement.target.name !== "motif-signalement" || !dialogueAmis || dialogueAmis.enCours) {
      return;
    }
    const envoyer = $("btn-envoyer-signalement");
    if (envoyer) {
      envoyer.disabled = false;
    }
    const message = $("amis-dialogue-message");
    if (message) {
      viderMessage(message);
    }
  });

  $("amis-dialogue-cadre").addEventListener("submit", (evenement) => {
    if (evenement.target.id !== "form-signalement-amis") {
      return;
    }
    evenement.preventDefault();
    if (!dialogueAmis || dialogueAmis.enCours) {
      return;
    }
    const choisi = evenement.target.querySelector('input[name="motif-signalement"]:checked');
    executerSignalementAmis(choisi ? choisi.value : "");
  });

  $("amis-dialogue").addEventListener("click", (evenement) => {
    if (evenement.target === $("amis-dialogue")) {
      fermerDialogueAmis();
    }
  });

  document.addEventListener("keydown", (evenement) => {
    if (!dialogueAmis) {
      return;
    }
    if (evenement.key === "Escape") {
      evenement.preventDefault();
      fermerDialogueAmis();
      return;
    }
    if (evenement.key !== "Tab") {
      return;
    }
    const cadre = $("amis-dialogue-cadre");
    const focusables = [...cadre.querySelectorAll('button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex="-1"])')]
      .filter((element) => element.offsetParent !== null);
    if (focusables.length === 0) {
      return;
    }
    const premier = focusables[0];
    const dernier = focusables[focusables.length - 1];
    if (!cadre.contains(document.activeElement)) {
      evenement.preventDefault();
      premier.focus({ preventScroll: true });
    } else if (evenement.shiftKey && document.activeElement === premier) {
      evenement.preventDefault();
      dernier.focus({ preventScroll: true });
    } else if (!evenement.shiftKey && document.activeElement === dernier) {
      evenement.preventDefault();
      premier.focus({ preventScroll: true });
    }
  });

  // --- Événements de l'onglet Amis ---
  $("amis-recherche").addEventListener("input", planifierRechercheAmis);

  $("amis-recherche").addEventListener("keydown", (evenement) => {
    if (evenement.key !== "Enter") {
      return;
    }
    evenement.preventDefault();
    clearTimeout(minuteurRechercheAmis);
    const texte = $("amis-recherche").value.trim();
    if (texte.length >= 2) {
      rechercherAmis(texte);
    }
    $("amis-recherche").blur();
  });

  $("btn-effacer-recherche").addEventListener("click", () => {
    clearTimeout(minuteurRechercheAmis);
    $("amis-recherche").value = "";
    $("btn-effacer-recherche").classList.add("cache");
    masquerResultatsAmis();
    $("amis-recherche").focus();
  });

  $("btn-voir-demandes").addEventListener("click", () => {
    const ouverte = !$("amis-demandes-liste").classList.contains("cache");
    demandesOuvertes = !ouverte;
    afficherDemandesAmis();
  });

  // Tous les boutons d'action (Ajouter, Accepter, Refuser, Annuler, Retirer)
  // passent par un seul écouteur, grâce à data-action-amis.
  $("onglet-amis").addEventListener("click", async (evenement) => {
    const bouton = evenement.target.closest("[data-action-amis]");
    const action = bouton ? bouton.getAttribute("data-action-amis") : null;

    // Un clic ailleurs annule une confirmation de retrait en attente.
    if (action !== "retirer") {
      annulerConfirmationRetrait();
    }
    if (!bouton || !utilisateurCourant) {
      return;
    }
    if (action === "menu") {
      ouvrirMenuPersonne(bouton);
      return;
    }
    if (amisEnCours) {
      return;
    }
    // Premier clic sur « Retirer » : on demande confirmation, sans appeler le serveur.
    if (action === "retirer" && !bouton.classList.contains("confirmer")) {
      armerConfirmationRetrait(bouton);
      return;
    }

    const uid = utilisateurCourant.id;
    const ligne = bouton.closest(".amis-ligne, .amis-suggestion");
    const boutonsLigne = ligne ? ligne.querySelectorAll("button") : [bouton];
    boutonsLigne.forEach((b) => {
      b.disabled = true;
    });

    amisEnCours = true;
    try {
      if (action === "envoyer") {
        const pseudo = bouton.dataset.pseudo || "";
        await appelAmis("envoyer_demande_ami", { p_pseudo: pseudo });
        if (!utilisateurCourant || utilisateurCourant.id !== uid) return;
        toastAmis("Demande envoyée à @" + pseudo + " ✅", "succes", 3000);
        await rafraichirApresActionAmis();
      } else if (action === "repondre") {
        const accepter = bouton.dataset.accepter === "true";
        await appelAmis("repondre_demande_ami", { p_demande_id: bouton.dataset.demandeId, p_accepter: accepter });
        if (!utilisateurCourant || utilisateurCourant.id !== uid) return;
        toastAmis(accepter ? "Vous êtes maintenant amis ✅" : "Demande refusée.", accepter ? "succes" : "", 3000);
        await rafraichirApresActionAmis();
      } else if (action === "annuler") {
        await appelAmis("annuler_demande_ami", { p_demande_id: bouton.dataset.demandeId });
        if (!utilisateurCourant || utilisateurCourant.id !== uid) return;
        toastAmis("Demande annulée.", "", 2500);
        await rafraichirApresActionAmis();
      } else if (action === "retirer") {
        const pseudo = bouton.dataset.pseudo || "";
        annulerConfirmationRetrait();
        await appelAmis("retirer_ami", { p_pseudo: pseudo });
        if (!utilisateurCourant || utilisateurCourant.id !== uid) return;
        toastAmis("@" + pseudo + " a été retiré de tes amis.", "", 3000);
        await rafraichirApresActionAmis();
      }
    } catch (erreur) {
      if (!utilisateurCourant || utilisateurCourant.id !== uid) return;
      toastAmis(messageErreurAmis(erreur), "erreur", 4500);
      if (action === "retirer") {
        annulerConfirmationRetrait();
      }
      // Le serveur a peut-être refusé parce que la situation avait déjà changé :
      // on recharge pour afficher l'état réel.
      await rafraichirApresActionAmis();
    } finally {
      amisEnCours = false;
      boutonsLigne.forEach((b) => {
        b.disabled = false;
      });
    }
  });

  // Au retour dans l'app (onglet réaffiché, réseau revenu), on se remet à jour :
  // le temps réel a pu manquer un changement pendant que l'app était en veille.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && utilisateurCourant && amisCharges) {
      rafraichirAmisSilencieusement();
    }
  });

  window.addEventListener("online", () => {
    if (utilisateurCourant && amisCharges) {
      rafraichirAmisSilencieusement();
    }
  });

  // Filet de sécurité pendant que l'onglet Amis est ouvert : les suggestions
  // dépendent aussi des amitiés entre d'autres personnes (que le temps réel
  // ne peut pas nous envoyer). On vérifie doucement toutes les 20 secondes.
  setInterval(() => {
    if (
      utilisateurCourant &&
      ongletActif === "amis" &&
      amisCharges &&
      document.visibilityState === "visible" &&
      !amisEnCours &&
      !boutonRetraitArme
    ) {
      rafraichirAmisSilencieusement();
    }
  }, INTERVALLE_VERIF_AMIS);

  // =====================================================================
  // STORIES (bêta, étape 5)
  // =====================================================================

  // --- Réglages et état ---
  const MAX_CONTENU_STORY = 300;                    // caractères max pour le texte
  const TAILLE_MAX_PHOTO_STORY = 3 * 1024 * 1024;   // 3 Mo
  const LARGEUR_MAX_PHOTO_STORY = 1080;             // largeur max de la photo compressée (px)
  const DUREE_STORY = 6000;                         // durée d'affichage d'une story (ms)

  let maStory = null;               // Ma dernière story active (avec le nombre de vues)
  let mesStoriesListe = [];         // Toutes mes stories actives (de la plus ancienne à la plus récente)
  let storiesAmis = [];             // Stories actives de mes amis (de la plus ancienne à la plus récente)
  let storiesChargees = false;      // Les stories ont déjà été chargées au moins une fois
  let jetonStories = 0;             // Numéro de chargement : ignore les réponses d'un ancien compte
  let creationStoryEnCours = false;
  let dialogueCreationStory = null; // Fond du dialogue de création ouvert (ou null)
  let suppressionStoryEnCours = null;
  let suppressionCarteArmee = null; // { id, minuteur } : 1er clic sur « Supprimer », en attente de confirmation

  // Visionneuse plein écran
  let storyOuverte = false;
  let storyListe = [];              // Stories en cours de lecture (celles d'un ami, ou les miennes)
  let storyIndex = 0;
  let menuStoryOuvert = false;
  let animationProgression = null;  // Animation de la barre de progression (requestAnimationFrame)
  let progressionDebut = 0;         // Heure de départ du segment en cours
  let progressionDeja = 0;          // Millisecondes déjà écoulées avant une pause
  let storyEnPause = false;
  let appuiDebut = 0;               // Pour distinguer un appui long (pause) d'un simple clic
  let appuiAnnuleClic = false;
  let focusAvantStory = null;
  let reponseStory = null;          // Réponse à une story en cours { storyId, auteurId, pseudo, enCours }
  let focusAvantReponseStory = null;
  const marquagesStoriesEnCours = new Set();

  // Liste des personnes qui ont vu une de mes stories
  let storyVuesOuverte = false;
  let storyVuesStoryId = null;
  let focusAvantVues = null;
  let jetonVuesStory = 0;

  // --- Petits utilitaires ---
  function monPseudo() {
    if (!utilisateurCourant) return "";
    const meta = utilisateurCourant.user_metadata || {};
    return meta.pseudo || (utilisateurCourant.email || "").split("@")[0] || "";
  }

  function monAvatarUrl() {
    return profil && profil.avatar_url ? profil.avatar_url : "";
  }

  function dateStory(story) {
    const temps = new Date(story && story.created_at).getTime();
    return isNaN(temps) ? 0 : temps;
  }

  function parDateStoryCroissante(a, b) {
    return dateStory(a) - dateStory(b);
  }

  // Regroupe des stories par auteur (du plus ancien au plus récent pour chacun).
  // Le groupe dont la dernière story est la plus récente arrive en premier.
  function grouperStoriesParAuteur(stories) {
    const groupes = new Map();
    stories.forEach((story) => {
      const cle = String(story.auteur_id || story.auteur_pseudo || "");
      if (!groupes.has(cle)) groupes.set(cle, []);
      groupes.get(cle).push(story);
    });
    const liste = [...groupes.values()];
    liste.forEach((groupe) => groupe.sort(parDateStoryCroissante));
    liste.sort((a, b) => dateStory(b[b.length - 1]) - dateStory(a[a.length - 1]));
    return liste;
  }

  // Extrait le chemin du fichier photo d'une story à partir de son URL publique.
  // Refuse tout ce qui n'est pas rangé dans un dossier « stories » (sécurité).
  function cheminFichierStory(mediaUrl) {
    if (!mediaUrl) return null;
    const sansParametres = String(mediaUrl).split("?")[0].split("#")[0];
    const marqueur = "/avatars/";
    const position = sansParametres.indexOf(marqueur);
    if (position === -1) return null;
    let chemin = sansParametres.slice(position + marqueur.length);
    try {
      chemin = decodeURIComponent(chemin);
    } catch (erreur) {
      return null;
    }
    return chemin.indexOf("/stories/") !== -1 && chemin.charAt(0) !== "/" ? chemin : null;
  }

  async function supprimerFichierStory(mediaUrl) {
    const chemin = cheminFichierStory(mediaUrl);
    if (!chemin) return;
    try {
      await supabase.storage.from("avatars").remove([chemin]);
    } catch (erreur) {
      // Nettoyage non bloquant : la story est déjà supprimée de la base.
    }
  }

  // --- Réinitialisation (déconnexion / changement de compte) ---
  function desarmerSuppressionCarte() {
    if (suppressionCarteArmee) {
      clearTimeout(suppressionCarteArmee.minuteur);
      suppressionCarteArmee = null;
    }
  }

  function reinitialiserStories() {
    jetonStories += 1;
    desarmerSuppressionCarte();
    fermerDialogueCreationStory(true);
    fermerStoryPleinEcran(false);
    fermerVuesStory(false);
    fermerDialogueReponseStory(false);
    reinitialiserReponseStory();
    maStory = null;
    mesStoriesListe = [];
    storiesAmis = [];
    storiesChargees = false;
    creationStoryEnCours = false;
    suppressionStoryEnCours = null;
    marquagesStoriesEnCours.clear();
    afficherStories();
  }

  // --- Chargement des stories (les miennes + celles de mes amis) ---
  async function chargerStories(silencieux) {
    if (!utilisateurCourant) return;
    const uid = utilisateurCourant.id;
    const jeton = ++jetonStories;
    try {
      const [dataMa, dataToutes] = await Promise.all([
        appelAmis("ma_story"),
        appelAmis("mes_stories")
      ]);
      if (jeton !== jetonStories || !utilisateurCourant || utilisateurCourant.id !== uid) return;
      maStory = dataMa || null;
      const toutes = Array.isArray(dataToutes) ? dataToutes : [];
      mesStoriesListe = toutes.filter((s) => s && s.est_mienne).sort(parDateStoryCroissante);
      storiesAmis = toutes.filter((s) => s && !s.est_mienne).sort(parDateStoryCroissante);
      storiesChargees = true;
      afficherStories();
    } catch (erreur) {
      if (jeton !== jetonStories || !utilisateurCourant || utilisateurCourant.id !== uid) return;
      afficherStories();
      if (!silencieux) {
        toastAmis(messageErreurAmis(erreur), "erreur", 4500);
      }
    }
  }

  // --- Anneau de story autour de l'avatar : un segment par story ---
  const COULEURS_ANNEAU_STORY = ["#ff7a1a", "#ffc53d", "#ff5ea8", "#8b5cff"];
  const COULEUR_ANNEAU_STORY_VUE = "#5a4a8c";

  // segments : nombre de stories (toutes non vues) ou tableau de booléens (true = déjà vue).
  function appliquerAnneauStories(avatar, segments) {
    if (!avatar) return;
    const liste = Array.isArray(segments) ? segments : null;
    const nombre = liste ? liste.length : Math.max(0, Number(segments) || 0);
    if (nombre <= 0) {
      avatar.style.background = "";
      return;
    }
    if (nombre === 1) {
      const vue = liste ? !!liste[0] : false;
      avatar.style.background = vue
        ? COULEUR_ANNEAU_STORY_VUE
        : "conic-gradient(from 200deg, #ff7a1a, #ffc53d, #ff5ea8, #8b5cff, #ff7a1a)";
      return;
    }
    const trou = Math.min(8, 200 / nombre); // écart entre deux segments (en degrés)
    const angle = (360 - trou * nombre) / nombre;
    const arrets = [];
    let curseur = 0;
    for (let i = 0; i < nombre; i++) {
      const vue = liste ? !!liste[i] : false;
      const couleur = vue ? COULEUR_ANNEAU_STORY_VUE : COULEURS_ANNEAU_STORY[i % COULEURS_ANNEAU_STORY.length];
      arrets.push(couleur + " " + curseur.toFixed(2) + "deg " + (curseur + angle).toFixed(2) + "deg");
      curseur += angle;
      arrets.push("transparent " + curseur.toFixed(2) + "deg " + (curseur + trou).toFixed(2) + "deg");
      curseur += trou;
    }
    avatar.style.background = "conic-gradient(from 0deg, " + arrets.join(", ") + ")";
  }

  // --- Affichage : Mon statut ---
  function afficherMonStatutStory() {
    const conteneur = $("stories-mon-statut");
    if (!conteneur) return;
    conteneur.replaceChildren();

    const carte = document.createElement("div");
    carte.className = "stories-ligne stories-ligne-mien";

    const avatar = document.createElement("span");
    avatar.className = "stories-avatar stories-avatar-mien";
    avatar.appendChild(creerAvatarAmis(monPseudo(), monAvatarUrl()));

    const infos = document.createElement("div");
    infos.className = "stories-ligne-infos";

    const titre = document.createElement("div");
    titre.className = "stories-ligne-titre";
    titre.textContent = "Mon statut";
    infos.appendChild(titre);

    let actionsCarte = null;
    if (!maStory) {
      // Aucune story en cours : la carte invite à en créer une.
      carte.classList.add("stories-ligne-ajouter");
      carte.dataset.actionStory = "creer";
      carte.setAttribute("role", "button");
      carte.tabIndex = 0;
      carte.setAttribute("aria-label", "Mon statut : ajouter à mon statut");

      const badge = document.createElement("span");
      badge.className = "stories-badge-plus";
      badge.setAttribute("aria-hidden", "true");
      badge.textContent = "+";
      avatar.appendChild(badge);

      const sous = document.createElement("div");
      sous.className = "stories-ligne-sous";
      sous.textContent = "Ajouter à mon statut";
      infos.appendChild(sous);
    } else {
      // Story publiée : anneau divisé par le nombre de stories, vues et bouton Supprimer.
      const nbStories = Math.max(mesStoriesListe.length, 1);
      appliquerAnneauStories(avatar, nbStories);
      carte.dataset.actionStory = "ouvrir-mon-statut";
      carte.setAttribute("role", "button");
      carte.tabIndex = 0;
      carte.setAttribute(
        "aria-label",
        "Mon statut : voir " + (nbStories > 1 ? "mes " + nbStories + " stories" : "ma story")
      );

      const sous = document.createElement("div");
      sous.className = "stories-ligne-sous";
      const nbVues = Number(maStory.nb_vues) || 0;
      const vues = document.createElement("span");
      vues.className = "stories-ligne-vues";
      vues.textContent = nbVues + " vue" + (nbVues > 1 ? "s" : "");
      sous.appendChild(vues);
      sous.appendChild(document.createTextNode(" · " + formaterTempsEcouleStory(maStory.created_at)));
      infos.appendChild(sous);

      const actions = document.createElement("div");
      actions.className = "stories-ligne-actions";
      const supprimer = document.createElement("button");
      supprimer.type = "button";
      supprimer.className = "stories-ligne-btn-supprimer";
      supprimer.dataset.actionStory = "supprimer";
      supprimer.dataset.storyId = maStory.id;
      const armee = !!(suppressionCarteArmee && suppressionCarteArmee.id === maStory.id);
      if (armee) {
        supprimer.classList.add("confirmer");
        supprimer.textContent = "Confirmer ?";
        supprimer.setAttribute("aria-label", "Confirmer la suppression de ma story");
      } else {
        supprimer.textContent = "Supprimer";
        supprimer.setAttribute("aria-label", "Supprimer ma story");
      }
      actions.appendChild(supprimer);
      actionsCarte = actions;
    }

    carte.appendChild(avatar);
    carte.appendChild(infos);
    if (actionsCarte) carte.appendChild(actionsCarte);
    conteneur.appendChild(carte);
  }

  // --- Affichage : statuts des amis (récents / consultés) ---
  function afficherStories() {
    afficherMonStatutStory();

    const recents = $("stories-recents");
    const consultes = $("stories-consultes");
    const videRecents = $("stories-recents-vide");
    const videConsultes = $("stories-consultes-vide");
    recents.replaceChildren();
    consultes.replaceChildren();

    if (!storiesChargees) {
      recents.classList.add("cache");
      consultes.classList.add("cache");
      videRecents.classList.add("cache");
      videConsultes.classList.add("cache");
      return;
    }

    const groupes = grouperStoriesParAuteur(storiesAmis);
    // Un ami est « récent » tant qu'au moins une de ses stories n'a pas été vue.
    const groupesRecents = groupes.filter((groupe) => groupe.some((s) => !s.deja_vue_par_moi));
    const groupesConsultes = groupes.filter((groupe) => groupe.every((s) => s.deja_vue_par_moi));

    remplirListeStories(recents, videRecents, groupesRecents, false);
    remplirListeStories(consultes, videConsultes, groupesConsultes, true);
  }

  function remplirListeStories(conteneur, vide, groupes, dejaVue) {
    if (groupes.length === 0) {
      vide.classList.remove("cache");
      conteneur.classList.add("cache");
      return;
    }
    vide.classList.add("cache");
    conteneur.classList.remove("cache");
    groupes.forEach((groupe) => {
      conteneur.appendChild(creerLigneStatut(groupe, dejaVue));
    });
  }

  // Une ligne = un ami (avec toutes ses stories à la suite quand on l'ouvre).
  function creerLigneStatut(groupe, dejaVue) {
    const derniere = groupe[groupe.length - 1];
    const pseudo = derniere.auteur_pseudo || "?";
    const auteurId = String(derniere.auteur_id || pseudo);

    const ligne = document.createElement("div");
    ligne.className = "stories-ligne stories-ligne-ami" + (dejaVue ? " stories-ligne-vue" : "");
    ligne.dataset.actionStory = "ouvrir-ami";
    ligne.dataset.storyAuteurId = auteurId;
    ligne.setAttribute("role", "button");
    ligne.tabIndex = 0;
    ligne.setAttribute(
      "aria-label",
      "Voir " + (groupe.length > 1 ? "les " + groupe.length + " stories" : "la story") + " de @" + pseudo
    );

    const avatarWrap = document.createElement("span");
    avatarWrap.className = "stories-avatar stories-avatar-ami" + (dejaVue ? " stories-avatar-vue" : "");
    appliquerAnneauStories(avatarWrap, groupe.map((story) => !!story.deja_vue_par_moi));
    avatarWrap.appendChild(creerAvatarAmis(pseudo, derniere.auteur_avatar_url));

    const infos = document.createElement("div");
    infos.className = "stories-ligne-infos";

    const titre = document.createElement("div");
    titre.className = "stories-ligne-titre";
    titre.textContent = "@" + pseudo;
    infos.appendChild(titre);

    const sous = document.createElement("div");
    sous.className = "stories-ligne-sous";
    sous.textContent = dejaVue ? "Voir" : formaterTempsEcouleStory(derniere.created_at);
    infos.appendChild(sous);

    const actions = document.createElement("div");
    actions.className = "stories-ligne-actions";

    const repondre = document.createElement("button");
    repondre.type = "button";
    repondre.className = "stories-ligne-btn-repondre";
    repondre.textContent = "Répondre";
    repondre.dataset.actionStory = "repondre";
    repondre.dataset.storyId = String(derniere.id || "");
    repondre.dataset.storyAuteurId = auteurId;
    repondre.dataset.storyAuteurPseudo = pseudo;
    repondre.setAttribute("aria-label", "Répondre à la story de @" + pseudo);
    actions.appendChild(repondre);

    ligne.appendChild(avatarWrap);
    ligne.appendChild(infos);
    ligne.appendChild(actions);
    return ligne;
  }

  // --- Répondre à une story : envoie un message privé à son auteur (bêta, étape 6) ---
  function majCompteurReponseStory() {
    const champ = $("story-reponse-texte");
    const compteur = $("story-reponse-compteur");
    if (!champ || !compteur) return;
    const longueur = [...champ.value].length;
    compteur.textContent = longueur + "/" + MAX_MESSAGE;
    compteur.classList.toggle("limite", longueur >= MAX_MESSAGE);
  }

  function ouvrirDialogueReponseStory(story) {
    if (!utilisateurCourant || !story || !story.id) return;
    if (story.auteur_id && story.auteur_id === utilisateurCourant.id) return;
    const dejaOuvert = !!reponseStory;
    if (!dejaOuvert) {
      const actif = document.activeElement;
      focusAvantReponseStory = actif && actif !== document.body ? actif : null;
    }
    const pseudo = story.auteur_pseudo || "cet ami";
    reponseStory = {
      storyId: story.id,
      auteurId: story.auteur_id || null,
      pseudo: pseudo,
      enCours: false
    };
    $("story-reponse-aide").textContent =
      "Ton message part en privé à @" + pseudo + ". Il apparaîtra comme « Réponse à ta story ».";
    const champ = $("story-reponse-texte");
    champ.value = "";
    majCompteurReponseStory();
    viderMessage($("story-reponse-message"));
    $("story-reponse-dialogue").classList.remove("cache");
    // La story en cours de lecture est mise en pause tant que le dialogue est ouvert.
    mettreEnPause();
    champ.focus();
  }

  function fermerDialogueReponseStory(rendreFocus) {
    const etat = reponseStory;
    if (!etat) return;
    reponseStory = null;
    const focus = focusAvantReponseStory;
    focusAvantReponseStory = null;
    $("story-reponse-dialogue").classList.add("cache");
    $("story-reponse-texte").value = "";
    $("story-reponse-compteur").textContent = "0/" + MAX_MESSAGE;
    $("story-reponse-compteur").classList.remove("limite");
    $("btn-envoyer-reponse-story").disabled = false;
    $("btn-envoyer-reponse-story").removeAttribute("aria-busy");
    viderMessage($("story-reponse-message"));
    // Si la visionneuse est toujours ouverte (et sans menu), la story reprend.
    if (storyOuverte && !menuStoryOuvert) {
      reprendreProgression();
    }
    if (rendreFocus !== false) {
      if (focus && document.contains(focus)) {
        focus.focus({ preventScroll: true });
      } else if (storyOuverte) {
        $("btn-repondre-story").focus({ preventScroll: true });
      }
    }
    return etat;
  }

  async function envoyerReponseStory(evenement) {
    evenement.preventDefault();
    if (!utilisateurCourant || !reponseStory || reponseStory.enCours) return;
    const etat = reponseStory;
    const message = $("story-reponse-message");
    const champ = $("story-reponse-texte");
    const bouton = $("btn-envoyer-reponse-story");
    viderMessage(message);

    const texte = champ.value.trim();
    if (texte.length === 0) {
      afficherMessage(message, "Écris ta réponse avant de l'envoyer.", "erreur");
      champ.focus();
      return;
    }
    if ([...texte].length > MAX_MESSAGE) {
      afficherMessage(message, "Message trop long : 500 caractères maximum.", "erreur");
      champ.focus();
      return;
    }

    etat.enCours = true;
    bouton.disabled = true;
    bouton.setAttribute("aria-busy", "true");
    try {
      const data = await appelAmis("repondre_story", {
        p_story_id: etat.storyId,
        p_contenu: texte
      });
      if (!utilisateurCourant) return;
      if (reponseStory === etat) {
        fermerDialogueReponseStory();
      }
      toastAmis("Réponse envoyée à @" + etat.pseudo + ".", "succes", 3500);
      // La conversation privée avec l'auteur (aperçu, non-lus, badge) se met à jour.
      chargerConversations(true);
      // Si la discussion avec cet ami est ouverte, sa réponse y apparaît tout de suite.
      if (chatActif && data && (
        String(chatActif.conversationId) === String(data.conversation_id) ||
        (chatActif.type === "prive" && etat.auteurId && String(chatActif.amiId) === String(etat.auteurId))
      )) {
        rafraichirChatDepuisTempsReel();
      }
    } catch (erreur) {
      if (!utilisateurCourant || reponseStory !== etat) return;
      etat.enCours = false;
      afficherMessage(message, messageErreurChat(erreur), "erreur");
      const code = erreur && erreur.message ? erreur.message : "";
      if (code.indexOf("STORY_INTROUVABLE") !== -1) {
        // Story expirée ou supprimée entre-temps : la liste sera à jour au prochain retour.
        chargerStories(true);
      }
    } finally {
      bouton.disabled = false;
      bouton.removeAttribute("aria-busy");
    }
  }

  // Répond à la story donnée (depuis la visionneuse ou la liste des stories).
  function repondreStory(story) {
    if (!story) {
      toastAmis("Cette story n'est plus disponible.", "erreur", 4000);
      return;
    }
    ouvrirDialogueReponseStory(story);
  }

  function reinitialiserReponseStory() {
    reponseStory = null;
    focusAvantReponseStory = null;
    $("story-reponse-dialogue").classList.add("cache");
    $("story-reponse-texte").value = "";
    $("story-reponse-compteur").textContent = "0/" + MAX_MESSAGE;
    $("story-reponse-compteur").classList.remove("limite");
    $("btn-envoyer-reponse-story").disabled = false;
    $("btn-envoyer-reponse-story").removeAttribute("aria-busy");
    viderMessage($("story-reponse-message"));
  }

  $("form-reponse-story").addEventListener("submit", envoyerReponseStory);

  $("story-reponse-texte").addEventListener("input", () => {
    majCompteurReponseStory();
    if ($("story-reponse-message").textContent) {
      viderMessage($("story-reponse-message"));
    }
  });

  $("btn-annuler-reponse-story").addEventListener("click", () => {
    fermerDialogueReponseStory();
  });

  $("story-reponse-dialogue").addEventListener("click", (evenement) => {
    if (evenement.target === $("story-reponse-dialogue")) {
      fermerDialogueReponseStory();
    }
  });

  // Échap ferme le dialogue de réponse (sans fermer la story derrière).
  document.addEventListener("keydown", (evenement) => {
    if (evenement.key === "Escape" && reponseStory) {
      evenement.preventDefault();
      evenement.stopImmediatePropagation();
      fermerDialogueReponseStory();
    }
  });

  // --- Ouvrir les stories (les miennes ou celles d'un ami) ---
  function ouvrirMesStories() {
    if (!maStory) return;
    desarmerSuppressionCarte();
    let liste = mesStoriesListe;
    if (liste.length === 0) {
      liste = [Object.assign({}, maStory, {
        est_mienne: true,
        auteur_pseudo: monPseudo(),
        auteur_avatar_url: monAvatarUrl()
      })];
    }
    ouvrirStoryPleinEcran(liste, 0);
  }

  function ouvrirStoriesAmi(auteurId) {
    if (!auteurId) return;
    const groupe = grouperStoriesParAuteur(storiesAmis)
      .find((g) => String(g[0].auteur_id || g[0].auteur_pseudo) === String(auteurId));
    if (!groupe || groupe.length === 0) return;
    // On commence par la première story non vue de cet ami.
    const premiereNonVue = groupe.findIndex((s) => !s.deja_vue_par_moi);
    ouvrirStoryPleinEcran(groupe, premiereNonVue >= 0 ? premiereNonVue : 0);
  }

  // --- Supprimer une de mes stories ---
  async function supprimerMaStory(storyId) {
    if (!utilisateurCourant || !storyId || suppressionStoryEnCours) return false;
    const uid = utilisateurCourant.id;
    suppressionStoryEnCours = storyId;
    try {
      const data = await appelAmis("supprimer_mon_story", { p_story_id: storyId });
      if (!utilisateurCourant || utilisateurCourant.id !== uid) return false;
      const storySupprimee = (maStory && maStory.id === storyId)
        ? maStory
        : mesStoriesListe.find((s) => s.id === storyId);
      const mediaUrl = (data && data.media_url) || (storySupprimee && storySupprimee.media_url) || null;
      await supprimerFichierStory(mediaUrl);
      if (!utilisateurCourant || utilisateurCourant.id !== uid) return false;
      // On retire tout de suite la story des listes locales.
      mesStoriesListe = mesStoriesListe.filter((s) => s.id !== storyId);
      if (maStory && maStory.id === storyId) {
        maStory = null;
      }
      toastAmis("Story supprimée.", "succes", 3000);
      return true;
    } catch (erreur) {
      if (utilisateurCourant && utilisateurCourant.id === uid) {
        toastAmis(messageErreurAmis(erreur), "erreur", 4500);
      }
      return false;
    } finally {
      if (suppressionStoryEnCours === storyId) {
        suppressionStoryEnCours = null;
      }
    }
  }

  // Bouton « Supprimer » de la carte Mon statut : un 2e clic confirme (pas de suppression accidentelle).
  async function supprimerMaStoryDepuisCarte(storyId) {
    if (!storyId || suppressionStoryEnCours) return;
    if (!suppressionCarteArmee || suppressionCarteArmee.id !== storyId) {
      desarmerSuppressionCarte();
      const minuteur = setTimeout(() => {
        desarmerSuppressionCarte();
        if (utilisateurCourant) {
          afficherMonStatutStory();
        }
      }, 3000);
      suppressionCarteArmee = { id: storyId, minuteur };
      afficherMonStatutStory();
      return;
    }
    desarmerSuppressionCarte();
    const ok = await supprimerMaStory(storyId);
    if (!utilisateurCourant) return;
    if (ok) {
      await chargerStories(true);
    } else {
      afficherMonStatutStory();
    }
  }

  // --- Écouteurs de l'onglet Stories (délégation : un seul écouteur par zone) ---
  function estActivationClavier(evenement) {
    return evenement.key === "Enter" || evenement.key === " ";
  }

  function gererActionStories(evenement) {
    const cible = evenement.target.closest("[data-action-story]");
    if (!cible || !utilisateurCourant) return;
    if (evenement.type === "keydown") {
      // Clavier : uniquement quand la carte elle-même a le focus (pas les boutons).
      if (cible !== evenement.target || !estActivationClavier(evenement)) return;
      evenement.preventDefault();
    }
    const action = cible.dataset.actionStory;
    if (action === "creer") {
      ouvrirDialogueCreationStory();
    } else if (action === "supprimer") {
      supprimerMaStoryDepuisCarte(cible.dataset.storyId);
    } else if (action === "ouvrir-mon-statut") {
      ouvrirMesStories();
    } else if (action === "ouvrir-ami") {
      ouvrirStoriesAmi(cible.dataset.storyAuteurId);
    } else if (action === "repondre") {
      // Bouton « Répondre » d'une ligne de story : on retrouve la story concernée.
      const storyId = cible.dataset.storyId || "";
      let story = storyOuverte && storyListe[storyIndex] && String(storyListe[storyIndex].id) === String(storyId)
        ? storyListe[storyIndex]
        : storiesAmis.find((s) => String(s.id) === String(storyId));
      if (!story) {
        story = {
          id: storyId,
          auteur_id: cible.dataset.storyAuteurId || null,
          auteur_pseudo: cible.dataset.storyAuteurPseudo || "?"
        };
      }
      repondreStory(story);
    }
  }

  ["stories-mon-statut", "stories-recents", "stories-consultes"].forEach((id) => {
    const zone = $(id);
    zone.addEventListener("click", gererActionStories);
    zone.addEventListener("keydown", gererActionStories);
  });

  $("btn-creer-story").addEventListener("click", () => {
    ouvrirDialogueCreationStory();
  });

  // --- Compression d'une photo de story : 1080 px de large max, qualité 0,85, 3 Mo max ---
  function compresserPhotoStory(fichier) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(fichier);
      const image = new Image();
      image.onload = () => {
        let libere = false;
        const liberer = () => {
          if (!libere) {
            libere = true;
            URL.revokeObjectURL(url);
          }
        };
        try {
          const largeur = image.naturalWidth || image.width;
          const hauteur = image.naturalHeight || image.height;
          if (!largeur || !hauteur) {
            liberer();
            reject(new Error("IMAGE_INVALIDE"));
            return;
          }
          const echelle = Math.min(1, LARGEUR_MAX_PHOTO_STORY / largeur);
          const newW = Math.max(1, Math.round(largeur * echelle));
          const newH = Math.max(1, Math.round(hauteur * echelle));
          const canvas = document.createElement("canvas");
          canvas.width = newW;
          canvas.height = newH;
          const contexte = canvas.getContext("2d");
          if (!contexte) {
            liberer();
            reject(new Error("IMAGE_INVALIDE"));
            return;
          }
          contexte.imageSmoothingEnabled = true;
          contexte.imageSmoothingQuality = "high";
          contexte.drawImage(image, 0, 0, newW, newH);
          liberer();
          let type = "image/webp";
          try {
            if (canvas.toDataURL("image/webp").indexOf("data:image/webp") !== 0) {
              type = "image/jpeg";
            }
          } catch (erreur) {
            type = "image/jpeg";
          }
          canvas.toBlob((blob) => {
            if (!blob) {
              reject(new Error("IMAGE_INVALIDE"));
              return;
            }
            if (blob.size > TAILLE_MAX_PHOTO_STORY) {
              reject(new Error("PHOTO_TROP_LOURDE"));
              return;
            }
            resolve({ blob, type: blob.type || type });
          }, type, 0.85);
        } catch (erreur) {
          liberer();
          reject(new Error("IMAGE_INVALIDE"));
        }
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("IMAGE_INVALIDE"));
      };
      image.src = url;
    });
  }

  // --- Éditeur de photo de story : cadrage 9:16, zoom, rotation, miroir, filtres ---
  const FILTRES_STORY = {
    aucun: { libelle: "Aucun", css: "none" },
    chaud: { libelle: "Chaud", css: "saturate(1.25) sepia(0.16) contrast(1.06) brightness(1.05)" },
    froid: { libelle: "Froid", css: "saturate(0.92) contrast(1.08) brightness(1.05) hue-rotate(-8deg)" },
    eclat: { libelle: "Éclat", css: "saturate(1.35) contrast(1.1) brightness(1.1)" },
    noir: { libelle: "N & B", css: "grayscale(1) contrast(1.12)" },
    sepia: { libelle: "Sépia", css: "sepia(0.75) contrast(1.05) brightness(1.03)" }
  };

  // Charge un fichier image en objet utilisable par le canvas (et garde son URL à libérer).
  function chargerImageStory(fichier) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(fichier);
      const image = new Image();
      image.onload = () => {
        const largeur = image.naturalWidth || image.width;
        const hauteur = image.naturalHeight || image.height;
        if (!largeur || !hauteur) {
          URL.revokeObjectURL(url);
          reject(new Error("IMAGE_INVALIDE"));
          return;
        }
        resolve({ image, url, largeur, hauteur });
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("IMAGE_INVALIDE"));
      };
      image.src = url;
    });
  }

  // Dessine la photo recadrée/zoomée/pivotée/filtrée dans un canvas (aperçu ou export).
  // Les décalages sont exprimés en fraction de la largeur / hauteur du cadre.
  function dessinerPhotoStory(canvas, source, reglages) {
    if (!canvas || !source || !source.image) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;
    const largeur = source.largeur;
    const hauteur = source.hauteur;
    if (!W || !H || !largeur || !hauteur) return;

    const angle = ((Math.round((Number(reglages.rotation) || 0) / 90) * 90) % 360 + 360) % 360;
    const quartDeTour = angle % 180 !== 0;
    const largeurTournee = quartDeTour ? hauteur : largeur;
    const hauteurTournee = quartDeTour ? largeur : hauteur;
    const couverture = Math.max(W / largeurTournee, H / hauteurTournee);
    const zoom = Math.max(1, Math.min(3, Number(reglages.zoom) || 1));
    reglages.zoom = zoom;
    const echelle = couverture * zoom;
    const maxX = Math.max(0, (largeurTournee * echelle - W) / 2);
    const maxY = Math.max(0, (hauteurTournee * echelle - H) / 2);
    let dx = (Number(reglages.decalageX) || 0) * W;
    let dy = (Number(reglages.decalageY) || 0) * H;
    dx = Math.max(-maxX, Math.min(maxX, dx));
    dy = Math.max(-maxY, Math.min(maxY, dy));
    reglages.decalageX = dx / W;
    reglages.decalageY = dy / H;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#0a051a";
    ctx.fillRect(0, 0, W, H);
    ctx.translate(W / 2 + dx, H / 2 + dy);
    ctx.rotate((angle * Math.PI) / 180);
    if (reglages.miroir) ctx.scale(-1, 1);
    ctx.scale(echelle, echelle);
    const filtre = FILTRES_STORY[reglages.filtre] || FILTRES_STORY.aucun;
    try {
      ctx.filter = filtre.css;
    } catch (erreur) {
      // Filtre non supporté par le navigateur : la photo reste affichée sans filtre.
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    try {
      ctx.drawImage(source.image, -largeur / 2, -hauteur / 2, largeur, hauteur);
    } catch (erreur) {
      // Image illisible : le canvas reste sur le fond sombre.
    }
    ctx.restore();
  }

  function typeImageStory() {
    try {
      const test = document.createElement("canvas");
      test.width = 1;
      test.height = 1;
      if (test.toDataURL("image/webp").indexOf("data:image/webp") === 0) return "image/webp";
    } catch (erreur) {
      // WebP indisponible : on utilisera JPEG.
    }
    return "image/jpeg";
  }

  // Fabrique la photo finale (1080 × 1920, format story 9:16) avec les retouches de l'éditeur.
  function exporterPhotoStory(source, reglages) {
    return new Promise((resolve, reject) => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 1080;
        canvas.height = 1920;
        dessinerPhotoStory(canvas, source, Object.assign({}, reglages));
        const type = typeImageStory();
        const essayer = (qualite, tentative) => {
          canvas.toBlob((blob) => {
            if (!blob) {
              reject(new Error("IMAGE_INVALIDE"));
              return;
            }
            if (blob.size > TAILLE_MAX_PHOTO_STORY && tentative < 2) {
              essayer(Math.max(0.45, qualite - 0.15), tentative + 1);
              return;
            }
            if (blob.size > TAILLE_MAX_PHOTO_STORY) {
              reject(new Error("PHOTO_TROP_LOURDE"));
              return;
            }
            resolve({ blob, type: blob.type || type });
          }, type, qualite);
        };
        essayer(0.85, 0);
      } catch (erreur) {
        reject(new Error("IMAGE_INVALIDE"));
      }
    });
  }

  // --- Dialogue de création d'une story (texte + photo optionnelle) ---
  function fermerDialogueCreationStory(force) {
    if (!dialogueCreationStory) return;
    if (creationStoryEnCours && force !== true) return;
    const fond = dialogueCreationStory;
    dialogueCreationStory = null;
    if (typeof fond._nettoyerStory === "function") {
      try {
        fond._nettoyerStory();
      } catch (erreur) {
        // Nettoyage non bloquant.
      }
    }
    if (fond.parentNode) {
      fond.parentNode.removeChild(fond);
    }
    if (force !== true) {
      const bouton = $("btn-creer-story");
      if (bouton) bouton.focus({ preventScroll: true });
    }
  }

  function ouvrirDialogueCreationStory() {
    if (!utilisateurCourant || dialogueCreationStory) return;
    desarmerSuppressionCarte();

    const fond = document.createElement("div");
    fond.className = "amis-story-fond";

    const filtresHtml = Object.keys(FILTRES_STORY).map((cle) => (
      '<button type="button" class="story-filtre-btn' + (cle === "aucun" ? " actif" : "") +
      '" data-story-filtre="' + cle + '">' + FILTRES_STORY[cle].libelle + "</button>"
    )).join("");

    const dialogue = document.createElement("div");
    dialogue.className = "amis-dialogue-story";
    dialogue.setAttribute("role", "dialog");
    dialogue.setAttribute("aria-modal", "true");
    dialogue.setAttribute("aria-labelledby", "story-dialogue-titre");
    dialogue.innerHTML = `
      <h3 id="story-dialogue-titre" class="amis-dialogue-titre">Créer une story</h3>
      <p class="amis-dialogue-aide">Ta story sera visible par tes amis pendant 24 h.</p>
      <div id="story-apercu" class="story-apercu cache" aria-label="Aperçu de la story">
        <div class="story-apercu-barres" aria-hidden="true"><span></span></div>
        <div class="story-apercu-entete" aria-hidden="true">
          <span id="story-apercu-avatar" class="story-apercu-avatar">?</span>
          <span class="story-apercu-nom">Mon statut</span>
          <span class="story-apercu-heure">maintenant</span>
        </div>
        <div class="story-apercu-cadre">
          <canvas id="story-apercu-canvas" class="story-apercu-canvas" width="360" height="640" aria-label="Aperçu de la photo de la story"></canvas>
        </div>
        <p id="story-apercu-legende" class="story-apercu-legende cache"></p>
      </div>
      <div id="story-outils" class="story-outils cache">
        <p class="story-outils-aide">Glisse la photo pour la recadrer. Pince avec deux doigts ou utilise le curseur pour zoomer.</p>
        <div class="story-outils-rangee">
          <label for="story-zoom" class="story-outils-label">Zoom</label>
          <input id="story-zoom" class="story-zoom" type="range" min="1" max="3" step="0.01" value="1">
          <span id="story-zoom-valeur" class="story-outils-valeur">1,0×</span>
        </div>
        <div class="story-outils-rangee story-outils-boutons">
          <button type="button" class="story-outil-btn" data-story-outil="pivoter">↻ Pivoter</button>
          <button type="button" class="story-outil-btn" data-story-outil="miroir">⇋ Miroir</button>
          <button type="button" class="story-outil-btn" data-story-outil="recentrer">⌖ Recentrer</button>
          <button type="button" class="story-outil-btn story-outil-btn-danger" data-story-outil="retirer">✕ Retirer</button>
        </div>
        <div class="story-filtres" role="group" aria-label="Filtres de la photo">${filtresHtml}</div>
      </div>
      <label class="amis-sr-only" for="story-texte">Texte de la story</label>
      <textarea id="story-texte" rows="3" placeholder="Quelque chose à partager... (300 caractères max)"></textarea>
      <div class="amis-story-photo-pick">
        <button type="button" id="btn-story-photo" class="amis-story-photo-btn"><span aria-hidden="true">📷</span> Ajouter une photo</button>
        <input id="story-photo" class="amis-story-fichier" type="file" accept="image/*" tabindex="-1" aria-hidden="true">
        <span id="story-photo-nom" class="amis-story-photo-nom"></span>
      </div>
      <p id="story-texte-compteur" class="amis-story-compteur">0/300</p>
      <p id="story-message" class="message" role="alert" aria-live="assertive"></p>
      <div class="amis-dialogue-actions">
        <button type="button" class="amis-dialogue-btn amis-dialogue-btn-annuler" data-story-dialogue="annuler">Annuler</button>
        <button type="button" class="amis-dialogue-btn amis-dialogue-btn-principal" data-story-dialogue="creer">Publier</button>
      </div>
    `;

    fond.appendChild(dialogue);
    document.body.appendChild(fond);
    dialogueCreationStory = fond;

    const champTexte = dialogue.querySelector("#story-texte");
    const compteur = dialogue.querySelector("#story-texte-compteur");
    const boutonPhoto = dialogue.querySelector("#btn-story-photo");
    const inputPhoto = dialogue.querySelector("#story-photo");
    const nomPhoto = dialogue.querySelector("#story-photo-nom");
    const message = dialogue.querySelector("#story-message");
    const boutonAnnuler = dialogue.querySelector('[data-story-dialogue="annuler"]');
    const boutonPublier = dialogue.querySelector('[data-story-dialogue="creer"]');
    const apercu = dialogue.querySelector("#story-apercu");
    const canvasApercu = dialogue.querySelector("#story-apercu-canvas");
    const legendeApercu = dialogue.querySelector("#story-apercu-legende");
    const avatarApercu = dialogue.querySelector("#story-apercu-avatar");
    const outils = dialogue.querySelector("#story-outils");
    const zoomInput = dialogue.querySelector("#story-zoom");
    const zoomValeur = dialogue.querySelector("#story-zoom-valeur");
    const boutonMiroir = dialogue.querySelector('[data-story-outil="miroir"]');
    const boutonsFiltres = Array.from(dialogue.querySelectorAll("[data-story-filtre]"));

    let fichierPhoto = null;
    let imageStory = null;
    let photoEnChargement = false;
    let jetonPhoto = 0;
    let reglagesPhoto = { rotation: 0, zoom: 1, decalageX: 0, decalageY: 0, miroir: false, filtre: "aucun" };
    let animationApercu = null;
    let glisser = null;
    let pincement = null;
    const pointeurs = new Map();

    const libererImageStory = () => {
      if (imageStory && imageStory.url) {
        try {
          URL.revokeObjectURL(imageStory.url);
        } catch (erreur) {
          // Rien à faire.
        }
      }
      imageStory = null;
    };

    fond._nettoyerStory = () => {
      if (animationApercu) {
        cancelAnimationFrame(animationApercu);
        animationApercu = null;
      }
      pointeurs.clear();
      glisser = null;
      pincement = null;
      libererImageStory();
    };

    const majCompteurStory = () => {
      const longueur = [...champTexte.value].length;
      compteur.textContent = longueur + "/" + MAX_CONTENU_STORY;
      compteur.classList.toggle("limite", longueur > MAX_CONTENU_STORY);
    };

    const majApercuLegende = () => {
      if (!legendeApercu) return;
      const texte = champTexte.value.trim();
      legendeApercu.textContent = texte;
      legendeApercu.classList.toggle("cache", !texte);
    };

    const majOutilsPhoto = () => {
      if (zoomInput) zoomInput.value = String(reglagesPhoto.zoom);
      if (zoomValeur) zoomValeur.textContent = reglagesPhoto.zoom.toFixed(1).replace(".", ",") + "×";
      if (boutonMiroir) boutonMiroir.classList.toggle("actif", !!reglagesPhoto.miroir);
      boutonsFiltres.forEach((bouton) => {
        bouton.classList.toggle("actif", bouton.dataset.storyFiltre === reglagesPhoto.filtre);
      });
    };

    const redessinerApercu = () => {
      if (!imageStory || animationApercu) return;
      animationApercu = requestAnimationFrame(() => {
        animationApercu = null;
        if (!imageStory) return;
        dessinerPhotoStory(canvasApercu, imageStory, reglagesPhoto);
        majOutilsPhoto();
      });
    };

    const afficherEditeurPhoto = () => {
      const actif = !!imageStory;
      apercu.classList.toggle("cache", !actif);
      outils.classList.toggle("cache", !actif);
      if (!actif) return;
      if (avatarApercu) avatarApercu.textContent = initialeAvatar(monPseudo());
      majOutilsPhoto();
      redessinerApercu();
    };

    const retirerPhotoStory = () => {
      jetonPhoto += 1;
      libererImageStory();
      fichierPhoto = null;
      photoEnChargement = false;
      inputPhoto.value = "";
      nomPhoto.textContent = "";
      reglagesPhoto = { rotation: 0, zoom: 1, decalageX: 0, decalageY: 0, miroir: false, filtre: "aucun" };
      pointeurs.clear();
      glisser = null;
      pincement = null;
      apercu.classList.add("cache");
      outils.classList.add("cache");
      boutonPhoto.innerHTML = '<span aria-hidden="true">📷</span> Ajouter une photo';
      majApercuLegende();
    };

    champTexte.addEventListener("input", () => {
      majCompteurStory();
      majApercuLegende();
      viderMessage(message);
    });

    boutonPhoto.addEventListener("click", () => {
      if (!creationStoryEnCours) inputPhoto.click();
    });

    inputPhoto.addEventListener("change", async () => {
      const fichier = (inputPhoto.files && inputPhoto.files[0]) || null;
      if (!fichier) return;
      viderMessage(message);
      if (fichier.type && !/^image\//i.test(fichier.type)) {
        afficherMessage(message, "Choisis une image (photo).", "erreur");
        inputPhoto.value = "";
        return;
      }
      const jeton = ++jetonPhoto;
      photoEnChargement = true;
      nomPhoto.textContent = fichier.name + " (chargement…)";
      try {
        const chargee = await chargerImageStory(fichier);
        if (jeton !== jetonPhoto || dialogueCreationStory !== fond) {
          try {
            URL.revokeObjectURL(chargee.url);
          } catch (erreur) {
            // Rien à faire.
          }
          return;
        }
        chargee.fichier = fichier;
        libererImageStory();
        imageStory = chargee;
        fichierPhoto = fichier;
        photoEnChargement = false;
        reglagesPhoto = { rotation: 0, zoom: 1, decalageX: 0, decalageY: 0, miroir: false, filtre: "aucun" };
        nomPhoto.textContent = fichier.name;
        boutonPhoto.innerHTML = '<span aria-hidden="true">📷</span> Changer la photo';
        afficherEditeurPhoto();
        majApercuLegende();
      } catch (erreur) {
        if (jeton !== jetonPhoto || dialogueCreationStory !== fond) return;
        photoEnChargement = false;
        if (imageStory && imageStory.fichier) {
          // L'ancienne photo reste utilisable si la nouvelle est illisible.
          fichierPhoto = imageStory.fichier;
          nomPhoto.textContent = fichierPhoto.name;
        } else {
          fichierPhoto = null;
          nomPhoto.textContent = "";
          inputPhoto.value = "";
        }
        afficherMessage(message, "Impossible de lire cette image. Essaie une autre photo.", "erreur");
      }
    });

    // --- Manipulation directe de la photo dans l'aperçu (glisser, pincer, molette) ---
    const bornerZoom = (valeur) => Math.max(1, Math.min(3, Number(valeur) || 1));

    canvasApercu.addEventListener("pointerdown", (evenement) => {
      if (!imageStory || creationStoryEnCours) return;
      evenement.preventDefault();
      try {
        canvasApercu.setPointerCapture(evenement.pointerId);
      } catch (erreur) {
        // Capture impossible : le glissement fonctionne quand même tant que le doigt reste dessus.
      }
      pointeurs.set(evenement.pointerId, { x: evenement.clientX, y: evenement.clientY });
      if (pointeurs.size === 1) {
        glisser = { id: evenement.pointerId, x: evenement.clientX, y: evenement.clientY };
        pincement = null;
      } else if (pointeurs.size === 2) {
        const points = Array.from(pointeurs.values());
        pincement = {
          distance: Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) || 1,
          zoom: reglagesPhoto.zoom,
          centreX: (points[0].x + points[1].x) / 2,
          centreY: (points[0].y + points[1].y) / 2,
          decalageX: reglagesPhoto.decalageX,
          decalageY: reglagesPhoto.decalageY
        };
        glisser = null;
      }
    });

    canvasApercu.addEventListener("pointermove", (evenement) => {
      if (!imageStory || !pointeurs.has(evenement.pointerId)) return;
      evenement.preventDefault();
      pointeurs.set(evenement.pointerId, { x: evenement.clientX, y: evenement.clientY });
      const rect = canvasApercu.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      if (pointeurs.size >= 2 && pincement) {
        const points = Array.from(pointeurs.values()).slice(0, 2);
        const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) || 1;
        const centreX = (points[0].x + points[1].x) / 2;
        const centreY = (points[0].y + points[1].y) / 2;
        reglagesPhoto.zoom = bornerZoom(pincement.zoom * (distance / pincement.distance));
        reglagesPhoto.decalageX = pincement.decalageX + (centreX - pincement.centreX) / rect.width;
        reglagesPhoto.decalageY = pincement.decalageY + (centreY - pincement.centreY) / rect.height;
        redessinerApercu();
      } else if (glisser && glisser.id === evenement.pointerId) {
        reglagesPhoto.decalageX += (evenement.clientX - glisser.x) / rect.width;
        reglagesPhoto.decalageY += (evenement.clientY - glisser.y) / rect.height;
        glisser.x = evenement.clientX;
        glisser.y = evenement.clientY;
        redessinerApercu();
      }
    });

    const finPointeur = (evenement) => {
      pointeurs.delete(evenement.pointerId);
      try {
        if (canvasApercu.hasPointerCapture && canvasApercu.hasPointerCapture(evenement.pointerId)) {
          canvasApercu.releasePointerCapture(evenement.pointerId);
        }
      } catch (erreur) {
        // Rien à faire.
      }
      if (glisser && glisser.id === evenement.pointerId) glisser = null;
      if (pointeurs.size < 2) pincement = null;
      if (pointeurs.size === 1) {
        const restant = pointeurs.entries().next().value;
        glisser = { id: restant[0], x: restant[1].x, y: restant[1].y };
      }
    };
    canvasApercu.addEventListener("pointerup", finPointeur);
    canvasApercu.addEventListener("pointercancel", finPointeur);

    canvasApercu.addEventListener("wheel", (evenement) => {
      if (!imageStory || creationStoryEnCours) return;
      evenement.preventDefault();
      const variation = evenement.deltaY < 0 ? 0.08 : -0.08;
      reglagesPhoto.zoom = bornerZoom(reglagesPhoto.zoom + variation);
      redessinerApercu();
    }, { passive: false });

    zoomInput.addEventListener("input", () => {
      if (!imageStory) return;
      reglagesPhoto.zoom = bornerZoom(parseFloat(zoomInput.value));
      redessinerApercu();
    });

    outils.addEventListener("click", (evenement) => {
      const boutonFiltre = evenement.target.closest("[data-story-filtre]");
      if (boutonFiltre && imageStory && !creationStoryEnCours) {
        const cle = boutonFiltre.dataset.storyFiltre;
        reglagesPhoto.filtre = FILTRES_STORY[cle] ? cle : "aucun";
        redessinerApercu();
        viderMessage(message);
        return;
      }
      const boutonOutil = evenement.target.closest("[data-story-outil]");
      if (!boutonOutil || !imageStory || creationStoryEnCours) return;
      const action = boutonOutil.dataset.storyOutil;
      if (action === "pivoter") {
        reglagesPhoto.rotation = (reglagesPhoto.rotation + 90) % 360;
        reglagesPhoto.decalageX = 0;
        reglagesPhoto.decalageY = 0;
        redessinerApercu();
      } else if (action === "miroir") {
        reglagesPhoto.miroir = !reglagesPhoto.miroir;
        redessinerApercu();
      } else if (action === "recentrer") {
        reglagesPhoto.zoom = 1;
        reglagesPhoto.decalageX = 0;
        reglagesPhoto.decalageY = 0;
        redessinerApercu();
      } else if (action === "retirer") {
        retirerPhotoStory();
      }
      viderMessage(message);
    });

    boutonAnnuler.addEventListener("click", () => {
      fermerDialogueCreationStory();
    });

    fond.addEventListener("click", (evenement) => {
      if (evenement.target === fond) {
        fermerDialogueCreationStory();
      }
    });

    boutonPublier.addEventListener("click", async () => {
      if (creationStoryEnCours) return;
      const uid = utilisateurCourant ? utilisateurCourant.id : null;
      if (!uid) return;
      const contenu = champTexte.value.trim();
      if ([...contenu].length > MAX_CONTENU_STORY) {
        afficherMessage(message, "Le texte fait plus de 300 caractères.", "erreur");
        champTexte.focus();
        return;
      }
      if (photoEnChargement) {
        afficherMessage(message, "La photo est encore en cours de préparation. Patiente un instant.", "erreur");
        return;
      }
      if (!contenu && !fichierPhoto) {
        afficherMessage(message, "Ajoute du texte ou une photo.", "erreur");
        champTexte.focus();
        return;
      }
      if (fichierPhoto && !imageStory) {
        afficherMessage(message, "Impossible de lire cette photo. Choisis-en une autre.", "erreur");
        return;
      }

      creationStoryEnCours = true;
      boutonPublier.disabled = true;
      boutonPublier.textContent = "Publication...";
      boutonAnnuler.disabled = true;
      boutonPhoto.disabled = true;
      viderMessage(message);

      let cheminEnvoye = null;
      let photoEnvoyee = false;
      try {
        let mediaUrl = null;
        if (fichierPhoto && imageStory) {
          if (fichierPhoto.type && !/^image\//i.test(fichierPhoto.type)) {
            throw new Error("IMAGE_INVALIDE");
          }
          // La photo est exportée telle qu'elle apparaît dans l'aperçu (cadrage, zoom, filtres…).
          const compresse = await exporterPhotoStory(imageStory, reglagesPhoto);
          if (!utilisateurCourant || utilisateurCourant.id !== uid) return;
          const type = compresse.type || "image/webp";
          const extension = type === "image/jpeg" ? "jpg" : (type === "image/png" ? "png" : "webp");
          const chemin = uid + "/stories/" + Date.now() + "-" + Math.floor(Math.random() * 1000000) + "." + extension;
          const { error: erreurEnvoi } = await supabase.storage
            .from("avatars")
            .upload(chemin, compresse.blob, { contentType: type, upsert: false, cacheControl: "3600" });
          if (erreurEnvoi) {
            throw new Error("ENVOI_PHOTO_ECHOUE");
          }
          cheminEnvoye = chemin;
          photoEnvoyee = true;
          const { data: donneesUrl } = supabase.storage.from("avatars").getPublicUrl(chemin);
          mediaUrl = donneesUrl && donneesUrl.publicUrl ? donneesUrl.publicUrl : null;
          if (!mediaUrl) {
            throw new Error("ENVOI_PHOTO_ECHOUE");
          }
        }
        if (!utilisateurCourant || utilisateurCourant.id !== uid) return;
        await appelAmis("creer_story", { p_contenu: contenu || null, p_media_url: mediaUrl });
        if (!utilisateurCourant || utilisateurCourant.id !== uid) return;
        creationStoryEnCours = false;
        fermerDialogueCreationStory();
        toastAmis("Story publiée ✅", "succes", 3000);
        await chargerStories(true);
      } catch (erreur) {
        // La photo a été envoyée mais la story n'a pas pu être créée : on retire le fichier orphelin.
        if (photoEnvoyee && cheminEnvoye) {
          try {
            await supabase.storage.from("avatars").remove([cheminEnvoye]);
          } catch (erreurNettoyage) {
            // Nettoyage non bloquant.
          }
        }
        if (!utilisateurCourant || utilisateurCourant.id !== uid) return;
        const code = erreur && erreur.message ? erreur.message : String(erreur || "");
        let texte;
        if (code.indexOf("IMAGE_INVALIDE") !== -1) {
          texte = "Impossible de lire cette image. Essaie une autre photo.";
        } else if (code.indexOf("PHOTO_TROP_LOURDE") !== -1) {
          texte = "Photo trop lourde (3 Mo maximum).";
        } else if (code.indexOf("ENVOI_PHOTO_ECHOUE") !== -1) {
          texte = "Impossible d'envoyer la photo. Vérifie ta connexion et réessaie.";
        } else {
          texte = messageErreurAmis(erreur);
        }
        afficherMessage(message, texte, "erreur");
      } finally {
        creationStoryEnCours = false;
        boutonPublier.disabled = false;
        boutonPublier.textContent = "Publier";
        boutonAnnuler.disabled = false;
        boutonPhoto.disabled = false;
      }
    });

    champTexte.focus();
  }

  document.addEventListener("keydown", (evenement) => {
    if (evenement.key === "Escape" && dialogueCreationStory) {
      evenement.preventDefault();
      fermerDialogueCreationStory();
    }
  });

  // --- Visionneuse plein écran ---
  function ouvrirStoryPleinEcran(liste, index) {
    if (!utilisateurCourant || !Array.isArray(liste) || liste.length === 0) return;
    const depart = Math.max(0, Math.min(Number(index) || 0, liste.length - 1));
    storyListe = liste.slice();
    storyOuverte = true;
    menuStoryOuvert = false;
    masquerMenuStory();
    const actif = document.activeElement;
    focusAvantStory = actif && actif !== document.body ? actif : null;
    document.body.classList.add("story-ouverte");
    $("ecran-story").classList.remove("cache");
    afficherStory(depart);
    const boutonFermer = $("btn-fermer-story");
    if (boutonFermer) boutonFermer.focus({ preventScroll: true });
  }

  function fermerStoryPleinEcran(recharger) {
    const etaitOuverte = storyOuverte;
    storyOuverte = false;
    arreterProgression();
    masquerMenuStory();
    fermerVuesStory(false);
    storyListe = [];
    storyIndex = 0;
    appuiDebut = 0;
    appuiAnnuleClic = false;
    $("ecran-story").classList.add("cache");
    $("story-contenu").replaceChildren();
    $("story-contenu").classList.remove("story-contenu-avec-photo");
    $("story-progression").replaceChildren();
    document.body.classList.remove("story-ouverte");
    if (etaitOuverte && focusAvantStory && document.contains(focusAvantStory) &&
        typeof focusAvantStory.focus === "function") {
      try {
        focusAvantStory.focus({ preventScroll: true });
      } catch (erreur) {
        // Rien à faire : le focus reste où il est.
      }
    }
    focusAvantStory = null;
    // Les stories des amis affichées viennent d'être vues : on recharge pour les déplacer
    // dans « Statuts consultés » (après que les vues ont bien été enregistrées).
    if (etaitOuverte && recharger !== false && utilisateurCourant) {
      const attentes = [...marquagesStoriesEnCours];
      Promise.allSettled(attentes).then(() => {
        if (utilisateurCourant && !storyOuverte) {
          chargerStories(true);
        }
      });
    }
  }

  function afficherStory(index) {
    if (!storyOuverte || !storyListe[index]) return;
    storyIndex = index;
    const story = storyListe[index];
    const estMienne = !!story.est_mienne;

    masquerMenuStory();
    appuiDebut = 0;
    appuiAnnuleClic = false;

    $("story-auteur-pseudo").textContent = estMienne ? "Mon statut" : "@" + (story.auteur_pseudo || "?");
    $("story-heure").textContent = formaterHeureCourte(story.created_at);

    const pseudo = estMienne ? monPseudo() : story.auteur_pseudo;
    const avatarUrl = estMienne ? monAvatarUrl() : story.auteur_avatar_url;
    const avatar = $("story-avatar");
    avatar.textContent = initialeAvatar(pseudo);
    if (avatarUrl) {
      const image = document.createElement("img");
      image.src = avatarUrl;
      image.alt = "";
      image.decoding = "async";
      image.addEventListener("error", () => {
        avatar.replaceChildren();
        avatar.textContent = initialeAvatar(pseudo);
      });
      avatar.replaceChildren(image);
    }

    const contenu = $("story-contenu");
    contenu.replaceChildren();
    contenu.classList.toggle("story-contenu-avec-photo", !!story.media_url);
    if (story.contenu) {
      const texte = document.createElement("div");
      texte.className = "story-contenu-texte";
      texte.textContent = story.contenu;
      contenu.appendChild(texte);
    }
    if (story.media_url) {
      const image = document.createElement("img");
      image.className = "story-contenu-image";
      image.src = story.media_url;
      image.alt = story.contenu ? "Photo de la story" : "Photo de story";
      image.decoding = "async";
      contenu.appendChild(image);
    }
    // Précharge la photo de la story suivante pour un enchaînement fluide.
    const suivante = storyListe[index + 1];
    if (suivante && suivante.media_url) {
      const prechargement = new Image();
      prechargement.src = suivante.media_url;
    }

    // ⋮ (supprimer) et 👁 Vues uniquement sur mes stories ; « Répondre » uniquement sur celles des amis.
    $("btn-menu-story").classList.toggle("cache", !estMienne);
    $("btn-repondre-story").classList.toggle("cache", estMienne);
    majBoutonVuesStory(story);

    // Une story d'ami est enregistrée comme vue dès qu'elle s'affiche (une seule fois côté serveur).
    if (!estMienne) {
      marquerStoryVuee(story);
    }

    preparerProgressionStories();
    progressionDeja = 0;
    storyEnPause = false;
    majBarreProgression(0);
    lancerProgression();
    // Un dialogue de réponse est ouvert par-dessus : la story reste en pause.
    if (reponseStory) mettreEnPause();
  }

  function marquerStoryVuee(story) {
    if (!story || story.est_mienne || story.deja_vue_par_moi || story._vueSignalee) return;
    if (!utilisateurCourant) return;
    story._vueSignalee = true;
    const promesse = (async () => {
      try {
        await supabase.rpc("marquer_story_vuee", { p_story_id: story.id });
        story.deja_vue_par_moi = true;
        story.nb_vues = (Number(story.nb_vues) || 0) + 1;
      } catch (erreur) {
        // Story expirée ou amitié perdue : on pourra réessayer plus tard.
        story._vueSignalee = false;
      }
    })();
    marquagesStoriesEnCours.add(promesse);
    promesse.then(() => marquagesStoriesEnCours.delete(promesse));
  }

  // --- Barre de progression segmentée (un segment par story, 6 s chacune) ---
  function preparerProgressionStories() {
    const zone = $("story-progression");
    zone.replaceChildren();
    storyListe.forEach(() => {
      const segment = document.createElement("div");
      segment.className = "story-segment";
      const remplissage = document.createElement("div");
      remplissage.className = "story-segment-remplissage";
      segment.appendChild(remplissage);
      zone.appendChild(segment);
    });
  }

  function majBarreProgression(pourcentage) {
    const barres = $("story-progression").querySelectorAll(".story-segment-remplissage");
    barres.forEach((barre, i) => {
      let largeur = 0;
      if (i < storyIndex) largeur = 100;
      else if (i === storyIndex) largeur = Math.max(0, Math.min(100, pourcentage));
      barre.style.width = largeur.toFixed(2) + "%";
    });
  }

  function lancerProgression() {
    if (animationProgression) {
      cancelAnimationFrame(animationProgression);
      animationProgression = null;
    }
    storyEnPause = false;
    progressionDebut = performance.now();
    majBarreProgression(Math.min(100, (progressionDeja / DUREE_STORY) * 100));
    animationProgression = requestAnimationFrame(boucleProgression);
  }

  function boucleProgression(maintenant) {
    if (!storyOuverte || storyEnPause) {
      animationProgression = null;
      return;
    }
    const ecoule = progressionDeja + (maintenant - progressionDebut);
    const pourcentage = Math.min(100, (ecoule / DUREE_STORY) * 100);
    majBarreProgression(pourcentage);
    if (ecoule >= DUREE_STORY) {
      animationProgression = null;
      storySuivante();
      return;
    }
    animationProgression = requestAnimationFrame(boucleProgression);
  }

  function arreterProgression() {
    if (animationProgression) {
      cancelAnimationFrame(animationProgression);
      animationProgression = null;
    }
    storyEnPause = false;
    progressionDeja = 0;
  }

  function mettreEnPause() {
    if (!storyOuverte || storyEnPause) return;
    storyEnPause = true;
    progressionDeja = Math.min(DUREE_STORY, progressionDeja + (performance.now() - progressionDebut));
    if (animationProgression) {
      cancelAnimationFrame(animationProgression);
      animationProgression = null;
    }
  }

  function reprendreProgression() {
    if (!storyOuverte || !storyEnPause) return;
    storyEnPause = false;
    progressionDebut = performance.now();
    animationProgression = requestAnimationFrame(boucleProgression);
  }

  function storySuivante() {
    if (!storyOuverte) return;
    if (storyIndex + 1 < storyListe.length) {
      afficherStory(storyIndex + 1);
    } else {
      fermerStoryPleinEcran();
    }
  }

  function storyPrecedente() {
    if (!storyOuverte) return;
    if (storyIndex > 0) {
      afficherStory(storyIndex - 1);
    } else {
      // Déjà sur la première story : on la remet simplement au début.
      afficherStory(0);
    }
  }

  // --- Menu ⋮ de ma story (supprimer) ---
  function ouvrirMenuStory() {
    if (!storyOuverte) return;
    const story = storyListe[storyIndex];
    if (!story || !story.est_mienne) return;
    menuStoryOuvert = true;
    $("story-menu-actions").classList.remove("cache");
    $("btn-menu-story").setAttribute("aria-expanded", "true");
    mettreEnPause();
    const bouton = $("btn-supprimer-story");
    if (bouton) bouton.focus({ preventScroll: true });
  }

  function masquerMenuStory() {
    menuStoryOuvert = false;
    $("story-menu-actions").classList.add("cache");
    $("btn-menu-story").setAttribute("aria-expanded", "false");
  }

  async function supprimerStoryVisionnee() {
    const story = storyListe[storyIndex];
    if (!story || !story.est_mienne || !storyOuverte) return;
    if (suppressionStoryEnCours) return;
    masquerMenuStory();
    mettreEnPause();
    const ok = await supprimerMaStory(story.id);
    if (!storyOuverte) {
      if (ok) chargerStories(true);
      return;
    }
    if (!ok) {
      reprendreProgression();
      return;
    }
    const position = storyListe.findIndex((s) => s.id === story.id);
    if (position !== -1) {
      storyListe.splice(position, 1);
    }
    if (storyListe.length === 0) {
      fermerStoryPleinEcran();
      return;
    }
    afficherStory(Math.min(storyIndex, storyListe.length - 1));
    chargerStories(true);
  }

  // --- Écouteurs de la visionneuse ---
  $("btn-fermer-story").addEventListener("click", () => {
    fermerStoryPleinEcran();
  });

  $("btn-menu-story").addEventListener("click", () => {
    if (!storyOuverte) return;
    if (menuStoryOuvert) {
      masquerMenuStory();
      reprendreProgression();
      $("btn-menu-story").focus({ preventScroll: true });
    } else {
      ouvrirMenuStory();
    }
  });

  $("btn-annuler-menu-story").addEventListener("click", () => {
    masquerMenuStory();
    reprendreProgression();
    $("btn-menu-story").focus({ preventScroll: true });
  });

  $("btn-supprimer-story").addEventListener("click", () => {
    supprimerStoryVisionnee();
  });

  $("btn-repondre-story").addEventListener("click", () => {
    if (!storyOuverte) return;
    const story = storyListe[storyIndex];
    if (story && !story.est_mienne) {
      repondreStory(story);
    }
  });

  // Clic sur les côtés : story précédente (gauche) ou suivante (droite).
  $("ecran-story").addEventListener("click", (evenement) => {
    if (!storyOuverte) return;
    if (evenement.target.closest("button")) return;
    if (evenement.target.closest("#story-menu-actions")) return;
    if (appuiAnnuleClic) {
      appuiAnnuleClic = false;
      return;
    }
    if (menuStoryOuvert) {
      masquerMenuStory();
      reprendreProgression();
      return;
    }
    const largeur = $("ecran-story").clientWidth || window.innerWidth;
    const x = evenement.clientX;
    if (x < largeur / 3) {
      storyPrecedente();
    } else if (x > (largeur * 2) / 3) {
      storySuivante();
    }
  });

  // Appui maintenu : pause ; on relâche : reprise (sans changer de story si l'appui a duré).
  $("ecran-story").addEventListener("pointerdown", (evenement) => {
    if (!storyOuverte) return;
    if (evenement.target.closest("button") || evenement.target.closest("#story-menu-actions")) return;
    if (evenement.pointerType === "mouse" && evenement.button !== 0) return;
    appuiDebut = performance.now();
    appuiAnnuleClic = false;
    mettreEnPause();
  });

  function relacherAppuiStory() {
    if (!storyOuverte || !appuiDebut) return;
    if (performance.now() - appuiDebut > 350) {
      appuiAnnuleClic = true;
    }
    appuiDebut = 0;
    if (!menuStoryOuvert) {
      reprendreProgression();
    }
  }

  $("ecran-story").addEventListener("pointerup", relacherAppuiStory);
  $("ecran-story").addEventListener("pointercancel", () => {
    appuiDebut = 0;
    if (storyOuverte && !menuStoryOuvert) {
      reprendreProgression();
    }
  });
  $("ecran-story").addEventListener("pointerleave", () => {
    if (appuiDebut) {
      relacherAppuiStory();
    }
  });

  document.addEventListener("keydown", (evenement) => {
    if (!storyOuverte || storyVuesOuverte) return;
    if (evenement.key === "Escape") {
      evenement.preventDefault();
      if (menuStoryOuvert) {
        masquerMenuStory();
        reprendreProgression();
        $("btn-menu-story").focus({ preventScroll: true });
      } else {
        fermerStoryPleinEcran();
      }
    } else if (evenement.key === "ArrowLeft") {
      evenement.preventDefault();
      storyPrecedente();
    } else if (evenement.key === "ArrowRight") {
      evenement.preventDefault();
      storySuivante();
    }
  });

  // =====================================================================
  // VUES D'UNE STORY (auteur uniquement, via la fonction vues_story)
  // =====================================================================

  // Affiche (ou cache) le bouton « 👁 N » sur mes stories et met son compteur à jour.
  function majBoutonVuesStory(story) {
    const bouton = $("btn-vues-story");
    if (!bouton) return;
    const estMienne = !!(story && story.est_mienne);
    bouton.classList.toggle("cache", !estMienne);
    if (!estMienne) return;
    const nb = Math.max(0, Number(story.nb_vues) || 0);
    $("story-vues-compteur").textContent = String(nb);
    bouton.setAttribute(
      "aria-label",
      nb === 0
        ? "Voir qui a vu cette story (aucune vue)"
        : "Voir qui a vu cette story (" + nb + (nb > 1 ? " vues)" : " vue)")
    );
  }

  // Ferme la liste des vues ; reprend la story si elle était en pause pour ça.
  function fermerVuesStory(rendreFocus) {
    if (!storyVuesOuverte) return;
    storyVuesOuverte = false;
    jetonVuesStory += 1;
    const dialogue = $("story-vues-dialogue");
    if (dialogue) dialogue.classList.add("cache");
    $("story-vues-liste").replaceChildren();
    viderMessage($("story-vues-message"));
    $("story-vues-nombre").textContent = "";
    $("story-vues-vide").classList.add("cache");
    storyVuesStoryId = null;
    const retour = focusAvantVues;
    focusAvantVues = null;
    if (rendreFocus !== false && retour && document.contains(retour) && typeof retour.focus === "function") {
      try {
        retour.focus({ preventScroll: true });
      } catch (erreur) {
        // Rien à faire : le focus reste où il est.
      }
    }
    // La story affichée était en pause pendant la consultation des vues : on la relance.
    if (storyOuverte && !menuStoryOuvert && !reponseStory && !dialogueCreationStory) {
      reprendreProgression();
    }
  }

  // Ouvre la liste des personnes qui ont vu une story (la mienne uniquement).
  async function ouvrirVuesStory(storyId, options) {
    const opts = options || {};
    if (!utilisateurCourant || !storyId) return;
    if (!storyVuesOuverte) {
      storyVuesOuverte = true;
      const actif = document.activeElement;
      focusAvantVues = opts.focusRetour || (actif && actif !== document.body ? actif : null);
      if (storyOuverte) mettreEnPause();
    }
    storyVuesStoryId = storyId;
    const uid = utilisateurCourant.id;
    const jeton = ++jetonVuesStory;
    const dialogue = $("story-vues-dialogue");
    dialogue.classList.remove("cache");
    $("story-vues-liste").replaceChildren();
    $("story-vues-vide").classList.add("cache");
    $("story-vues-nombre").textContent = "";
    afficherMessage($("story-vues-message"), "Chargement des vues…", "");
    const boutonFermer = $("btn-fermer-story-vues");
    if (boutonFermer) boutonFermer.focus({ preventScroll: true });

    try {
      const data = await appelAmis("vues_story", { p_story_id: storyId });
      if (jeton !== jetonVuesStory || !storyVuesOuverte || !utilisateurCourant ||
          utilisateurCourant.id !== uid) return;
      const vues = data && Array.isArray(data.vues) ? data.vues : [];
      const nb = data && typeof data.nb_vues === "number" ? data.nb_vues : vues.length;
      viderMessage($("story-vues-message"));
      $("story-vues-nombre").textContent = nb === 0
        ? "Aucune vue pour l'instant"
        : nb + (nb > 1 ? " personnes ont vu cette story" : " personne a vu cette story");
      // Le compteur de la visionneuse reste juste même si la story est encore à l'écran.
      if (storyOuverte && storyListe[storyIndex] && String(storyListe[storyIndex].id) === String(storyId)) {
        storyListe[storyIndex].nb_vues = nb;
        majBoutonVuesStory(storyListe[storyIndex]);
      }
      if (vues.length === 0) {
        $("story-vues-vide").classList.remove("cache");
        return;
      }
      const liste = $("story-vues-liste");
      vues.forEach((vue) => {
        const ligne = document.createElement("li");
        ligne.className = "story-vues-ligne";
        const avatar = creerAvatarAmis(vue.pseudo || "?", vue.avatar_url || "");
        avatar.classList.add("story-vues-avatar");
        const textes = document.createElement("span");
        textes.className = "story-vues-textes";
        const pseudo = document.createElement("span");
        pseudo.className = "story-vues-pseudo";
        pseudo.textContent = "@" + (vue.pseudo || "?");
        const quand = document.createElement("span");
        quand.className = "story-vues-quand";
        quand.textContent = "Vu le " + (formaterDateHeureFr(vue.vue_le) || "—");
        textes.appendChild(pseudo);
        textes.appendChild(quand);
        ligne.appendChild(avatar);
        ligne.appendChild(textes);
        liste.appendChild(ligne);
      });
    } catch (erreur) {
      if (jeton !== jetonVuesStory || !storyVuesOuverte || !utilisateurCourant ||
          utilisateurCourant.id !== uid) return;
      const texte = erreur && erreur.message ? erreur.message : "";
      if (texte.indexOf("STORY_INTROUVABLE") !== -1) {
        afficherMessage($("story-vues-message"), "Cette story n'est plus disponible.", "erreur");
      } else if (texte.indexOf("NON_CONNECTE") !== -1) {
        afficherMessage($("story-vues-message"), "Ta session a expiré. Reconnecte-toi.", "erreur");
      } else {
        afficherMessage(
          $("story-vues-message"),
          "Impossible de charger les vues. Vérifie ta connexion et réessaie.",
          "erreur"
        );
      }
    }
  }

  $("btn-vues-story").addEventListener("click", () => {
    if (!storyOuverte) return;
    const story = storyListe[storyIndex];
    if (!story || !story.est_mienne) return;
    masquerMenuStory();
    ouvrirVuesStory(story.id, { focusRetour: $("btn-vues-story") });
  });

  $("btn-fermer-story-vues").addEventListener("click", () => fermerVuesStory(true));
  $("story-vues-dialogue").addEventListener("click", (evenement) => {
    if (evenement.target === $("story-vues-dialogue")) fermerVuesStory(true);
  });

  // =====================================================================
  // INSTALLATION DE L'APPLICATION (PWA)
  // =====================================================================
  const CLE_INSTALL_REPORTE = "flamme_install_reportee";
  const DELAI_INSTALL_REPORTE = 24 * 60 * 60 * 1000; // On redemande au bout de 24 h
  const FENETRE_INVITE_INSTALL = 15000;              // Invite seulement à l'entrée dans l'app
  let inviteInstall = null;          // Événement beforeinstallprompt gardé pour le bouton Installer
  let dialogueInstallOuvert = false;
  let focusAvantInstall = null;
  const debutPage = Date.now();

  function applicationInstallee() {
    const modeStandalone = window.matchMedia
      && window.matchMedia("(display-mode: standalone)").matches;
    return !!modeStandalone || window.navigator.standalone === true;
  }

  function estTerminalApple() {
    const agent = navigator.userAgent || "";
    return /iphone|ipad|ipod/i.test(agent)
      || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }

  function installationReportee() {
    try {
      const report = Number(window.localStorage.getItem(CLE_INSTALL_REPORTE) || 0);
      return report > 0 && Date.now() - report < DELAI_INSTALL_REPORTE;
    } catch (erreur) {
      return false;
    }
  }

  function reporterInstallation() {
    try {
      window.localStorage.setItem(CLE_INSTALL_REPORTE, String(Date.now()));
    } catch (erreur) {
      // Stockage indisponible : l'invite reviendra simplement à la prochaine visite.
    }
  }

  function autreDialogueOuvert() {
    return !!document.querySelector(
      ".fl-dialogue-fond:not(.cache), #story-reponse-dialogue:not(.cache), "
      + "#story-visionneuse:not(.cache), #ecran-chat:not(.cache)"
    );
  }

  function ouvrirDialogueInstall() {
    const dialogue = $("install-dialogue");
    if (!dialogue || dialogueInstallOuvert) return;
    const boutonInstaller = $("btn-installer-app");
    const aideIOS = $("install-aide-ios");
    const boutonPlusTard = $("btn-install-plus-tard");
    if (inviteInstall) {
      boutonInstaller.classList.remove("cache");
      aideIOS.classList.add("cache");
      boutonPlusTard.textContent = "Plus tard";
    } else if (estTerminalApple()) {
      boutonInstaller.classList.add("cache");
      aideIOS.classList.remove("cache");
      boutonPlusTard.textContent = "Compris";
    } else {
      return;
    }
    focusAvantInstall = document.activeElement;
    dialogueInstallOuvert = true;
    dialogue.classList.remove("cache");
    document.body.classList.add("install-ouverte");
    (inviteInstall ? boutonInstaller : boutonPlusTard).focus({ preventScroll: true });
  }

  function fermerDialogueInstall(reportee) {
    const dialogue = $("install-dialogue");
    if (!dialogue || !dialogueInstallOuvert) return;
    dialogue.classList.add("cache");
    document.body.classList.remove("install-ouverte");
    dialogueInstallOuvert = false;
    if (reportee) reporterInstallation();
    if (focusAvantInstall && typeof focusAvantInstall.focus === "function") {
      focusAvantInstall.focus({ preventScroll: true });
    }
    focusAvantInstall = null;
  }

  function proposerInstallation() {
    if (applicationInstallee() || dialogueInstallOuvert || installationReportee()) return;
    if (!inviteInstall && !estTerminalApple()) return;
    if (document.body.classList.contains("chargement") || autreDialogueOuvert()) return;
    ouvrirDialogueInstall();
  }

  function proposerInstallationAuDemarrage() {
    if (applicationInstallee() || installationReportee()) return;
    if (inviteInstall || estTerminalApple()) {
      window.setTimeout(proposerInstallation, 700);
    }
  }

  // Chrome / Edge / Android : le navigateur prévient quand l'app peut être installée.
  window.addEventListener("beforeinstallprompt", (evenement) => {
    evenement.preventDefault();
    inviteInstall = evenement;
    const dansLaFenetre = Date.now() - debutPage < FENETRE_INVITE_INSTALL;
    if (dansLaFenetre && !document.body.classList.contains("chargement")) {
      window.setTimeout(proposerInstallation, 350);
    }
  });

  window.addEventListener("appinstalled", () => {
    inviteInstall = null;
    try {
      window.localStorage.removeItem(CLE_INSTALL_REPORTE);
    } catch (erreur) {
      // Rien à nettoyer si le stockage est indisponible.
    }
    fermerDialogueInstall(false);
  });

  $("btn-installer-app").addEventListener("click", () => {
    const evenement = inviteInstall;
    if (!evenement) {
      fermerDialogueInstall(true);
      return;
    }
    inviteInstall = null;
    const bouton = $("btn-installer-app");
    bouton.disabled = true;
    const terminer = (choix) => {
      bouton.disabled = false;
      fermerDialogueInstall(!(choix && choix.outcome === "accepted"));
    };
    try {
      evenement.prompt();
      Promise.resolve(evenement.userChoice).then(terminer).catch(() => terminer(null));
    } catch (erreur) {
      terminer(null);
    }
  });
  $("btn-install-plus-tard").addEventListener("click", () => fermerDialogueInstall(true));
  $("btn-fermer-install-x").addEventListener("click", () => fermerDialogueInstall(true));
  $("install-dialogue").addEventListener("click", (evenement) => {
    if (evenement.target === $("install-dialogue")) fermerDialogueInstall(true);
  });
  document.addEventListener("keydown", (evenement) => {
    if (evenement.key === "Escape" && dialogueInstallOuvert) {
      fermerDialogueInstall(true);
    }
  });

  // Le service worker rend l'app installable et garde une copie de secours hors ligne.
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  // =====================================================================
  // NOTIFICATIONS INTERNES (messages, vocaux, vues de story)
  // =====================================================================

  function notificationsVides() {
    return { non_lues: 0, notifications: [] };
  }

  // Date et heure au format français : "29/12/2026 à 14:35".
  function formaterDateHeureFr(iso) {
    const date = new Date(iso);
    if (isNaN(date.getTime())) return "";
    return deuxChiffres(date.getDate()) + "/" + deuxChiffres(date.getMonth() + 1) + "/" +
      date.getFullYear() + " à " + deuxChiffres(date.getHours()) + ":" + deuxChiffres(date.getMinutes());
  }

  // Texte court "il y a …" pour la liste des notifications.
  function formaterQuandNotification(iso) {
    const date = new Date(iso);
    if (isNaN(date.getTime())) return "";
    const ecart = Math.max(0, Date.now() - date.getTime());
    if (ecart < 60000) return "à l'instant";
    if (ecart < 3600000) return "il y a " + Math.floor(ecart / 60000) + " min";
    if (ecart < 86400000) return "il y a " + Math.floor(ecart / 3600000) + " h";
    return "le " + formaterDateHeureFr(iso);
  }

  function texteNotification(notif) {
    if (!notif) return "";
    const pseudo = "@" + (notif.pseudo || "?");
    if (notif.type === "vocal") return "🎤 " + pseudo + " t'a envoyé un message vocal";
    if (notif.type === "vue_story") return "👁 " + pseudo + " a vu ta story";
    return "💬 " + pseudo + " t'a envoyé un message";
  }

  // Pastille de l'en-tête : nombre de notifications non lues.
  function majBadgeNotifications() {
    const badge = $("notifs-badge");
    const bouton = $("btn-notifications");
    if (!badge || !bouton) return;
    const total = Math.max(0, Number(notifications && notifications.non_lues) || 0);
    if (total > 0) {
      badge.textContent = total > 99 ? "99+" : String(total);
      badge.classList.remove("cache");
      bouton.classList.add("a-des-notifs");
      bouton.setAttribute("aria-label", "Notifications, " + total + (total > 1 ? " non lues" : " non lue"));
    } else {
      badge.textContent = "";
      badge.classList.add("cache");
      bouton.classList.remove("a-des-notifs");
      bouton.setAttribute("aria-label", "Notifications");
    }
  }

  function afficherListeNotifications() {
    const liste = $("notifs-liste");
    const vide = $("notifs-vide");
    if (!liste || !vide) return;
    liste.replaceChildren();
    const elements = notifications && Array.isArray(notifications.notifications)
      ? notifications.notifications
      : [];
    if (!notificationsChargees || elements.length === 0) {
      vide.classList.toggle("cache", !notificationsChargees);
      return;
    }
    vide.classList.add("cache");
    elements.forEach((notif) => {
      const ligne = document.createElement("li");
      ligne.className = "notifs-item";
      const bouton = document.createElement("button");
      bouton.type = "button";
      bouton.className = "notif-ligne notif-" + (notif.type || "message") + (notif.lu ? "" : " non-lue");
      bouton.dataset.notifId = notif.id;
      bouton.dataset.notifType = notif.type || "message";
      const avatar = creerAvatarAmis(notif.pseudo || "?", notif.avatar_url || "");
      avatar.classList.add("notif-avatar");
      const textes = document.createElement("span");
      textes.className = "notif-textes";
      const texte = document.createElement("span");
      texte.className = "notif-texte";
      texte.textContent = texteNotification(notif);
      const quand = document.createElement("span");
      quand.className = "notif-quand";
      quand.textContent = formaterQuandNotification(notif.cree_le);
      textes.appendChild(texte);
      textes.appendChild(quand);
      bouton.appendChild(avatar);
      bouton.appendChild(textes);
      if (!notif.lu) {
        const point = document.createElement("span");
        point.className = "notif-point";
        point.setAttribute("aria-hidden", "true");
        bouton.appendChild(point);
      }
      ligne.appendChild(bouton);
      liste.appendChild(ligne);
    });
  }

  async function chargerNotifications(silencieux) {
    if (!utilisateurCourant) return;
    const uid = utilisateurCourant.id;
    const jeton = ++jetonNotifications;
    try {
      const data = await appelAmis("mes_notifications", { p_limite: 30 });
      if (jeton !== jetonNotifications || !utilisateurCourant || utilisateurCourant.id !== uid) return;
      notifications = {
        non_lues: Math.max(0, Number(data && data.non_lues) || 0),
        notifications: data && Array.isArray(data.notifications) ? data.notifications : []
      };
      notificationsChargees = true;
      majBadgeNotifications();
      if (notifsOuvert) {
        if (notifications.non_lues === 0 && !$("notifs-message").textContent) {
          viderMessage($("notifs-message"));
        }
        afficherListeNotifications();
      }
      // La conversation ouverte est en train d'être lue : ses notifications le sont aussi.
      if (!notifsOuvert && chatActif && chatActif.conversationId && notifications.non_lues > 0 &&
          notifications.notifications.some((n) => !n.lu && n.conversation_id === chatActif.conversationId)) {
        marquerNotificationsLues(chatActif.conversationId);
      }
    } catch (erreur) {
      if (jeton !== jetonNotifications || !utilisateurCourant || utilisateurCourant.id !== uid) return;
      if (notifsOuvert && !silencieux) {
        afficherMessage(
          $("notifs-message"),
          "Impossible de charger les notifications. Vérifie ta connexion et réessaie.",
          "erreur"
        );
        afficherListeNotifications();
      }
    }
  }

  // Marque mes notifications comme lues (toutes, ou celles d'une seule conversation).
  async function marquerNotificationsLues(conversationId) {
    if (!utilisateurCourant) return;
    const uid = utilisateurCourant.id;
    const cible = conversationId || null;
    const elements = notifications && Array.isArray(notifications.notifications)
      ? notifications.notifications
      : [];
    if (cible === null) {
      elements.forEach((n) => { n.lu = true; });
      if (notifications) notifications.non_lues = 0;
    } else {
      let retirees = 0;
      elements.forEach((n) => {
        if (!n.lu && n.conversation_id === cible) {
          n.lu = true;
          retirees += 1;
        }
      });
      if (notifications) notifications.non_lues = Math.max(0, (Number(notifications.non_lues) || 0) - retirees);
    }
    majBadgeNotifications();
    try {
      const { error } = await supabase.rpc("marquer_notifications_lues", { p_conversation_id: cible });
      if (error) throw error;
    } catch (erreur) {
      // Non bloquant : on recharge pour retrouver le bon état.
      if (utilisateurCourant && utilisateurCourant.id === uid) {
        chargerNotifications(true);
      }
    }
  }

  function ouvrirNotifications() {
    if (!utilisateurCourant || notifsOuvert) return;
    notifsOuvert = true;
    const actif = document.activeElement;
    focusAvantNotifs = actif && actif !== document.body ? actif : null;
    viderMessage($("notifs-message"));
    $("notifs-dialogue").classList.remove("cache");
    afficherListeNotifications();
    const boutonFermer = $("btn-fermer-notifs");
    if (boutonFermer) boutonFermer.focus({ preventScroll: true });
    // On récupère la liste fraîche, puis on marque tout comme lu (la pastille disparaît).
    chargerNotifications(false).finally(() => {
      if (!notifsOuvert || !utilisateurCourant) return;
      if (notifications.non_lues > 0 || notifications.notifications.some((n) => !n.lu)) {
        marquerNotificationsLues(null).then(() => {
          if (notifsOuvert) afficherListeNotifications();
        });
      }
    });
  }

  function fermerNotifications(rendreFocus) {
    if (!notifsOuvert) return;
    notifsOuvert = false;
    $("notifs-dialogue").classList.add("cache");
    viderMessage($("notifs-message"));
    $("notifs-liste").replaceChildren();
    const retour = focusAvantNotifs || $("btn-notifications");
    focusAvantNotifs = null;
    if (rendreFocus !== false && retour && document.contains(retour) && typeof retour.focus === "function") {
      try {
        retour.focus({ preventScroll: true });
      } catch (erreur) {
        // Rien à faire : le focus reste où il est.
      }
    }
  }

  function desabonnerNotificationsTempsReel() {
    clearTimeout(minuteurNotificationsTempsReel);
    minuteurNotificationsTempsReel = null;
    if (canalNotifications) {
      try {
        supabase.removeChannel(canalNotifications);
      } catch (erreur) {
        // Le canal est déjà fermé.
      }
      canalNotifications = null;
    }
  }

  function abonnerNotificationsTempsReel() {
    desabonnerNotificationsTempsReel();
    if (!utilisateurCourant) return;
    const uid = utilisateurCourant.id;
    try {
      canalNotifications = supabase
        .channel("notifications-" + uid)
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "notifications", filter: "user_id=eq." + uid },
          () => {
            if (!utilisateurCourant || utilisateurCourant.id !== uid) return;
            clearTimeout(minuteurNotificationsTempsReel);
            minuteurNotificationsTempsReel = setTimeout(() => {
              minuteurNotificationsTempsReel = null;
              if (!utilisateurCourant || utilisateurCourant.id !== uid) return;
              chargerNotifications(true).then(() => {
                if (notifsOuvert && utilisateurCourant && utilisateurCourant.id === uid &&
                    notifications.non_lues > 0) {
                  marquerNotificationsLues(null).then(() => {
                    if (notifsOuvert) afficherListeNotifications();
                  });
                }
              });
            }, 250);
          }
        )
        .subscribe();
    } catch (erreur) {
      canalNotifications = null;
    }
  }

  function reinitialiserNotifications() {
    jetonNotifications += 1;
    desabonnerNotificationsTempsReel();
    if (notifsOuvert) {
      notifsOuvert = false;
      $("notifs-dialogue").classList.add("cache");
      viderMessage($("notifs-message"));
      $("notifs-liste").replaceChildren();
    }
    focusAvantNotifs = null;
    notifications = notificationsVides();
    notificationsChargees = false;
    majBadgeNotifications();
  }

  // Action au clic sur une notification : ouvrir la conversation ou la liste des vues.
  function ouvrirNotification(notif) {
    if (!notif || !utilisateurCourant) return;
    if (notif.type === "vue_story") {
      if (!notif.story_id) return;
      fermerNotifications(false);
      ouvrirVuesStory(notif.story_id, { focusRetour: $("btn-notifications") });
      return;
    }
    fermerNotifications(false);
    if (notif.group_id) {
      ouvrirDiscussionGroupe(notif.group_id);
    } else if (notif.acteur_id) {
      ouvrirDiscussionPrivee(notif.acteur_id);
    }
  }

  // --- Écouteurs des notifications ---
  $("btn-notifications").addEventListener("click", () => {
    if (notifsOuvert) {
      fermerNotifications(true);
    } else {
      ouvrirNotifications();
    }
  });

  $("btn-fermer-notifs").addEventListener("click", () => fermerNotifications(true));

  $("notifs-dialogue").addEventListener("click", (evenement) => {
    if (evenement.target === $("notifs-dialogue")) fermerNotifications(true);
  });

  $("notifs-liste").addEventListener("click", (evenement) => {
    const bouton = evenement.target.closest(".notif-ligne");
    if (!bouton) return;
    const notif = (notifications.notifications || [])
      .find((n) => String(n.id) === String(bouton.dataset.notifId));
    if (notif) ouvrirNotification(notif);
  });

  document.addEventListener("keydown", (evenement) => {
    if (evenement.key !== "Escape") return;
    if (notifsOuvert) {
      evenement.preventDefault();
      fermerNotifications(true);
    } else if (storyVuesOuverte) {
      evenement.preventDefault();
      fermerVuesStory(true);
    }
  });

  // =====================================================================
  // SESSION
  // =====================================================================

  function afficherSession(session) {
    const etaitConnecte = !!(utilisateurCourant && session && session.user &&
      utilisateurCourant.id === session.user.id);
    if (session && session.user) {
      utilisateurCourant = session.user;
      const meta = session.user.user_metadata || {};
      const pseudo = meta.pseudo || (session.user.email || "").split("@")[0];
      $("pseudo-affiche").textContent = pseudo;
      viderMessage($("msg-creer-groupe"));
      viderMessage($("msg-rejoindre"));
      viderMessage($("msg-copier"));
      viderMessage($("msg-flammer"));
      montrerEcran("connecte");
      // Nouveau compte : on repart d'un onglet Amis et d'un onglet Stories vierges,
      // et on écoute le temps réel des amis et des messages.
      if (!etaitConnecte) {
        reinitialiserAmis();
        reinitialiserStories();
        reinitialiserMessagerie();
        reinitialiserNotifications();
        abonnerAmis();
        abonnerMessagesTempsReel();
        abonnerNotificationsTempsReel();
        // La pastille de non-lus de l'onglet Messages est utile depuis n'importe quel onglet.
        chargerConversations(true);
        chargerNotifications(true);
      }
      // Rouvre le dernier onglet utilisé, sinon Messages.
      choisirOnglet(lireOngletMemoire() || ONGLET_DEFAUT);
      chargerGroupe();
      // Profil : premier chargement (ou changement de compte) = on remplit le formulaire.
      chargerProfil(!etaitConnecte);
    } else {
      utilisateurCourant = null;
      groupeActuel = null;
      etatFlamme = null;
      desabonnerFlamme();
      reinitialiserMessagerie();
      reinitialiserNotifications();
      reinitialiserMascotte();
      reinitialiserProfil();
      reinitialiserStories();
      reinitialiserAmis();
      $("pseudo-affiche").textContent = "";
      afficherEtatFlamme();
      oublierOnglet();
      ongletActif = null;
      montrerEcran("connexion");
    }
  }

  // Au chargement : on récupère la session sauvegardée (l'utilisateur reste connecté).
  supabase.auth.getSession()
    .then(({ data }) => {
      afficherSession(data.session);
    })
    .catch(() => {
      montrerEcran("connexion");
    })
    .finally(() => {
      document.body.classList.remove("chargement");
      proposerInstallationAuDemarrage();
    });

  // À chaque changement (connexion, déconnexion, rafraîchissement de session).
  supabase.auth.onAuthStateChange((_evenement, session) => {
    afficherSession(session);
  });
})();
