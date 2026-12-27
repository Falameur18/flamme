-- Flamme – bêta, étape 6 : nettoyage automatique toutes les 24 h
-- 1. La fonction Edge « nettoyage-24h » supprime réellement les stories expirées
--    (+ leurs photos dans le bucket avatars) et les messages expirés.
-- 2. pg_cron l'appelle toutes les 10 minutes via pg_net.

-- Droits nécessaires à la fonction Edge (service_role), qui utilise l'API Storage.
grant usage on schema public to service_role;
grant select, delete on table public.stories to service_role;
grant select, delete on table public.story_views to service_role;
grant select, delete on table public.messages to service_role;

-- L'ancienne contrainte existait déjà (messages_contenu_longueur).
alter table public.messages drop constraint if exists messages_contenu_valide;

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'flamme-nettoyage-24h',
  '*/10 * * * *',
  $$select net.http_post(
    url := 'https://eluxsmirirmqehhkrxvh.supabase.co/functions/v1/nettoyage-24h',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb
  )$$
);
