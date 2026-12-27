// Flamme – nettoyage automatique toutes les 24 h (appelé par pg_cron via pg_net).
// Supprime réellement :
//  - les stories expirées et leurs photos stockées dans le bucket "avatars" ;
//  - les messages expirés (privés + Groupe Flamme).
// La clé service_role est fournie automatiquement par l'environnement Supabase
// (jamais écrite dans le code).

import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "avatars";

// Extrait le chemin du fichier photo d'une story à partir de son URL publique.
// Refuse tout ce qui n'est pas rangé dans un dossier « stories ».
function cheminFichierStory(mediaUrl: string | null): string | null {
  if (!mediaUrl) return null;
  const sansParametres = String(mediaUrl).split("?")[0].split("#")[0];
  const marqueur = "/avatars/";
  const position = sansParametres.indexOf(marqueur);
  if (position === -1) return null;
  let chemin = sansParametres.slice(position + marqueur.length);
  try {
    chemin = decodeURIComponent(chemin);
  } catch (_erreur) {
    return null;
  }
  if (chemin.charAt(0) === "/" || chemin.indexOf("/stories/") === -1) return null;
  return chemin;
}

Deno.serve(async () => {
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const cle = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !cle) {
      return new Response(JSON.stringify({ ok: false, erreur: "CONFIGURATION_MANQUANTE" }), {
        status: 500,
        headers: { "Content-Type": "application/json" }
      });
    }

    const supabase = createClient(url, cle, { auth: { persistSession: false } });
    const maintenant = new Date().toISOString();

    // 1. Stories expirées : on retire d'abord les fichiers, puis les lignes.
    const { data: stories, error: erreurStories } = await supabase
      .from("stories")
      .select("id, media_url")
      .lte("expire_at", maintenant)
      .limit(200);
    if (erreurStories) throw erreurStories;

    let fichiersSupprimes = 0;
    let storiesSupprimees = 0;
    const idsSupprimes: string[] = [];

    for (const story of stories || []) {
      const chemin = cheminFichierStory(story.media_url);
      if (chemin) {
        const { error: erreurFichier } = await supabase.storage.from(BUCKET).remove([chemin]);
        if (erreurFichier) {
          // On garde la story pour réessayer au prochain passage (le fichier ne doit pas devenir orphelin).
          continue;
        }
        fichiersSupprimes += 1;
      }
      idsSupprimes.push(story.id);
    }

    if (idsSupprimes.length > 0) {
      const { error: erreurVues } = await supabase
        .from("story_views")
        .delete()
        .in("story_id", idsSupprimes);
      if (erreurVues) throw erreurVues;

      const { error: erreurSuppression } = await supabase
        .from("stories")
        .delete()
        .in("id", idsSupprimes);
      if (erreurSuppression) throw erreurSuppression;
      storiesSupprimees = idsSupprimes.length;
    }

    // 2. Messages expirés (tous types de conversations).
    const { error: erreurMessages, count: messagesSupprimes } = await supabase
      .from("messages")
      .delete({ count: "exact" })
      .lte("expire_at", maintenant);
    if (erreurMessages) throw erreurMessages;

    return new Response(
      JSON.stringify({
        ok: true,
        stories_supprimees: storiesSupprimees,
        fichiers_supprimes: fichiersSupprimes,
        messages_supprimes: messagesSupprimes || 0
      }),
      { headers: { "Content-Type": "application/json" } }
    );
  } catch (erreur) {
    let message: string;
    if (erreur instanceof Error) {
      message = erreur.message;
    } else if (erreur && typeof erreur === "object") {
      const e = erreur as { message?: string; error?: string; statusCode?: string | number };
      message = e.message || e.error || JSON.stringify(erreur);
    } else {
      message = String(erreur);
    }
    return new Response(JSON.stringify({ ok: false, erreur: message }), {
      status: 500,
      headers: { "Content-Type": "application/json" }
    });
  }
});
