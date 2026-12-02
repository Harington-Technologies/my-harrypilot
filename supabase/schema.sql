-- Portail du siège Harington (my.harrypilot.fr) — espace Commerce
-- Schéma Supabase : profils, objectifs annuels, reports hebdomadaires, synthèse mensuelle.
-- Sécurité : RLS sur toutes les tables. Un commercial ne voit que ses données ;
-- le directeur commercial et les administrateurs voient toute l'équipe.

-- ---------- Profils ----------
create table if not exists public.profils (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  prenom text,
  nom text,
  role text not null default 'commercial' check (role in ('commercial', 'directeur', 'admin')),
  equipe text,
  actif boolean not null default true,
  cree_le timestamptz not null default now()
);

-- Seules les adresses du groupe peuvent créer un compte.
create or replace function public.creer_profil()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if lower(new.email) !~ '@(harington\.fr|harington\.eu|harington-it\.fr)$' then
    raise exception 'Adresse non autorisée : utilisez votre adresse Harington.';
  end if;
  insert into public.profils (id, email, prenom, nom)
  values (new.id, lower(new.email),
          nullif(new.raw_user_meta_data ->> 'prenom', ''),
          nullif(new.raw_user_meta_data ->> 'nom', ''))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.creer_profil();

-- Rôle de l'utilisateur connecté (security definer : évite la récursion RLS sur profils).
create or replace function public.mon_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.profils where id = auth.uid() and actif
$$;

create or replace function public.est_manager()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.mon_role() in ('directeur', 'admin'), false)
$$;

-- ---------- Objectifs annuels ----------
-- Marge annuelle (€) et volumes d'activité attendus par semaine.
create table if not exists public.objectifs (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profils (id) on delete cascade,
  annee int not null check (annee between 2024 and 2100),
  marge_annuelle numeric(12, 2) check (marge_annuelle >= 0),
  hebdo_besoins int check (hebdo_besoins >= 0),
  hebdo_positionnements int check (hebdo_positionnements >= 0),
  hebdo_rdv_decouverte int check (hebdo_rdv_decouverte >= 0),
  hebdo_rdv_suivi int check (hebdo_rdv_suivi >= 0),
  hebdo_appels int check (hebdo_appels >= 0),
  modifie_par uuid references public.profils (id),
  modifie_le timestamptz not null default now(),
  unique (user_id, annee)
);

-- ---------- Reports hebdomadaires ----------
create table if not exists public.reports_hebdo (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profils (id) on delete cascade,
  semaine date not null check (extract(isodow from semaine) = 1), -- lundi de la semaine
  marge_signee numeric(12, 2) not null default 0 check (marge_signee >= 0),
  signatures int not null default 0 check (signatures >= 0),
  besoins int not null default 0 check (besoins >= 0),
  positionnements int not null default 0 check (positionnements >= 0),
  rdv_decouverte int not null default 0 check (rdv_decouverte >= 0),
  rdv_suivi int not null default 0 check (rdv_suivi >= 0),
  rdv_autres int not null default 0 check (rdv_autres >= 0),
  appels int not null default 0 check (appels >= 0),
  actions_prospection int not null default 0 check (actions_prospection >= 0),
  faits_marquants text check (char_length(faits_marquants) <= 4000),
  blocages text check (char_length(blocages) <= 4000),
  priorites text check (char_length(priorites) <= 4000),
  statut text not null default 'brouillon' check (statut in ('brouillon', 'envoye')),
  envoye_le timestamptz,
  modifie_le timestamptz not null default now(),
  unique (user_id, semaine)
);

create or replace function public.reports_avant_ecriture()
returns trigger language plpgsql as $$
begin
  new.modifie_le := now();
  if new.statut = 'envoye' and (tg_op = 'INSERT' or old.statut <> 'envoye') then
    new.envoye_le := now();
  elsif new.statut = 'brouillon' then
    new.envoye_le := null;
  end if;
  return new;
end $$;

drop trigger if exists reports_avant_ecriture on public.reports_hebdo;
create trigger reports_avant_ecriture
  before insert or update on public.reports_hebdo
  for each row execute function public.reports_avant_ecriture();

-- ---------- Synthèse mensuelle ----------
-- Une semaine compte dans le mois de son jeudi (règle ISO).
create or replace view public.reports_mensuels
with (security_invoker = true) as
select
  r.user_id,
  date_trunc('month', r.semaine + 3)::date as mois,
  count(*) as semaines,
  count(*) filter (where r.statut = 'envoye') as semaines_envoyees,
  sum(r.marge_signee) as marge_signee,
  sum(r.signatures) as signatures,
  sum(r.besoins) as besoins,
  sum(r.positionnements) as positionnements,
  sum(r.rdv_decouverte) as rdv_decouverte,
  sum(r.rdv_suivi) as rdv_suivi,
  sum(r.rdv_autres) as rdv_autres,
  sum(r.appels) as appels,
  sum(r.actions_prospection) as actions_prospection
from public.reports_hebdo r
group by r.user_id, date_trunc('month', r.semaine + 3);

-- ---------- RLS ----------
alter table public.profils enable row level security;
alter table public.objectifs enable row level security;
alter table public.reports_hebdo enable row level security;

drop policy if exists profils_lecture on public.profils;
create policy profils_lecture on public.profils for select to authenticated
  using (id = auth.uid() or public.est_manager());

drop policy if exists profils_admin on public.profils;
create policy profils_admin on public.profils for update to authenticated
  using (public.mon_role() = 'admin') with check (public.mon_role() = 'admin');

drop policy if exists objectifs_lecture on public.objectifs;
create policy objectifs_lecture on public.objectifs for select to authenticated
  using (user_id = auth.uid() or public.est_manager());

drop policy if exists objectifs_gestion on public.objectifs;
create policy objectifs_gestion on public.objectifs for all to authenticated
  using (public.est_manager()) with check (public.est_manager());

drop policy if exists reports_lecture on public.reports_hebdo;
create policy reports_lecture on public.reports_hebdo for select to authenticated
  using (user_id = auth.uid() or public.est_manager());

drop policy if exists reports_creation on public.reports_hebdo;
create policy reports_creation on public.reports_hebdo for insert to authenticated
  with check (user_id = auth.uid());

-- Le commercial modifie son report tant qu'il est en brouillon ;
-- le directeur peut le rouvrir.
drop policy if exists reports_modif_auteur on public.reports_hebdo;
create policy reports_modif_auteur on public.reports_hebdo for update to authenticated
  using (user_id = auth.uid() and statut = 'brouillon') with check (user_id = auth.uid());

drop policy if exists reports_modif_manager on public.reports_hebdo;
create policy reports_modif_manager on public.reports_hebdo for update to authenticated
  using (public.est_manager()) with check (public.est_manager());

revoke all on public.profils, public.objectifs, public.reports_hebdo from anon;
revoke execute on function public.mon_role(), public.est_manager(), public.creer_profil() from anon, public;
revoke execute on function public.creer_profil() from authenticated;
grant execute on function public.mon_role(), public.est_manager() to authenticated;
grant select on public.reports_mensuels to authenticated;
