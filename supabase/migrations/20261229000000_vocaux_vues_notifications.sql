-- Flamme – ajouts : messages vocaux, liste des vues d'une story, notifications internes
-- Tout est additif : aucune donnée existante n'est supprimée.
-- 1. Messages vocaux : colonnes type / media_url / duree_sec + bucket "vocaux" + fonctions d'envoi.
-- 2. Vues d'une story : fonction vues_story(story_id) réservée à l'auteur.
-- 3. Notifications internes : table notifications (RLS), déclencheurs, fonctions et temps réel.

-- =====================================================================
-- 1. MESSAGES VOCAUX
-- =====================================================================

alter table public.messages add column if not exists type text not null default 'texte';
alter table public.messages add column if not exists media_url text;
alter table public.messages add column if not exists duree_sec integer;

alter table public.messages drop constraint if exists messages_type_valide;
alter table public.messages add constraint messages_type_valide check (type in ('texte', 'vocal'));

-- Un message vocal n'a pas de texte : seul le média et la durée comptent (1 à 60 secondes).
alter table public.messages drop constraint if exists messages_contenu_longueur;
alter table public.messages add constraint messages_contenu_longueur check (
  (type = 'texte' and char_length(contenu) >= 1 and char_length(contenu) <= 500)
  or (type = 'vocal' and char_length(contenu) = 0 and media_url is not null and duree_sec between 1 and 60)
);

-- Bucket dédié aux vocaux (2 Mo max, 60 s max côté application).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'vocaux',
  'vocaux',
  true,
  2097152,
  array['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/x-m4a', 'audio/wav', 'audio/aac']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists vocaux_ajout_propre on storage.objects;
create policy vocaux_ajout_propre on storage.objects
  for insert to authenticated
  with check (bucket_id = 'vocaux' and (storage.foldername(name))[1] = (auth.uid())::text);

drop policy if exists vocaux_lecture on storage.objects;
create policy vocaux_lecture on storage.objects
  for select to authenticated
  using (bucket_id = 'vocaux');

drop policy if exists vocaux_suppr_propre on storage.objects;
create policy vocaux_suppr_propre on storage.objects
  for delete to authenticated
  using (bucket_id = 'vocaux' and (storage.foldername(name))[1] = (auth.uid())::text);

-- Le JSON d'un message expose maintenant son type (texte ou vocal), son média et sa durée.
create or replace function public.message_json(m messages)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  select jsonb_build_object(
    'id', m.id,
    'conversation_id', m.conversation_id,
    'auteur_id', m.user_id,
    'pseudo', coalesce(p.pseudo, '?'),
    'avatar_url', p.avatar_url,
    'contenu', m.contenu,
    'envoye_le', m.created_at,
    'expire_le', m.expire_at,
    'repond_a_id', m.repond_a_id,
    'repond_a_pseudo', m.repond_a_pseudo,
    'repond_a_extrait', m.repond_a_extrait,
    'reponse_story', m.reponse_story,
    'type', m.type,
    'media_url', m.media_url,
    'duree_sec', m.duree_sec
  )
  from (select 1) as x
  left join public.profiles p on p.id = m.user_id;
$function$;

-- Insère un vocal dans une conversation (fonction interne, non appelable directement par le client).
create or replace function public.inserer_vocal(
  p_conversation_id uuid,
  p_user_id uuid,
  p_media_url text,
  p_duree integer,
  p_repond_a_id bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_url text := btrim(coalesce(p_media_url, ''));
  v_conversation public.conversations;
  v_cible public.messages;
  v_cible_pseudo text;
  v_id bigint;
  v_message public.messages;
begin
  if v_url = '' then
    raise exception 'VOCAL_VIDE';
  end if;
  if p_duree is null or p_duree < 1 or p_duree > 60 then
    raise exception 'VOCAL_DUREE_INVALIDE';
  end if;
  -- Le fichier audio doit être rangé dans le dossier personnel de l'expéditeur.
  if position('/vocaux/' || p_user_id::text || '/messages/' in v_url) = 0 then
    raise exception 'VOCAL_INVALIDE';
  end if;

  select * into v_conversation from public.conversations c where c.id = p_conversation_id;
  if not found then
    raise exception 'CONVERSATION_INTROUVABLE';
  end if;

  if p_repond_a_id is not null then
    select * into v_cible
    from public.messages m
    where m.id = p_repond_a_id
      and m.conversation_id = p_conversation_id
      and m.expire_at > now();
    if not found then
      raise exception 'MESSAGE_CIBLE_INTROUVABLE';
    end if;
    select p.pseudo into v_cible_pseudo from public.profiles p where p.id = v_cible.user_id;
  end if;

  insert into public.messages (
    conversation_id, group_id, user_id, contenu, type, media_url, duree_sec,
    repond_a_id, repond_a_pseudo, repond_a_extrait, reponse_story
  )
  values (
    p_conversation_id,
    v_conversation.group_id,
    p_user_id,
    '',
    'vocal',
    v_url,
    p_duree,
    case when v_cible.id is not null then v_cible.id end,
    case when v_cible.id is not null then coalesce(v_cible_pseudo, '?') end,
    case when v_cible.id is not null then
      case when v_cible.type = 'vocal' then '🎤 Message vocal' else left(v_cible.contenu, 120) end
    end,
    false
  )
  returning id into v_id;

  insert into public.conversation_reads (conversation_id, user_id, last_read_at)
  values (p_conversation_id, p_user_id, now())
  on conflict (conversation_id, user_id)
  do update set last_read_at = greatest(public.conversation_reads.last_read_at, excluded.last_read_at);

  select * into v_message from public.messages m where m.id = v_id;
  return public.message_json(v_message);
end;
$function$;

revoke all on function public.inserer_vocal(uuid, uuid, text, integer, bigint) from public, anon, authenticated;

-- Insère un message texte (citation d'un vocal possible : extrait = « 🎤 Message vocal »).
create or replace function public.inserer_message(
  p_conversation_id uuid,
  p_user_id uuid,
  p_contenu text,
  p_repond_a_id bigint default null,
  p_reponse_story boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_texte text := public.normaliser_message(p_contenu);
  v_conversation public.conversations;
  v_cible public.messages;
  v_cible_pseudo text;
  v_id bigint;
  v_message public.messages;
begin
  select * into v_conversation from public.conversations c where c.id = p_conversation_id;
  if not found then
    raise exception 'CONVERSATION_INTROUVABLE';
  end if;

  if p_repond_a_id is not null then
    select * into v_cible
    from public.messages m
    where m.id = p_repond_a_id
      and m.conversation_id = p_conversation_id
      and m.expire_at > now();
    if not found then
      raise exception 'MESSAGE_CIBLE_INTROUVABLE';
    end if;
    select p.pseudo into v_cible_pseudo from public.profiles p where p.id = v_cible.user_id;
  end if;

  insert into public.messages (
    conversation_id, group_id, user_id, contenu,
    repond_a_id, repond_a_pseudo, repond_a_extrait, reponse_story
  )
  values (
    p_conversation_id,
    v_conversation.group_id,
    p_user_id,
    v_texte,
    case when v_cible.id is not null then v_cible.id end,
    case when v_cible.id is not null then coalesce(v_cible_pseudo, '?') end,
    case when v_cible.id is not null then
      case when v_cible.type = 'vocal' then '🎤 Message vocal' else left(v_cible.contenu, 120) end
    end,
    coalesce(p_reponse_story, false)
  )
  returning id into v_id;

  insert into public.conversation_reads (conversation_id, user_id, last_read_at)
  values (p_conversation_id, p_user_id, now())
  on conflict (conversation_id, user_id)
  do update set last_read_at = greatest(public.conversation_reads.last_read_at, excluded.last_read_at);

  select * into v_message from public.messages m where m.id = v_id;
  return public.message_json(v_message);
end;
$function$;

create or replace function public.envoyer_vocal_prive(
  p_destinataire_id uuid,
  p_media_url text,
  p_duree integer,
  p_repond_a_id bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_conversation uuid;
begin
  if v_uid is null then
    raise exception 'NON_CONNECTE';
  end if;
  if p_destinataire_id is null then
    raise exception 'AMI_INTROUVABLE';
  end if;
  if p_destinataire_id = v_uid then
    raise exception 'SOI_MEME';
  end if;
  if not public.sont_amis(v_uid, p_destinataire_id) then
    raise exception 'PAS_AMIS';
  end if;
  if public.est_bloque_entre(v_uid, p_destinataire_id) then
    raise exception 'BLOQUAGE';
  end if;

  v_conversation := public.conversation_privee_avec(p_destinataire_id);
  return public.inserer_vocal(v_conversation, v_uid, p_media_url, p_duree, p_repond_a_id);
end;
$function$;

create or replace function public.envoyer_vocal_groupe(
  p_media_url text,
  p_duree integer,
  p_repond_a_id bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_group uuid;
  v_conversation uuid;
begin
  if v_uid is null then
    raise exception 'NON_CONNECTE';
  end if;

  select gm.group_id into v_group
  from public.group_members gm
  where gm.user_id = v_uid
  limit 1;
  if v_group is null then
    raise exception 'PAS_DE_GROUPE';
  end if;

  select c.id into v_conversation
  from public.conversations c
  where c.type = 'groupe' and c.group_id = v_group;
  if v_conversation is null then
    insert into public.conversations (type, group_id)
    values ('groupe', v_group)
    on conflict (group_id) do update set group_id = excluded.group_id
    returning id into v_conversation;
  end if;

  return public.inserer_vocal(v_conversation, v_uid, p_media_url, p_duree, p_repond_a_id);
end;
$function$;

revoke all on function public.envoyer_vocal_prive(uuid, text, integer, bigint) from public, anon;
grant execute on function public.envoyer_vocal_prive(uuid, text, integer, bigint) to authenticated;
revoke all on function public.envoyer_vocal_groupe(text, integer, bigint) from public, anon;
grant execute on function public.envoyer_vocal_groupe(text, integer, bigint) to authenticated;

-- Liste des conversations : expose aussi le type et la durée du dernier message (aperçu vocal).
create or replace function public.mes_conversations()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_discussions jsonb;
  v_groupes jsonb;
begin
  if v_uid is null then
    raise exception 'NON_CONNECTE';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'ami_id', d.ami_id,
        'conversation_id', d.conversation_id,
        'pseudo', d.pseudo,
        'avatar_url', d.avatar_url,
        'non_lus', d.non_lus,
        'dernier_message', case when d.dernier_id is null then null else jsonb_build_object(
          'id', d.dernier_id,
          'auteur_id', d.dernier_user_id,
          'pseudo', d.dernier_pseudo,
          'contenu', d.dernier_contenu,
          'envoye_le', d.dernier_envoye_le,
          'reponse_story', d.dernier_reponse_story,
          'repond_a_pseudo', d.dernier_repond_pseudo,
          'repond_a_extrait', d.dernier_repond_extrait,
          'type', d.dernier_type,
          'duree_sec', d.dernier_duree
        ) end
      )
      order by d.dernier_envoye_le desc nulls last, lower(d.pseudo)
    ),
    '[]'::jsonb
  )
  into v_discussions
  from (
    select
      p.id as ami_id,
      p.pseudo,
      p.avatar_url,
      c.id as conversation_id,
      (
        select count(*)::int
        from public.messages m
        where m.conversation_id = c.id
          and m.user_id <> v_uid
          and m.expire_at > now()
          and m.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)
      ) as non_lus,
      dm.id as dernier_id,
      dm.user_id as dernier_user_id,
      dp.pseudo as dernier_pseudo,
      dm.contenu as dernier_contenu,
      dm.created_at as dernier_envoye_le,
      dm.reponse_story as dernier_reponse_story,
      dm.repond_a_pseudo as dernier_repond_pseudo,
      dm.repond_a_extrait as dernier_repond_extrait,
      dm.type as dernier_type,
      dm.duree_sec as dernier_duree
    from public.friendships f
    join public.profiles p
      on p.id = case when f.demandeur_id = v_uid then f.destinataire_id else f.demandeur_id end
    left join public.conversations c
      on c.type = 'prive'
      and c.user_a = least(v_uid, p.id)
      and c.user_b = greatest(v_uid, p.id)
    left join public.conversation_reads r
      on r.conversation_id = c.id and r.user_id = v_uid
    left join lateral (
      select m.*
      from public.messages m
      where m.conversation_id = c.id and m.expire_at > now()
      order by m.created_at desc, m.id desc
      limit 1
    ) dm on true
    left join public.profiles dp on dp.id = dm.user_id
    where f.statut = 'acceptee'
      and (f.demandeur_id = v_uid or f.destinataire_id = v_uid)
      and not public.est_bloque_entre(v_uid, p.id)
  ) d;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'group_id', g.id,
        'conversation_id', c.id,
        'nom', g.name,
        'nb_membres', (
          select count(*)::int from public.group_members gm2 where gm2.group_id = g.id
        ),
        'non_lus', (
          select count(*)::int
          from public.messages m
          where m.conversation_id = c.id
            and m.user_id <> v_uid
            and m.expire_at > now()
            and m.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)
        ),
        'dernier_message', case when dm.id is null then null else jsonb_build_object(
          'id', dm.id,
          'auteur_id', dm.user_id,
          'pseudo', dp.pseudo,
          'contenu', dm.contenu,
          'envoye_le', dm.created_at,
          'reponse_story', dm.reponse_story,
          'repond_a_pseudo', dm.repond_a_pseudo,
          'repond_a_extrait', dm.repond_a_extrait,
          'type', dm.type,
          'duree_sec', dm.duree_sec
        ) end
      )
      order by g.created_at
    ),
    '[]'::jsonb
  )
  into v_groupes
  from public.group_members gm
  join public.groups g on g.id = gm.group_id
  join public.conversations c on c.group_id = g.id and c.type = 'groupe'
  left join public.conversation_reads r
    on r.conversation_id = c.id and r.user_id = v_uid
  left join lateral (
    select m.*
    from public.messages m
    where m.conversation_id = c.id and m.expire_at > now()
    order by m.created_at desc, m.id desc
    limit 1
  ) dm on true
  left join public.profiles dp on dp.id = dm.user_id
  where gm.user_id = v_uid;

  return jsonb_build_object('discussions', v_discussions, 'groupes', v_groupes);
end;
$function$;

-- =====================================================================
-- 2. VUES D'UNE STORY (auteur uniquement)
-- =====================================================================

create or replace function public.vues_story(p_story_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_auteur uuid;
  v_vues jsonb;
begin
  if v_uid is null then
    raise exception 'NON_CONNECTE';
  end if;

  select s.auteur_id into v_auteur
  from public.stories s
  where s.id = p_story_id and s.expire_at > now();
  if v_auteur is null or v_auteur <> v_uid then
    raise exception 'STORY_INTROUVABLE';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'spectateur_id', sv.spectateur_id,
      'pseudo', p.pseudo,
      'avatar_url', p.avatar_url,
      'vue_le', sv.created_at
    ) order by sv.created_at desc
  ), '[]'::jsonb)
  into v_vues
  from public.story_views sv
  join public.profiles p on p.id = sv.spectateur_id
  where sv.story_id = p_story_id;

  return jsonb_build_object(
    'story_id', p_story_id,
    'nb_vues', jsonb_array_length(v_vues),
    'vues', v_vues
  );
end;
$function$;

revoke all on function public.vues_story(uuid) from public, anon;
grant execute on function public.vues_story(uuid) to authenticated;

-- =====================================================================
-- 3. NOTIFICATIONS INTERNES
-- =====================================================================

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('message', 'vocal', 'vue_story')),
  acteur_id uuid references auth.users(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete cascade,
  group_id uuid,
  story_id uuid references public.stories(id) on delete cascade,
  message_id bigint,
  lu boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);
create index if not exists notifications_user_non_lues_idx
  on public.notifications (user_id) where lu = false;

alter table public.notifications enable row level security;

drop policy if exists notifications_select_propre on public.notifications;
create policy notifications_select_propre on public.notifications
  for select to authenticated
  using (auth.uid() = user_id);

revoke all on table public.notifications from public, anon, authenticated;
grant select on table public.notifications to authenticated;
grant all on table public.notifications to service_role;

-- Un nouveau message (texte ou vocal) prévient tous les autres membres de la conversation.
create or replace function public.notifier_nouveau_message()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_type_notif text := case when new.type = 'vocal' then 'vocal' else 'message' end;
  v_type_conv text;
  v_user_a uuid;
  v_user_b uuid;
begin
  select c.type, c.user_a, c.user_b into v_type_conv, v_user_a, v_user_b
  from public.conversations c
  where c.id = new.conversation_id;

  if v_type_conv = 'prive' then
    insert into public.notifications (user_id, type, acteur_id, conversation_id, message_id)
    select case when v_user_a = new.user_id then v_user_b else v_user_a end,
           v_type_notif, new.user_id, new.conversation_id, new.id
    where case when v_user_a = new.user_id then v_user_b else v_user_a end is not null
      and case when v_user_a = new.user_id then v_user_b else v_user_a end <> new.user_id;
  elsif new.group_id is not null then
    insert into public.notifications (user_id, type, acteur_id, conversation_id, group_id, message_id)
    select gm.user_id, v_type_notif, new.user_id, new.conversation_id, new.group_id, new.id
    from public.group_members gm
    where gm.group_id = new.group_id and gm.user_id <> new.user_id;
  end if;

  return new;
end;
$function$;

-- Une nouvelle vue de story prévient l'auteur (une seule fois par spectateur, grâce à la contrainte unique).
create or replace function public.notifier_vue_story()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_auteur uuid;
begin
  select s.auteur_id into v_auteur from public.stories s where s.id = new.story_id;
  if v_auteur is not null and v_auteur <> new.spectateur_id then
    insert into public.notifications (user_id, type, acteur_id, story_id)
    values (v_auteur, 'vue_story', new.spectateur_id, new.story_id);
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_notifier_nouveau_message on public.messages;
create trigger trg_notifier_nouveau_message
  after insert on public.messages
  for each row execute function public.notifier_nouveau_message();

drop trigger if exists trg_notifier_vue_story on public.story_views;
create trigger trg_notifier_vue_story
  after insert on public.story_views
  for each row execute function public.notifier_vue_story();

-- Mes notifications (30 dernières par défaut) + nombre de non-lues.
create or replace function public.mes_notifications(p_limite integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_limite integer := least(greatest(coalesce(p_limite, 30), 1), 50);
  v_liste jsonb;
  v_non_lues integer;
begin
  if v_uid is null then
    raise exception 'NON_CONNECTE';
  end if;

  select count(*)::int into v_non_lues
  from public.notifications n
  where n.user_id = v_uid and n.lu = false;

  select coalesce(jsonb_agg(x.objet order by x.created_at desc), '[]'::jsonb)
  into v_liste
  from (
    select n.created_at,
           jsonb_build_object(
             'id', n.id,
             'type', n.type,
             'acteur_id', n.acteur_id,
             'pseudo', coalesce(p.pseudo, '?'),
             'avatar_url', p.avatar_url,
             'conversation_id', n.conversation_id,
             'group_id', coalesce(n.group_id, c.group_id),
             'story_id', n.story_id,
             'lu', n.lu,
             'cree_le', n.created_at
           ) as objet
    from public.notifications n
    left join public.profiles p on p.id = n.acteur_id
    left join public.conversations c on c.id = n.conversation_id
    where n.user_id = v_uid
    order by n.created_at desc
    limit v_limite
  ) x;

  return jsonb_build_object('non_lues', v_non_lues, 'notifications', v_liste);
end;
$function$;

-- Marque mes notifications comme lues (toutes, ou seulement celles d'une conversation).
create or replace function public.marquer_notifications_lues(p_conversation_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'NON_CONNECTE';
  end if;

  if p_conversation_id is null then
    update public.notifications set lu = true
    where user_id = v_uid and lu = false;
  else
    update public.notifications set lu = true
    where user_id = v_uid and lu = false and conversation_id = p_conversation_id;
  end if;

  return jsonb_build_object('statut', 'ok');
end;
$function$;

revoke all on function public.mes_notifications(integer) from public, anon;
grant execute on function public.mes_notifications(integer) to authenticated;
revoke all on function public.marquer_notifications_lues(uuid) from public, anon;
grant execute on function public.marquer_notifications_lues(uuid) to authenticated;

-- Temps réel : les notifications arrivent sans recharger la page (RLS : chacun ne reçoit que les siennes).
alter table public.notifications replica identity full;
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end
$$;
