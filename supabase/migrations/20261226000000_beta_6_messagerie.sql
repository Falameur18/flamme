-- Flamme – bêta, étape 6 : messagerie texte (privés + Groupe Flamme), expiration 24 h réelle
-- 1. Conversations (privées entre amis acceptés + une par Groupe Flamme)
-- 2. Messages rattachés à une conversation, expiration 24 h, réponse à un message / à une story
-- 3. Non-lus par conversation (dernière lecture)
-- 4. RLS + fonctions sécurisées (aucune écriture directe possible)

-- =====================================================================
-- 1. Tables
-- =====================================================================

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('prive', 'groupe')),
  group_id uuid unique references public.groups(id) on delete cascade,
  user_a uuid references auth.users(id) on delete cascade,
  user_b uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint conversations_forme check (
    (type = 'groupe' and group_id is not null and user_a is null and user_b is null)
    or
    (type = 'prive' and group_id is null and user_a is not null and user_b is not null and user_a < user_b)
  ),
  constraint conversations_paire_unique unique (user_a, user_b)
);

create table if not exists public.conversation_reads (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

alter table public.conversations enable row level security;
alter table public.conversation_reads enable row level security;

-- Aucun accès direct : tout passe par les fonctions sécurisées ci-dessous.
revoke all on table public.conversations from public, anon, authenticated;
revoke all on table public.conversation_reads from public, anon, authenticated;

-- =====================================================================
-- 2. Une conversation par Groupe Flamme (existant + nouveaux groupes)
-- =====================================================================

insert into public.conversations (type, group_id)
select 'groupe', g.id from public.groups g
on conflict (group_id) do nothing;

create or replace function public.creer_conversation_groupe()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  insert into public.conversations (type, group_id)
  values ('groupe', new.id)
  on conflict (group_id) do nothing;
  return new;
end;
$$;

drop trigger if exists groups_creer_conversation on public.groups;
create trigger groups_creer_conversation
after insert on public.groups
for each row execute function public.creer_conversation_groupe();

-- =====================================================================
-- 3. Messages : conversation, expiration 24 h, réponses
-- =====================================================================

alter table public.messages
  add column if not exists conversation_id uuid references public.conversations(id) on delete cascade,
  add column if not exists expire_at timestamptz,
  add column if not exists repond_a_id bigint references public.messages(id) on delete set null,
  add column if not exists repond_a_pseudo text,
  add column if not exists repond_a_extrait text,
  add column if not exists reponse_story boolean not null default false;

-- Rattache les anciens messages du chat de groupe à la conversation de leur groupe.
update public.messages m
set conversation_id = c.id
from public.conversations c
where c.group_id = m.group_id
  and m.conversation_id is null;

alter table public.messages alter column conversation_id set not null;
alter table public.messages alter column group_id drop not null;

-- Les anciens messages expirent 24 h après leur envoi (règle de la bêta).
update public.messages
set expire_at = created_at + interval '24 hours'
where expire_at is null;

alter table public.messages alter column expire_at set not null;
alter table public.messages alter column expire_at set default (now() + interval '24 hours');

-- Contrainte de longueur (1 à 500 caractères, texte déjà nettoyé par les fonctions).
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'messages_contenu_valide' and conrelid = 'public.messages'::regclass
  ) then
    alter table public.messages
      add constraint messages_contenu_valide check (char_length(contenu) between 1 and 500);
  end if;
end;
$$;

-- Prépare chaque message : texte nettoyé, groupe déduit de la conversation, expiration à +24 h.
create or replace function public.preparer_message()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_type text;
  v_group uuid;
begin
  if new.conversation_id is null then
    raise exception 'CONVERSATION_REQUISE';
  end if;

  select c.type, c.group_id into v_type, v_group
  from public.conversations c
  where c.id = new.conversation_id;
  if not found then
    raise exception 'CONVERSATION_INTROUVABLE';
  end if;

  if v_type = 'groupe' then
    new.group_id := v_group;
  else
    new.group_id := null;
  end if;

  new.contenu := btrim(replace(coalesce(new.contenu, ''), E'\r', ''), E' \t\n');
  new.created_at := coalesce(new.created_at, now());
  new.expire_at := new.created_at + interval '24 hours';
  return new;
end;
$$;

drop trigger if exists messages_preparer on public.messages;
create trigger messages_preparer
before insert on public.messages
for each row execute function public.preparer_message();

create index if not exists messages_conversation_created_idx
  on public.messages (conversation_id, created_at desc, id desc);
create index if not exists messages_expire_idx
  on public.messages (expire_at);
create index if not exists messages_conversation_expire_idx
  on public.messages (conversation_id, expire_at);

-- Les événements temps réel des suppressions portent l'ancienne ligne complète.
alter table public.messages replica identity full;

-- =====================================================================
-- 4. Règles d'accès (amis acceptés, blocage, membres du groupe)
-- =====================================================================

create or replace function public.sont_amis(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select p_a is not null and p_b is not null and p_a <> p_b and exists (
    select 1
    from public.friendships f
    where f.statut = 'acceptee'
      and ((f.demandeur_id = p_a and f.destinataire_id = p_b)
        or (f.demandeur_id = p_b and f.destinataire_id = p_a))
  );
$$;

-- La conversation est-elle accessible à l'utilisateur connecté ?
create or replace function public.est_membre_conversation(p_conversation_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_type text;
  v_group uuid;
  v_a uuid;
  v_b uuid;
begin
  if v_uid is null or p_conversation_id is null then
    return false;
  end if;

  select c.type, c.group_id, c.user_a, c.user_b
  into v_type, v_group, v_a, v_b
  from public.conversations c
  where c.id = p_conversation_id;
  if not found then
    return false;
  end if;

  if v_type = 'groupe' then
    return exists (
      select 1 from public.group_members gm
      where gm.group_id = v_group and gm.user_id = v_uid
    );
  end if;

  -- Discussion privée : il faut être l'un des deux ET toujours amis acceptés, sans blocage.
  return (v_uid = v_a or v_uid = v_b)
    and public.sont_amis(v_a, v_b)
    and not public.est_bloque_entre(v_a, v_b);
end;
$$;

-- RLS des messages : uniquement les messages non expirés d'une conversation autorisée.
drop policy if exists "messages_select_membre" on public.messages;
drop policy if exists "messages_select_conversation" on public.messages;
create policy "messages_select_conversation"
on public.messages
for select
to authenticated
using (expire_at > now() and public.est_membre_conversation(conversation_id));

-- =====================================================================
-- 5. Fonctions internes (non appelables directement par le client)
-- =====================================================================

create or replace function public.normaliser_message(p_contenu text)
returns text
language plpgsql
immutable
set search_path to 'public'
as $$
declare
  v_texte text := btrim(replace(coalesce(p_contenu, ''), E'\r', ''), E' \t\n');
begin
  if char_length(v_texte) = 0 then
    raise exception 'MESSAGE_VIDE';
  end if;
  if char_length(v_texte) > 500 then
    raise exception 'MESSAGE_TROP_LONG';
  end if;
  return v_texte;
end;
$$;

create or replace function public.message_json(m public.messages)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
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
    'reponse_story', m.reponse_story
  )
  from (select 1) as x
  left join public.profiles p on p.id = m.user_id;
$$;

-- Retrouve ou crée la conversation privée entre deux amis acceptés.
create or replace function public.conversation_privee_avec(p_ami_id uuid)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_a uuid;
  v_b uuid;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'NON_CONNECTE';
  end if;
  if p_ami_id is null then
    raise exception 'AMI_INTROUVABLE';
  end if;
  if p_ami_id = v_uid then
    raise exception 'SOI_MEME';
  end if;
  if not public.sont_amis(v_uid, p_ami_id) then
    raise exception 'PAS_AMIS';
  end if;
  if public.est_bloque_entre(v_uid, p_ami_id) then
    raise exception 'BLOQUAGE';
  end if;

  v_a := least(v_uid, p_ami_id);
  v_b := greatest(v_uid, p_ami_id);

  insert into public.conversations (type, user_a, user_b)
  values ('prive', v_a, v_b)
  on conflict (user_a, user_b) do nothing;

  select c.id into v_id
  from public.conversations c
  where c.type = 'prive' and c.user_a = v_a and c.user_b = v_b;
  return v_id;
end;
$$;

-- Insère un message déjà autorisé, avec citation éventuelle de la cible et lecture de l'expéditeur.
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
as $$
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
    case when v_cible.id is not null then left(v_cible.contenu, 120) end,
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
$$;

-- =====================================================================
-- 6. Fonctions appelées par l'app
-- =====================================================================

-- Ouvrir (ou créer) la discussion privée avec un ami.
create or replace function public.conversation_privee(p_ami_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_profil public.profiles;
begin
  if v_uid is null then
    raise exception 'NON_CONNECTE';
  end if;
  v_id := public.conversation_privee_avec(p_ami_id);
  select * into v_profil from public.profiles p where p.id = p_ami_id;
  if not found then
    raise exception 'AMI_INTROUVABLE';
  end if;
  return jsonb_build_object(
    'conversation_id', v_id,
    'ami_id', p_ami_id,
    'pseudo', v_profil.pseudo,
    'avatar_url', v_profil.avatar_url
  );
end;
$$;

-- Envoyer un message privé à un ami (avec réponse facultative à un message de la conversation).
create or replace function public.envoyer_message_prive(
  p_destinataire_id uuid,
  p_contenu text,
  p_repond_a_id bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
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
  return public.inserer_message(v_conversation, v_uid, p_contenu, p_repond_a_id, false);
end;
$$;

-- Envoyer un message dans le chat du Groupe Flamme (avec réponse facultative).
create or replace function public.envoyer_message_groupe(
  p_contenu text,
  p_repond_a_id bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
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

  return public.inserer_message(v_conversation, v_uid, p_contenu, p_repond_a_id, false);
end;
$$;

-- Répondre à la story d'un ami : message privé avec la mention « Réponse à ta story ».
create or replace function public.repondre_story(p_story_id uuid, p_contenu text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_auteur uuid;
  v_conversation uuid;
begin
  if v_uid is null then
    raise exception 'NON_CONNECTE';
  end if;

  select s.auteur_id into v_auteur
  from public.stories s
  where s.id = p_story_id and s.expire_at > now();
  if v_auteur is null then
    raise exception 'STORY_INTROUVABLE';
  end if;
  if v_auteur = v_uid then
    raise exception 'SOI_MEME';
  end if;
  if not public.sont_amis(v_uid, v_auteur) then
    raise exception 'PAS_AMIS';
  end if;
  if public.est_bloque_entre(v_uid, v_auteur) then
    raise exception 'BLOQUAGE';
  end if;

  v_conversation := public.conversation_privee_avec(v_auteur);
  return public.inserer_message(v_conversation, v_uid, p_contenu, null, true);
end;
$$;

-- Ancienne fonction (anciens clients / chat du groupe) : même règle 24 h + conversation.
create or replace function public.envoyer_message(p_contenu text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_group uuid;
  v_conversation uuid;
  v_message jsonb;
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

  v_message := public.inserer_message(v_conversation, v_uid, p_contenu, null, false);
  return jsonb_build_object(
    'id', (v_message->>'id')::bigint,
    'groupe_id', v_group,
    'auteur_id', (v_message->>'auteur_id')::uuid,
    'pseudo', v_message->>'pseudo',
    'contenu', v_message->>'contenu',
    'envoye_le', v_message->'envoye_le'
  );
end;
$$;

-- Liste des conversations : discussions privées (amis) + groupes, avec dernier message et non-lus.
create or replace function public.mes_conversations()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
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
          'repond_a_extrait', d.dernier_repond_extrait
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
      dm.repond_a_extrait as dernier_repond_extrait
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
          'repond_a_extrait', dm.repond_a_extrait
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
$$;

-- Messages d'une conversation (non expirés), du plus ancien au plus récent.
create or replace function public.messages_conversation(
  p_conversation_id uuid,
  p_limite integer default 50
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'NON_CONNECTE';
  end if;
  if not public.est_membre_conversation(p_conversation_id) then
    raise exception 'CONVERSATION_INTERDITE';
  end if;

  with dernier as (
    select m.*
    from public.messages m
    where m.conversation_id = p_conversation_id
      and m.expire_at > now()
    order by m.created_at desc, m.id desc
    limit v_limite
  )
  select coalesce(
    jsonb_agg(public.message_json(d) order by d.created_at asc, d.id asc),
    '[]'::jsonb
  )
  into v_result
  from dernier d;

  return v_result;
end;
$$;

-- Marquer une conversation comme lue (remet ses non-lus à zéro pour moi).
create or replace function public.marquer_conversation_lue(p_conversation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'NON_CONNECTE';
  end if;
  if not public.est_membre_conversation(p_conversation_id) then
    raise exception 'CONVERSATION_INTERDITE';
  end if;

  insert into public.conversation_reads (conversation_id, user_id, last_read_at)
  values (p_conversation_id, v_uid, now())
  on conflict (conversation_id, user_id)
  do update set last_read_at = greatest(public.conversation_reads.last_read_at, excluded.last_read_at);

  return jsonb_build_object('statut', 'lue');
end;
$$;

-- Ancienne liste des messages du groupe (anciens clients) : uniquement les non expirés.
create or replace function public.derniers_messages(p_limite integer default 50)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_group uuid;
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_result jsonb;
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

  with dernier as (
    select m.id, m.user_id, m.contenu, m.created_at
    from public.messages m
    where m.group_id = v_group
      and m.expire_at > now()
    order by m.created_at desc, m.id desc
    limit v_limite
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', d.id,
        'auteur_id', d.user_id,
        'pseudo', coalesce(p.pseudo, '?'),
        'contenu', d.contenu,
        'envoye_le', d.created_at
      )
      order by d.created_at asc, d.id asc
    ),
    '[]'::jsonb
  )
  into v_result
  from dernier d
  left join public.profiles p on p.id = d.user_id;

  return v_result;
end;
$$;

-- mon_groupe : ajoute l'identifiant de la conversation du groupe.
create or replace function public.mon_groupe()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_group uuid;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'NON_CONNECTE';
  end if;

  select gm.group_id into v_group
  from public.group_members gm
  where gm.user_id = v_uid
  limit 1;
  if v_group is null then
    return null;
  end if;

  select jsonb_build_object(
    'id', g.id,
    'nom', g.name,
    'code', g.invite_code,
    'conversation_id', (
      select c.id from public.conversations c
      where c.group_id = g.id and c.type = 'groupe'
      limit 1
    ),
    'membres', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', m.user_id,
          'pseudo', coalesce(p.pseudo, '?'),
          'joined_at', m.joined_at
        ) order by m.joined_at
      )
      from public.group_members m
      left join public.profiles p on p.id = m.user_id
      where m.group_id = g.id
    ), '[]'::jsonb)
  )
  into v_result
  from public.groups g
  where g.id = v_group;

  return v_result;
end;
$$;

-- =====================================================================
-- 7. Droits d'exécution
-- =====================================================================

revoke all on function public.creer_conversation_groupe() from public, anon, authenticated;
revoke all on function public.preparer_message() from public, anon, authenticated;
revoke all on function public.normaliser_message(text) from public, anon, authenticated;
revoke all on function public.message_json(public.messages) from public, anon, authenticated;
revoke all on function public.conversation_privee_avec(uuid) from public, anon, authenticated;
revoke all on function public.inserer_message(uuid, uuid, text, bigint, boolean) from public, anon, authenticated;
revoke all on function public.sont_amis(uuid, uuid) from public, anon, authenticated;

revoke all on function public.est_membre_conversation(uuid) from public, anon;
grant execute on function public.est_membre_conversation(uuid) to authenticated;

revoke all on function public.conversation_privee(uuid) from public, anon;
revoke all on function public.envoyer_message_prive(uuid, text, bigint) from public, anon;
revoke all on function public.envoyer_message_groupe(text, bigint) from public, anon;
revoke all on function public.repondre_story(uuid, text) from public, anon;
revoke all on function public.mes_conversations() from public, anon;
revoke all on function public.messages_conversation(uuid, integer) from public, anon;
revoke all on function public.marquer_conversation_lue(uuid) from public, anon;

grant execute on function public.conversation_privee(uuid) to authenticated;
grant execute on function public.envoyer_message_prive(uuid, text, bigint) to authenticated;
grant execute on function public.envoyer_message_groupe(text, bigint) to authenticated;
grant execute on function public.repondre_story(uuid, text) to authenticated;
grant execute on function public.mes_conversations() to authenticated;
grant execute on function public.messages_conversation(uuid, integer) to authenticated;
grant execute on function public.marquer_conversation_lue(uuid) to authenticated;

-- Anciennes fonctions : restent accessibles aux clients déjà ouverts (règle 24 h appliquée).
grant execute on function public.envoyer_message(text) to authenticated;
grant execute on function public.derniers_messages(integer) to authenticated;
grant execute on function public.mon_groupe() to authenticated;
