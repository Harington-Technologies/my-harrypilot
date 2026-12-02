-- Cockpit PDG : signatures issues de VSA (une ligne par affaire). Données chargées hors dépôt (jamais de données internes ici).
create table if not exists public.signatures (
  code text primary key, mois text not null, date_signature date, commercial text, client text, titre text,
  debut date, fin date, type text, categorie text not null default 'affaire', consultant text, sous_traitance boolean,
  tjm_vente numeric, tjm_achat numeric, marge_jour numeric, jours numeric, ca numeric, marge numeric,
  detaille boolean default false, source text default 'vsa', maj_le timestamptz default now());
alter table public.signatures enable row level security;
drop policy if exists signatures_admin on public.signatures;
create policy signatures_admin on public.signatures for all to authenticated using (public.est_admin()) with check (public.est_admin());
