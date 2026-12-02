// Cockpit PDG — mise à jour de l'activité commerciale depuis HubSpot (RDV faits, RDV pris et appels sortants, par semaine).
// Appelée depuis le portail par un administrateur. Secret requis : HUBSPOT_TOKEN (application privée HubSpot,
// lecture seule : crm.objects.owners.read + lecture des réunions et appels).
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "https://my.harrypilot.fr",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const HUBSPOT = "https://api.hubapi.com";
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function hs(token: string, path: string, init: RequestInit = {}, essai = 0): Promise<any> {
  const r = await fetch(HUBSPOT + path, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (r.status === 429 && essai < 5) { await pause(1100 * (essai + 1)); return hs(token, path, init, essai + 1); }
  if (!r.ok) throw new Error(`HubSpot ${r.status} sur ${path} : ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

// Lundi (UTC) de la semaine d'une date.
function lundi(d: Date): Date {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x;
}
const iso = (d: Date) => d.toISOString().slice(0, 10);

// Compte les engagements d'une semaine par propriétaire (pagination de 200, une requête de recherche par page).
// champ = "hs_timestamp" (date du RDV : RDV faits) ou "hs_createdate" (date de saisie : RDV pris).
async function compter(token: string, objet: "meetings" | "calls", debut: Date, fin: Date, compte: Map<string, number>, champ = "hs_timestamp") {
  const filtres: any[] = [
    { propertyName: champ, operator: "GTE", value: String(debut.getTime()) },
    { propertyName: champ, operator: "LT", value: String(fin.getTime()) },
  ];
  if (objet === "calls") filtres.push({ propertyName: "hs_call_direction", operator: "EQ", value: "OUTBOUND" });
  let after: string | undefined;
  do {
    const res = await hs(token, `/crm/v3/objects/${objet}/search`, {
      method: "POST",
      body: JSON.stringify({ filterGroups: [{ filters: filtres }], properties: ["hubspot_owner_id"], limit: 200, after }),
    });
    for (const o of res.results || []) {
      const id = o.properties?.hubspot_owner_id;
      if (id) compte.set(id, (compte.get(id) || 0) + 1);
    }
    after = res.paging?.next?.after;
    await pause(260); // reste sous la limite de 4 recherches par seconde
  } while (after);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ erreur: "Méthode non autorisée" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const token = Deno.env.get("HUBSPOT_TOKEN");

  // Seul un administrateur du portail peut lancer la mise à jour.
  const appelant = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
  const { data: admin, error: errAdmin } = await appelant.rpc("est_admin");
  if (errAdmin || admin !== true) return json({ erreur: "Réservé aux administrateurs du portail." }, 403);
  if (!token) return json({ erreur: "Le jeton HubSpot (HUBSPOT_TOKEN) n'est pas encore configuré dans Supabase." }, 500);

  const db = createClient(url, service);
  const corps = await req.json().catch(() => ({}));
  const semaines = Math.min(Math.max(Number(corps.semaines) || 6, 1), 60);
  const finPeriode = lundi(new Date());
  finPeriode.setUTCDate(finPeriode.getUTCDate() + 7); // jusqu'à la fin de la semaine en cours
  const debutPeriode = new Date(finPeriode);
  debutPeriode.setUTCDate(debutPeriode.getUTCDate() - 7 * semaines);

  await db.from("synchros").upsert({ source: "hubspot", statut: "en cours", message: null, depuis: iso(debutPeriode) });
  try {
    // Commerciaux : propriétaires HubSpot (les nouveaux arrivent non suivis ; le PDG choisit qui suivre).
    const owners: any[] = [];
    let after: string | undefined;
    do {
      const r = await hs(token, `/crm/v3/owners?limit=100&archived=false${after ? `&after=${after}` : ""}`);
      owners.push(...(r.results || []));
      after = r.paging?.next?.after;
    } while (after);
    const existants = new Set(((await db.from("commerciaux").select("hubspot_owner_id")).data || []).map((c: any) => String(c.hubspot_owner_id)));
    const nouveaux = owners.filter((o) => !existants.has(String(o.id))).map((o) => ({
      hubspot_owner_id: Number(o.id),
      nom: [o.firstName, o.lastName].filter(Boolean).join(" ").trim() || o.email || String(o.id),
      actif_hubspot: !o.archived,
    }));
    if (nouveaux.length) await db.from("commerciaux").insert(nouveaux);
    const connus = new Set([...existants, ...nouveaux.map((n) => String(n.hubspot_owner_id))]);

    // Activité semaine par semaine.
    const lignes: any[] = [];
    for (let d = new Date(debutPeriode); d < finPeriode; d.setUTCDate(d.getUTCDate() + 7)) {
      const f = new Date(d); f.setUTCDate(f.getUTCDate() + 7);
      const rdv = new Map<string, number>(), pris = new Map<string, number>(), appels = new Map<string, number>();
      await compter(token, "meetings", d, f, rdv);
      await compter(token, "meetings", d, f, pris, "hs_createdate");
      await compter(token, "calls", d, f, appels);
      for (const id of new Set([...rdv.keys(), ...pris.keys(), ...appels.keys()])) {
        if (!connus.has(id)) continue;
        lignes.push({ hubspot_owner_id: Number(id), semaine: iso(d), rdv: rdv.get(id) || 0, rdv_pris: pris.get(id) || 0, appels: appels.get(id) || 0, maj_le: new Date().toISOString() });
      }
    }
    // On remplace la période synchronisée (une semaine sans activité redevient vide).
    await db.from("activite_hebdo").delete().gte("semaine", iso(debutPeriode)).lt("semaine", iso(finPeriode));
    if (lignes.length) {
      const { error } = await db.from("activite_hebdo").insert(lignes);
      if (error) throw error;
    }
    const msg = `${lignes.length} lignes, ${semaines} semaines, ${nouveaux.length} nouveaux commerciaux`;
    await db.from("synchros").upsert({ source: "hubspot", derniere_maj: new Date().toISOString(), statut: "ok", message: msg, depuis: iso(debutPeriode) });
    return json({ ok: true, message: msg });
  } catch (e) {
    const message = String((e as Error).message || e).slice(0, 500);
    await db.from("synchros").upsert({ source: "hubspot", statut: "erreur", message });
    return json({ erreur: message }, 502);
  }
});
