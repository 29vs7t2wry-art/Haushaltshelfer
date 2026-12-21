import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";

// Rezept-Import: zerlegt Text, Fotos oder Webseiten mit Claude in einzelne Rezepte.
// Der API-Schlüssel bleibt hier auf dem Server (Secret ANTHROPIC_API_KEY).
const ORIGIN = "https://29vs7t2wry-art.github.io";
const MODELS: Record<string, { in: number; out: number; fallback: boolean }> = {
  "claude-opus-5-5": { in: 4, out: 20, fallback: true },
  "claude-sonnet-5-5": { in: 2, out: 10, fallback: true },
  "claude-haiku-5-5": { in: 0.1, out: 0.5, fallback: false },
};
const cors = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const j = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const ING = {
  type: "object", additionalProperties: false,
  required: ["group", "name", "qty", "unit", "raw"],
  properties: {
    group: { type: "string" }, name: { type: "string" }, qty: { type: "number" }, unit: { type: "string" }, raw: { type: "string" },
  },
};
const RECIPE = {
  type: "object", additionalProperties: false,
  required: ["title", "servings", "minutes", "tags", "ingredients", "steps", "tips"],
  properties: {
    title: { type: "string" }, servings: { type: "number" }, minutes: { type: "number" },
    tags: { type: "array", items: { type: "string" } },
    ingredients: { type: "array", items: ING },
    steps: { type: "array", items: { type: "string" } },
    tips: { type: "array", items: { type: "string" } },
  },
};
const SCHEMA_RECIPES = { type: "object", additionalProperties: false, required: ["recipes"], properties: { recipes: { type: "array", items: RECIPE } } };
const SCHEMA_TOC = {
  type: "object", additionalProperties: false, required: ["recipes"],
  properties: { recipes: { type: "array", items: { type: "object", additionalProperties: false, required: ["title", "first_page", "last_page", "photo_page"], properties: { title: { type: "string" }, first_page: { type: "integer" }, last_page: { type: "integer" }, photo_page: { type: "integer" } } } } },
};

const RULES = `Regeln für jedes Rezept:
- title: Name des Gerichts wie im Original.
- servings: Portionen als Zahl. Bei Spannen wie "2–3" die größere Zahl. 0, wenn unbekannt.
- minutes: gesamte Zeit in Minuten inklusive Ofen-, Schmor- und Ruhezeit. 0, wenn unbekannt.
- tags: passende Schlagwörter auf Deutsch, z. B. "vegan", "vegetarisch", "Hauptspeise", "Suppe", "Dessert", "schnell". "vegan" nur, wenn das Rezept wirklich vegan ist; "vegetarisch" nur ohne Fleisch und Fisch.
- ingredients: jede Zutat einzeln, in der Reihenfolge des Originals. group = Zwischenüberschrift wie "Für die Sauce" (leer, wenn keine). name = einfacher Einkaufsname im Singular oder üblicher Form ohne Zubereitungshinweise (z. B. "Zwiebel", "Knoblauch", "Gemüsebrühe", "Dosentomaten"). Wenn ein Name aus der Liste bekannter Zutaten passt, nimm genau diesen. qty = Menge für das ganze Rezept als Zahl (Brüche umrechnen, bei Spannen die größere Zahl, 0 wenn keine Menge). unit = Einheit wie g, ml, EL, TL, Dose, Zehe, Bund, Prise (Liter in ml und Kilogramm in g umrechnen, leer bei Stückzahlen). raw = die Zeile so, wie sie im Original steht.
- steps: Zubereitungsschritte als ganze Sätze, ein Eintrag pro Absatz, Wortlaut möglichst beibehalten. Bei zweispaltigem Layout Zutaten und Zubereitung sauber trennen.
- tips: Tipps, Varianten und Hinweise aus dem Original, je ein Eintrag. Leer, wenn keine.
Erfinde nichts. Was nicht im Original steht, bleibt leer oder 0.`;

async function ask(client: Anthropic, model: string, content: any, schema: any, maxTokens: number) {
  const cfg = MODELS[model];
  const params: any = {
    model, max_tokens: maxTokens,
    output_config: { effort: "low", format: { type: "json_schema", schema } },
    messages: [{ role: "user", content }],
  };
  let r: any;
  if (cfg.fallback) r = await client.beta.messages.create({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } as any);
  else r = await client.messages.create(params);
  if (r.stop_reason === "refusal") throw Object.assign(new Error("refusal"), { code: "refusal" });
  if (r.stop_reason === "max_tokens") throw Object.assign(new Error("too_long"), { code: "too_long" });
  const text = (r.content || []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
  const inTok = (r.usage?.input_tokens || 0) + (r.usage?.cache_creation_input_tokens || 0) + (r.usage?.cache_read_input_tokens || 0);
  const outTok = r.usage?.output_tokens || 0;
  const price = MODELS[r.model] || cfg;
  const cost = (inTok * price.in + outTok * price.out) / 1e6;
  let data: any;
  try { data = JSON.parse(text); } catch { throw Object.assign(new Error("bad_output"), { code: "bad_output" }); }
  return { data, usage: { model: r.model, input_tokens: inTok, output_tokens: outTok, cost_usd: Math.round(cost * 100000) / 100000 } };
}

// ---------- Webseiten ----------
const strip = (h: string) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, " ")
  .replace(/<br\s*\/?>|<\/(p|li|h\d|div|tr)>/gi, "\n").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
function findRecipe(o: any): any {
  if (!o || typeof o !== "object") return null;
  if (Array.isArray(o)) { for (const x of o) { const f = findRecipe(x); if (f) return f; } return null; }
  const t = o["@type"]; if (t === "Recipe" || (Array.isArray(t) && t.includes("Recipe"))) return o;
  if (o["@graph"]) return findRecipe(o["@graph"]);
  return null;
}
const isoMin = (s: unknown) => { const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(String(s || "")); return m ? (+(m[1] || 0)) * 1440 + (+(m[2] || 0)) * 60 + (+(m[3] || 0)) : 0; };
const steps = (x: any): string[] => { if (!x) return []; if (typeof x === "string") return strip(x).split("\n").map((s) => s.trim()).filter(Boolean); if (Array.isArray(x)) return x.flatMap(steps); if (x.itemListElement) return steps(x.itemListElement); if (x.text) return [strip(String(x.text))]; return []; };
/* nur öffentliche Webadressen abrufen, keine internen Adressen */
const safeUrl = (u: URL) => /^https?:$/.test(u.protocol) && !/^(localhost|0\.|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[|.*\.(local|internal|localhost)$)/i.test(u.hostname) && !u.username && !u.password;
async function fetchImage(u: string) {
  try {
    if (!safeUrl(new URL(u))) return null;
    const r = await fetch(u, { headers: { "User-Agent": "Mozilla/5.0 (Rezeptimport)" } });
    const ct = r.headers.get("content-type") || ""; if (!r.ok || !/^image\/(jpeg|png|webp)/.test(ct)) return null;
    const b = new Uint8Array(await r.arrayBuffer()); if (b.length > 3_000_000) return null;
    let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return "data:" + ct.split(";")[0] + ";base64," + btoa(s);
  } catch { return null; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return j({ error: "bad_request" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return j({ error: "unauthorized" }, 401);
  const { data: u, error: ue } = await admin.auth.getUser(jwt);
  if (ue || !u?.user) return j({ error: "unauthorized" }, 401);
  const { data: mem } = await admin.from("household_members").select("household_id").eq("user_id", u.user.id).limit(1);
  if (!mem || !mem.length) return j({ error: "forbidden" }, 403);

  const body = await req.json().catch(() => ({}));
  const mode = String(body.mode || "");
  const model = typeof body.model === "string" && MODELS[body.model] ? body.model : "claude-sonnet-5-5";
  const known = Array.isArray(body.known) ? body.known.filter((x: unknown) => typeof x === "string").slice(0, 600).map((x: string) => x.slice(0, 60)) : [];
  const knownTxt = known.length ? "\n\nBekannte Zutaten (diese Namen bevorzugen): " + known.join(" | ") : "";
  const key = Deno.env.get("ANTHROPIC_API_KEY");

  try {
    if (mode === "url") {
      let url: URL; try { url = new URL(String(body.url || "")); } catch { return j({ error: "bad_url" }, 400); }
      if (!safeUrl(url)) return j({ error: "bad_url" }, 400);
      const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (Rezeptimport)", "Accept-Language": "de-DE,de;q=0.9" }, redirect: "follow" }).catch(() => null);
      if (!r || !r.ok) return j({ error: "fetch_failed", status: r ? r.status : null }, 502);
      if (r.url && !safeUrl(new URL(r.url))) return j({ error: "bad_url" }, 400);
      const html = (await r.text()).slice(0, 3_000_000);
      for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
        let o: any; try { o = JSON.parse(m[1].trim()); } catch { continue; }
        const rec = findRecipe(o); if (!rec) continue;
        const ingLines: string[] = (Array.isArray(rec.recipeIngredient) ? rec.recipeIngredient : []).map((s: unknown) => strip(String(s))).filter(Boolean);
        const img = Array.isArray(rec.image) ? rec.image[0] : rec.image; const imgUrl = typeof img === "string" ? img : img && img.url;
        const base = {
          title: strip(String(rec.name || "")), servings: parseFloat(String(Array.isArray(rec.recipeYield) ? rec.recipeYield[0] : rec.recipeYield || "").replace(/[^\d.,]/g, "").replace(",", ".")) || 0,
          minutes: isoMin(rec.totalTime) || (isoMin(rec.prepTime) + isoMin(rec.cookTime)), steps: steps(rec.recipeInstructions), lines: ingLines,
        };
        // Zutatenzeilen mit Claude in Menge/Einheit/Name zerlegen (kleiner, günstiger Aufruf), sonst roh übernehmen
        let recipe: any = { title: base.title, servings: base.servings, minutes: base.minutes, tags: [], ingredients: ingLines.map((l) => ({ group: "", name: l, qty: 0, unit: "", raw: l })), steps: base.steps, tips: [] };
        let usage: any = null;
        if (key && ingLines.length) {
          const client = new Anthropic({ apiKey: key });
          const res = await ask(client, model, `Zerlege dieses Rezept von einer Webseite in das Schema. Übernimm Titel, Portionen, Zeit und Schritte unverändert, zerlege nur die Zutatenzeilen und vergib Schlagwörter.\n\n${RULES}${knownTxt}\n\nRezept (JSON):\n${JSON.stringify(base).slice(0, 60000)}`, SCHEMA_RECIPES, 8000);
          if (res.data?.recipes?.[0]) { recipe = res.data.recipes[0]; usage = res.usage; }
        }
        return j({ recipes: [recipe], image: imgUrl ? await fetchImage(new URL(imgUrl, url).href) : null, source: url.href, structured: true, usage });
      }
      if (!key) return j({ error: "not_configured" }, 503);
      const text = strip(html).slice(0, 60000);
      const client = new Anthropic({ apiKey: key });
      const res = await ask(client, model, `Auf dieser Webseite steht ein Rezept. Gib es im Schema zurück. Ignoriere Werbung, Kommentare und Navigation. Steht kein Rezept darauf, gib eine leere Liste zurück.\n\n${RULES}${knownTxt}\n\nSeitentext:\n${text}`, SCHEMA_RECIPES, 12000);
      const og = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i.exec(html);
      return j({ recipes: res.data.recipes || [], image: og ? await fetchImage(new URL(og[1], url).href) : null, source: url.href, structured: false, usage: res.usage });
    }

    if (!key) return j({ error: "not_configured" }, 503);
    const client = new Anthropic({ apiKey: key });

    if (mode === "toc") {
      const pages = Array.isArray(body.pages) ? body.pages.slice(0, 400).map((p: unknown) => String(p).slice(0, 8000)) : [];
      if (!pages.length) return j({ error: "bad_request" }, 400);
      const doc = pages.map((p: string, i: number) => `=== Seite ${i + 1} ===\n${p}`).join("\n").slice(0, 400000);
      const res = await ask(client, model, `Dies ist der Text eines Kochbuchs oder Rezept-PDFs, Seite für Seite. Liste jedes einzelne Rezept mit erster und letzter Seite, auf der es steht (inklusive Tipps). photo_page ist die Seite mit dem Titel bzw. Foto des Gerichts direkt vor oder am Anfang des Rezepts (meist die Seite, auf der nur der Titel groß steht); 0 wenn keine. Inhaltsverzeichnis, Vorwort und Theorie sind keine Rezepte.\n\n${doc}`, SCHEMA_TOC, 4000);
      return j({ toc: res.data.recipes || [], usage: res.usage });
    }

    if (mode === "text") {
      const text = String(body.text || "").slice(0, 80000);
      if (!text.trim()) return j({ error: "bad_request" }, 400);
      const hint = body.hint ? `Gesucht ist nur das Rezept "${String(body.hint).slice(0, 200)}".\n\n` : "";
      const res = await ask(client, model, `${hint}Zerlege den folgenden Text in einzelne Rezepte im Schema. Enthält er mehrere Rezepte, gib jedes einzeln zurück. Ist kein Rezept enthalten, gib eine leere Liste zurück.\n\n${RULES}${knownTxt}\n\nText:\n${text}`, SCHEMA_RECIPES, 16000);
      return j({ recipes: res.data.recipes || [], usage: res.usage });
    }

    if (mode === "images") {
      const imgs = (Array.isArray(body.images) ? body.images : []).slice(0, 6).filter((s: unknown) => typeof s === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(s as string) && (s as string).length < 7_000_000);
      if (!imgs.length) return j({ error: "bad_request" }, 400);
      const content: any[] = imgs.map((s: string) => ({ type: "image", source: { type: "base64", media_type: s.slice(5, s.indexOf(";")), data: s.slice(s.indexOf(",") + 1) } }));
      content.push({ type: "text", text: `Auf diesen Fotos oder Screenshots stehen ein oder mehrere Rezepte (die Bilder gehören in dieser Reihenfolge zusammen). Gib jedes Rezept einzeln im Schema zurück. Ist kein Rezept zu erkennen, gib eine leere Liste zurück.\n\n${RULES}${knownTxt}` });
      const res = await ask(client, model, content, SCHEMA_RECIPES, 16000);
      return j({ recipes: res.data.recipes || [], usage: res.usage });
    }
    return j({ error: "bad_request" }, 400);
  } catch (e: any) {
    if (e?.code) return j({ error: e.code }, 422);
    if (e instanceof Anthropic.AuthenticationError) return j({ error: "bad_key" }, 502);
    if (e instanceof Anthropic.RateLimitError) return j({ error: "rate_limited" }, 429);
    if (e instanceof Anthropic.APIError) return j({ error: "api_error", status: (e as any).status ?? null, detail: String((e as any).message || "").slice(0, 300) }, 502);
    return j({ error: "server_error", detail: String(e?.message || e).slice(0, 200) }, 500);
  }
});
