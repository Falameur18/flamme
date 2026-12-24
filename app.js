// Flamme – logique de l'app
// Phase 1 : comptes (inscription, connexion, déconnexion, session conservée).
// Phase 2 : groupes de 4 (créer, code d'invitation, rejoindre, membres).
// Bêta, étape 1 : barre des 4 onglets (Messages, Amis, Flamme, Profil), dernier onglet mémorisé.
// Bêta, étape 2 : profil (avatar, nom affiché, bio, statistiques réelles, confidentialité de base).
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
  let canalMessages = null;
  let messagesGroupe = [];
  let idsMessagesAffiches = new Set();
  let premierChargementMessages = true;
  let profil = null;
  let profilFormulaireModifie = false;
  let envoiAvatarEnCours = false;
  let visibiliteEnCours = false;

  // --- Petits utilitaires d'affichage ---
  function montrerEcran(nom) {
    if (nom !== "connecte") {
      document.body.classList.remove("dans-groupe");
      document.body.classList.remove("profil-ouvert");
    }
    Object.keys(ecrans).forEach((cle) => {
      ecrans[cle].classList.toggle("cache", cle !== nom);
    });
    window.scrollTo(0, 0);
  }

  function afficherMessage(element, texte, type) {
    element.textContent = texte;
    element.className = "message" + (type ? " " + type : "");
  }

  function viderMessage(element) {
    element.textContent = "";
    element.className = "message";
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

  // --- Onglets principaux : Messages, Amis, Flamme, Profil ---
  const ONGLETS = ["messages", "amis", "flamme", "profil"];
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
    // Le thème sombre du profil ne s'applique que sur cet onglet.
    document.body.classList.toggle("profil-ouvert", nom === "profil");
    // Onglet Profil rouvert : on rafraîchit les statistiques réelles
    // (sans toucher au formulaire s'il est déjà chargé).
    if (nom === "profil" && utilisateurCourant && profil) {
      chargerProfil(false);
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
    if (texte.indexOf("NON_CONNECTE") !== -1) return "Ta session a expiré. Reconnecte-toi.";
    return "Oups, un problème est survenu. Vérifie ta connexion et réessaie.";
  }

  // Charge le groupe de l'utilisateur connecté (ou constate qu'il n'en a pas).
  async function chargerGroupe() {
    if (!utilisateurCourant) {
      return;
    }
    desabonnerFlamme();
    desabonnerMessages();
    etatFlamme = null;
    etatMascotte = null;
    reinitialiserMessages();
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
          membres: (groupe.membres || []).map((membre) => ({
            id: membre.id,
            pseudo: membre.pseudo || "?"
          }))
        };
      }
    } catch (erreur) {
      groupeActuel = null;
    }
    afficherGroupe();
    if (groupeActuel) {
      abonnerFlamme(groupeActuel.id);
      abonnerMessages(groupeActuel.id);
      await chargerEtatFlamme();
      await chargerMessages();
    } else {
      etatFlamme = null;
      afficherEtatFlamme();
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
      document.body.classList.remove("dans-groupe");
      fermerChatPlein(false);
      blocSans.classList.remove("cache");
      blocAvec.classList.add("cache");
      // Sans groupe, on emmène directement vers l'onglet Flamme pour en créer ou en rejoindre un.
      if (ongletActif === ONGLET_DEFAUT) {
        choisirOnglet("flamme", false);
      }
      return;
    }

    // La page du groupe tient sur un seul écran (aucun défilement).
    document.body.classList.add("dans-groupe");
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

  // Affiche les 4 places : membres présents (avec leur statut du jour) puis places libres.
  function afficherMembres() {
    // La déconnexion a pu arriver pendant un chargement : plus de groupe à afficher.
    if (!groupeActuel) {
      return;
    }
    const liste = $("liste-membres");
    liste.innerHTML = "";

    // Statuts "a flambé aujourd'hui" fournis par le serveur, associés par pseudo.
    const statuts = {};
    if (etatFlamme && Array.isArray(etatFlamme.membres_etat)) {
      etatFlamme.membres_etat.forEach((membre) => {
        statuts[membre.pseudo] = membre.a_flamme === true;
      });
    }

    for (let i = 0; i < MAX_MEMBRES; i++) {
      const element = document.createElement("li");
      const membre = groupeActuel.membres[i];

      if (membre) {
        element.className = "membre";
        const estMoi = utilisateurCourant && membre.id === utilisateurCourant.id;
        if (estMoi) {
          element.classList.add("moi");
        }

        const pseudo = document.createElement("span");
        pseudo.className = "membre-pseudo";
        pseudo.textContent = membre.pseudo + (estMoi ? " (toi)" : "");
        element.appendChild(pseudo);

        // Le statut n'apparaît que lorsque l'état de la flamme est chargé.
        if (etatFlamme) {
          const aFlamme = statuts[membre.pseudo] === true;
          const badge = document.createElement("span");
          badge.className = "membre-statut" + (aFlamme ? " fait" : "");
          badge.textContent = aFlamme ? "✅" : "⏳";
          badge.title = aFlamme ? "A flambé aujourd'hui" : "N'a pas encore flambé";
          badge.setAttribute("aria-label", badge.title);
          element.appendChild(badge);
        }
      } else {
        element.className = "membre place-libre";
        element.textContent = "Place libre";
      }

      liste.appendChild(element);
    }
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
    if (etatFlamme && etatFlamme.jai_flamme) {
      bouton.disabled = true;
      bouton.textContent = "Déjà flammé aujourd'hui ✅";
    } else {
      bouton.disabled = !etatFlamme;
      bouton.textContent = "Flammer 🔥";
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
    viderMessage(message);

    bouton.disabled = true;
    bouton.textContent = "Flamme...";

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
      chargerMessages();
    }
  });

  setInterval(() => {
    if (utilisateurCourant && groupeActuel) {
      chargerEtatFlamme();
      chargerMessages();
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

    $("mascotte-nom").textContent = m.nom;
    $("mascotte-detail").textContent = detailMascotte(m);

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

  // Écoute les nouveaux messages du groupe en temps réel (Supabase Realtime).
  function abonnerMessages(groupId) {
    desabonnerMessages();
    if (!groupId) {
      return;
    }
    canalMessages = supabase
      .channel("messages-" + groupId)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: "group_id=eq." + groupId },
        () => {
          chargerMessages();
        }
      )
      .subscribe();
  }

  function desabonnerMessages() {
    if (canalMessages) {
      supabase.removeChannel(canalMessages);
      canalMessages = null;
    }
  }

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

  // Traduit les erreurs du chat en messages clairs.
  function messageErreurChat(erreur) {
    const texte = erreur && erreur.message ? erreur.message : "";
    if (texte.indexOf("MESSAGE_VIDE") !== -1) return "Écris un message avant de l'envoyer.";
    if (texte.indexOf("MESSAGE_TROP_LONG") !== -1) return "Message trop long : 500 caractères maximum.";
    if (texte.indexOf("PAS_DE_GROUPE") !== -1) return "Tu dois d'abord rejoindre un groupe.";
    if (texte.indexOf("NON_CONNECTE") !== -1) return "Ta session a expiré. Reconnecte-toi.";
    return "Oups, impossible d'envoyer le message. Vérifie ta connexion et réessaie.";
  }

  // En-tête du chat : nom du groupe, nombre de membres, avatar = mascotte, flamme du jour.
  function majEnteteChat() {
    if (!groupeActuel) {
      return;
    }
    $("chat-nom-groupe").textContent = groupeActuel.nom;
    const nb = groupeActuel.membres.length;
    $("chat-sous-titre").textContent = nb + (nb > 1 ? " membres" : " membre");
    const stade = etatMascotte && etatMascotte.stade ? etatMascotte.stade : 1;
    $("chat-avatar-image").src = IMAGES_MASCOTTE[stade] || IMAGES_MASCOTTE[1];
    const pct = etatFlamme && typeof etatFlamme.pourcentage === "number" ? etatFlamme.pourcentage : 0;
    $("chat-flamme-pct").textContent = String(pct);
    $("chat-flamme-badge").classList.toggle("validee", !!(etatFlamme && etatFlamme.validee));
  }

  // Aperçu du dernier message sur la carte d'accès au chat.
  function majApercuChat() {
    const apercu = $("chat-apercu");
    if (!apercu) {
      return;
    }
    if (messagesGroupe.length === 0) {
      apercu.textContent = "Lance la discussion ! 🔥";
      return;
    }
    const dernier = messagesGroupe[messagesGroupe.length - 1];
    const extrait = String(dernier.contenu || "").replace(/\s+/g, " ").trim();
    apercu.textContent = (dernier.pseudo || "?") + " : " + extrait;
  }

  // Affiche l'état vide ("Lance la discussion !").
  function afficherChatVide() {
    const boite = $("chat-messages");
    boite.innerHTML = "";
    const vide = document.createElement("p");
    vide.className = "chat-vide";
    vide.textContent = "Lance la discussion ! 🔥";
    boite.appendChild(vide);
    majApercuChat();
  }

  // Ouvre / ferme la conversation plein écran.
  function ouvrirChatPlein() {
    if (!groupeActuel) {
      return;
    }
    majEnteteChat();
    $("ecran-chat").classList.remove("cache");
    document.body.classList.add("chat-ouvert");
    afficherMessages(true);
    ajusterHauteurSaisie();
  }

  function fermerChatPlein(rendreFocus) {
    const ecran = $("ecran-chat");
    if (!ecran || ecran.classList.contains("cache")) {
      return;
    }
    ecran.classList.add("cache");
    document.body.classList.remove("chat-ouvert");
    viderMessage($("msg-chat"));
    if (rendreFocus !== false) {
      $("btn-ouvrir-chat").focus();
    }
  }

  // Remet le chat à zéro (déconnexion, changement de groupe).
  function reinitialiserMessages() {
    messagesGroupe = [];
    idsMessagesAffiches = new Set();
    premierChargementMessages = true;
    viderMessage($("msg-chat"));
    $("chat-compteur").textContent = "0/" + MAX_MESSAGE;
    $("chat-compteur").classList.remove("limite");
    afficherChatVide();
  }

  // Charge les 50 derniers messages du groupe auprès du serveur.
  async function chargerMessages() {
    if (!utilisateurCourant || !groupeActuel) {
      return;
    }
    try {
      const { data, error } = await supabase.rpc("derniers_messages", { p_limite: 50 });
      if (error) {
        throw error;
      }
      messagesGroupe = Array.isArray(data) ? data : [];
    } catch (erreur) {
      // En cas de souci réseau, on garde les messages déjà affichés.
      return;
    }
    // Déconnecté pendant l'attente : on n'affiche pas les messages.
    if (!utilisateurCourant || !groupeActuel) {
      return;
    }
    // Au premier chargement on descend tout en bas ; ensuite seulement si on y est déjà.
    afficherMessages(premierChargementMessages);
  }

  // Construit les bulles (texte simple : aucun code exécuté).
  function afficherMessages(forceBas) {
    const boite = $("chat-messages");
    const etaitEnBas = boite.scrollHeight - boite.scrollTop - boite.clientHeight < 60;

    if (messagesGroupe.length === 0) {
      afficherChatVide();
      idsMessagesAffiches = new Set();
      premierChargementMessages = false;
      return;
    }

    boite.innerHTML = "";
    const nouveauxIds = new Set();
    let precedent = null;
    let dernierJour = "";

    messagesGroupe.forEach((message) => {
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
          avatar.textContent = initialePseudo(message.pseudo);
          avatar.style.background = couleurPseudo(message.pseudo);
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

      const bulle = document.createElement("p");
      bulle.className = "chat-bulle";

      const texte = document.createElement("span");
      texte.className = "chat-texte";
      texte.textContent = message.contenu;
      bulle.appendChild(texte);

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
    majApercuChat();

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

  $("btn-ouvrir-chat").addEventListener("click", ouvrirChatPlein);
  $("btn-fermer-chat").addEventListener("click", fermerChatPlein);

  // --- Envoyer un message (bouton uniquement : Entrée fait un retour à la ligne) ---
  $("form-chat").addEventListener("submit", async (evenement) => {
    evenement.preventDefault();
    if (!utilisateurCourant || !groupeActuel) {
      return;
    }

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

    bouton.disabled = true;
    bouton.setAttribute("aria-busy", "true");
    try {
      const { data, error } = await supabase.rpc("envoyer_message", { p_contenu: texte });
      if (error) {
        afficherMessage(message, messageErreurChat(error), "erreur");
        return;
      }
      champ.value = "";
      majCompteurChat();
      ajusterHauteurSaisie();
      // Ajoute le message tout de suite, sans attendre le temps réel.
      if (data && !messagesGroupe.some((m) => String(m.id) === String(data.id))) {
        messagesGroupe.push(data);
      }
      afficherMessages(true);
      champ.focus();
    } catch (erreur) {
      afficherMessage(message, "Oups, impossible d'envoyer le message. Vérifie ta connexion et réessaie.", "erreur");
    } finally {
      bouton.disabled = false;
      bouton.removeAttribute("aria-busy");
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
      desabonnerMessages();
      fermerChatPlein(false);
      reinitialiserMessages();
      $("chat-saisie").value = "";
      $("chat-saisie").style.height = "";
      $("chat-saisie").style.overflowY = "";
      majCompteurChat();
      reinitialiserMascotte();
      reinitialiserProfil();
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
    });

  // À chaque changement (connexion, déconnexion, rafraîchissement de session).
  supabase.auth.onAuthStateChange((_evenement, session) => {
    afficherSession(session);
  });
})();
