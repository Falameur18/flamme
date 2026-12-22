// Flamme – logique de l'app
// Phase 1 : comptes (inscription, connexion, déconnexion, session conservée).
// Phase 2 : groupes de 4 (créer, code d'invitation, rejoindre, membres).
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

  const ecrans = {
    accueil: $("ecran-accueil"),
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

  // --- Petits utilitaires d'affichage ---
  function montrerEcran(nom) {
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
  $("btn-voir-inscription").addEventListener("click", () => {
    viderMessage($("msg-inscription"));
    montrerEcran("inscription");
  });

  $("btn-voir-connexion").addEventListener("click", () => {
    viderMessage($("msg-connexion"));
    montrerEcran("connexion");
  });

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
      // onAuthStateChange repasse sur l'accueil.
    } catch (erreur) {
      // Même en cas de souci réseau, on revient à l'accueil.
      montrerEcran("accueil");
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
      const { data: membres, error: erreurMembres } = await supabase
        .from("group_members")
        .select("user_id, joined_at, profiles(pseudo)")
        .order("joined_at", { ascending: true });

      if (erreurMembres) {
        throw erreurMembres;
      }

      if (!membres || membres.length === 0) {
        groupeActuel = null;
      } else {
        const { data: groupe, error: erreurGroupe } = await supabase
          .from("groups")
          .select("id, name, invite_code")
          .maybeSingle();

        if (erreurGroupe) {
          throw erreurGroupe;
        }

        if (!groupe) {
          groupeActuel = null;
        } else {
          groupeActuel = {
            id: groupe.id,
            nom: groupe.name,
            code: groupe.invite_code,
            membres: membres.map((membre) => ({
              id: membre.user_id,
              pseudo: membre.profiles && membre.profiles.pseudo ? membre.profiles.pseudo : "?"
            }))
          };
        }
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
  }

  // Affiche soit les formulaires (pas de groupe), soit la carte du groupe.
  function afficherGroupe() {
    const blocSans = $("bloc-sans-groupe");
    const blocAvec = $("bloc-groupe");

    if (!groupeActuel) {
      blocSans.classList.remove("cache");
      blocAvec.classList.add("cache");
      return;
    }

    blocSans.classList.add("cache");
    blocAvec.classList.remove("cache");

    $("groupe-nom-affiche").textContent = groupeActuel.nom;
    $("groupe-code-affiche").textContent = groupeActuel.code;
    $("groupe-nb").textContent = String(groupeActuel.membres.length);
    viderMessage($("msg-copier"));

    afficherMembres();
  }

  // Affiche les 4 places : membres présents (avec leur statut du jour) puis places libres.
  function afficherMembres() {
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
      afficherMessage(message, "Code copié !", "succes");
    } catch (erreur) {
      afficherMessage(message, "Copie impossible ici : note le code à la main.", "erreur");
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
        afficherMessage(message, messageErreurFlamme(error), "erreur");
        await chargerEtatFlamme();
        return;
      }
      etatFlamme = data;
      afficherEtatFlamme();
      afficherMembres();
      afficherMessage(message, "Bien joué, tu as flambé ! 🔥", "succes");
    } catch (erreur) {
      afficherMessage(message, "Oups, un problème est survenu. Vérifie ta connexion et réessaie.", "erreur");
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
    if (evenement.key === "Escape" && animationMascotteEnCours) {
      fermerAnimationMascotte();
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

  // Date lisible : "22/12 à 14:35" (heure du téléphone / PC).
  function formaterHeureMessage(iso) {
    const date = new Date(iso);
    if (isNaN(date.getTime())) {
      return "";
    }
    const deux = (n) => String(n).padStart(2, "0");
    return deux(date.getDate()) + "/" + deux(date.getMonth() + 1) + " à " +
      deux(date.getHours()) + ":" + deux(date.getMinutes());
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

  // Affiche l'état vide ("Lance la discussion !").
  function afficherChatVide() {
    const boite = $("chat-messages");
    boite.innerHTML = "";
    const vide = document.createElement("p");
    vide.className = "chat-vide";
    vide.textContent = "Lance la discussion ! 🔥";
    boite.appendChild(vide);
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

    messagesGroupe.forEach((message) => {
      const id = String(message.id);
      const estMoi = utilisateurCourant && message.auteur_id === utilisateurCourant.id;
      nouveauxIds.add(id);

      const element = document.createElement("div");
      element.className = "chat-message " + (estMoi ? "moi" : "autre");
      if (!premierChargementMessages && !idsMessagesAffiches.has(id)) {
        element.classList.add("nouveau");
      }

      if (!estMoi) {
        const auteur = document.createElement("p");
        auteur.className = "chat-auteur";
        auteur.textContent = message.pseudo || "?";
        element.appendChild(auteur);
      }

      const bulle = document.createElement("p");
      bulle.className = "chat-bulle";
      bulle.textContent = message.contenu;
      element.appendChild(bulle);

      const heure = document.createElement("span");
      heure.className = "chat-heure";
      heure.textContent = formaterHeureMessage(message.envoye_le);
      element.appendChild(heure);

      boite.appendChild(element);
    });

    idsMessagesAffiches = nouveauxIds;
    premierChargementMessages = false;

    if (forceBas || etaitEnBas) {
      boite.scrollTop = boite.scrollHeight;
    }
  }

  // Met à jour le compteur de caractères sous la zone de saisie.
  function majCompteurChat() {
    const longueur = [...$("chat-saisie").value].length;
    $("chat-compteur").textContent = longueur + "/" + MAX_MESSAGE;
    $("chat-compteur").classList.toggle("limite", longueur >= MAX_MESSAGE);
  }

  $("chat-saisie").addEventListener("input", majCompteurChat);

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

    activerBouton(bouton, false, "Envoi...");
    try {
      const { data, error } = await supabase.rpc("envoyer_message", { p_contenu: texte });
      if (error) {
        afficherMessage(message, messageErreurChat(error), "erreur");
        return;
      }
      champ.value = "";
      majCompteurChat();
      // Ajoute le message tout de suite, sans attendre le temps réel.
      if (data && !messagesGroupe.some((m) => String(m.id) === String(data.id))) {
        messagesGroupe.push(data);
      }
      afficherMessages(true);
      champ.focus();
    } catch (erreur) {
      afficherMessage(message, "Oups, impossible d'envoyer le message. Vérifie ta connexion et réessaie.", "erreur");
    } finally {
      activerBouton(bouton, true);
    }
  });

  // =====================================================================
  // SESSION
  // =====================================================================

  function afficherSession(session) {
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
      chargerGroupe();
    } else {
      utilisateurCourant = null;
      groupeActuel = null;
      etatFlamme = null;
      desabonnerFlamme();
      desabonnerMessages();
      reinitialiserMessages();
      $("chat-saisie").value = "";
      majCompteurChat();
      reinitialiserMascotte();
      $("pseudo-affiche").textContent = "";
      afficherEtatFlamme();
      montrerEcran("accueil");
    }
  }

  // Au chargement : on récupère la session sauvegardée (l'utilisateur reste connecté).
  supabase.auth.getSession()
    .then(({ data }) => {
      afficherSession(data.session);
    })
    .catch(() => {
      montrerEcran("accueil");
    })
    .finally(() => {
      document.body.classList.remove("chargement");
    });

  // À chaque changement (connexion, déconnexion, rafraîchissement de session).
  supabase.auth.onAuthStateChange((_evenement, session) => {
    afficherSession(session);
  });
})();
