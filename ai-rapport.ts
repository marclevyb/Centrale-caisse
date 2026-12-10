// Fonction Supabase "ai-rapport" : analyse IA du rapport de clôture (réservée au gérant).
// Déploiement : Supabase > Edge Functions > Deploy a new function > nom "ai-rapport", coller ce code,
// désactiver "Verify JWT" (la fonction vérifie elle-même le rôle gérant), puis ajouter le secret ANTHROPIC_API_KEY.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Content-Type': 'application/json',
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: cors });

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const auth = req.headers.get('Authorization') || '';
    const url = Deno.env.get('SUPABASE_URL');
    const anon = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || '';
    if (!auth.startsWith('Bearer ') || !url) return json({ error: 'Non connecté' }, 401);
    const me = await fetch(`${url}/rest/v1/rpc/my_profile`, {
      method: 'POST',
      headers: { apikey: anon, Authorization: auth, 'Content-Type': 'application/json' },
      body: '{}',
    }).then((r) => r.json()).catch(() => null);
    if (!me || me.role !== 'gérant') return json({ error: 'Réservé au gérant' }, 403);

    const key = Deno.env.get('ANTHROPIC_API_KEY');
    if (!key) return json({ error: 'Secret ANTHROPIC_API_KEY non configuré dans Supabase' }, 501);

    const { rapport } = await req.json();
    const body = JSON.stringify(rapport ?? {});
    if (body.length > 20000) return json({ error: 'Rapport trop volumineux' }, 413);

    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'claude-sonnet-5-5',
        max_tokens: 900,
        system:
          "Tu es un expert en gestion de night club en Afrique de l'Ouest. À partir du rapport de clôture JSON (montants en FCFA), écris en français une analyse courte et concrète pour le gérant : 1) verdict en une phrase, 2) points d'attention (caisse, pertes de stock, gratuités, annulations, serveurs), 3) 3 actions précises pour la prochaine soirée. Reste factuel : ne cite que des chiffres présents dans le rapport, ne suppose pas de fraude sans preuve, signale simplement ce qui mérite vérification. Maximum 220 mots, sans titre markdown.",
        messages: [{ role: 'user', content: body }],
      }),
    });
    const j = await r.json();
    const texte = (j.content || []).map((c: { text?: string }) => c.text || '').join('').trim();
    if (!texte) return json({ error: j.error?.message || 'Réponse vide' }, 502);
    return json({ texte });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
