// Flamme – logique des comptes (Phase 1)
// Inscription, connexion, déconnexion et session conservée au rechargement.
(function () {
  "use strict";

  // --- Configuration ---
  const { SUPABASE_URL, SUPABASE_KEY } = window.FLAMME_CONFIG;
  const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

  // Supabase Auth fonctionne avec un email : on en fabrique un à partir du pseudo.
  // Exemple : "Falameur18" -> "falameur18@flamme.app" (invisible pour l'utilisateur).
  const DOMAINE_EMAIL = "flamme.app";
  const REGEX_PSEUDO = /^[A-Za-z0-9_]{3,20}$/;

  const $ = (id) => document.getElementById(id);

  const ecrans = {
    accueil: $("ecran-accueil"),
    inscription: $("ecran-inscription"),
    connexion: $("ecran-connexion"),
    connecte: $("ecran-connecte")
  };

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

  // --- Affichage selon la session ---
  function afficherSession(session) {
    if (session && session.user) {
      const meta = session.user.user_metadata || {};
      const pseudo = meta.pseudo || (session.user.email || "").split("@")[0];
      $("pseudo-affiche").textContent = pseudo;
      montrerEcran("connecte");
    } else {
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
