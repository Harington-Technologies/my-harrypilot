// Configuration Supabase du portail du siège.
// La clé publishable est faite pour être publique : la sécurité repose sur les règles RLS de supabase/schema.sql.
// Ne mettez JAMAIS la clé secrète (sb_secret_… / service_role) ici.
window.PORTAIL_CONFIG = {
  supabaseUrl: '',      // à renseigner : https://<projet>.supabase.co
  supabaseAnonKey: ''   // à renseigner : sb_publishable_…
};
