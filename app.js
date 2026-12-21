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

  const ecrans = {
    accueil: $("ecran-accueil"),
    inscription: $("ecran-inscription"),
    connexion: $("ecran-connexion"),
    connecte: $("ecran-connecte")
  };

  let utilisateurCourant = null;
  let groupeActuel = null;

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

    // Liste des 4 places : membres présents puis places libres.
    const liste = $("liste-membres");
    liste.innerHTML = "";
    for (let i = 0; i < MAX_MEMBRES; i++) {
      const element = document.createElement("li");
      const membre = groupeActuel.membres[i];
      if (membre) {
        element.className = "membre";
        const estMoi = utilisateurCourant && membre.id === utilisateurCourant.id;
        if (estMoi) {
          element.classList.add("moi");
        }
        element.textContent = membre.pseudo + (estMoi ? " (toi)" : "");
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
      montrerEcran("connecte");
      chargerGroupe();
    } else {
      utilisateurCourant = null;
      groupeActuel = null;
      $("pseudo-affiche").textContent = "";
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
