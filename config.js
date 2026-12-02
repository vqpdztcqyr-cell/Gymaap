// Propojení se Supabase. Hodnoty najdeš v Supabase: Project Settings → API.
// Publishable (anon) klíč je veřejný a patří do webu; tajný secret/service_role klíč sem nikdy nedávej.
window.GYMAPP_CONFIG = {
  url: 'https://evndvyohcdnjctfnvrkn.supabase.co',
  // Veřejný klíč pro push notifikace (soukromý je jen v databázi, v tabulce push_config).
  vapidPublic: 'BDjjspftXxxNxL59NpdgiMnbAm2OUNtWeYKmy9qqsPw6lfEWq6bTp0XuFR8z9wd5XMCxA4EobOeXZrTm2JK56-0',
  anonKey: 'sb_publishable_iWN-X2Y3WHCVU2zCYjh5Eg_IHDD2CRy',
};
