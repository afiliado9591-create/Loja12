// ChatShop igual a Dridalia - Worker
// Mantem seus bindings DB e R2. Nao troque os nomes.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });

    // UPLOAD DE IMAGEM -> R2
    if (path === "/api/upload" && request.method === "POST") {
      try {
        const fd = await request.formData();
        const file = fd.get("file");
        const loja = fd.get("loja") || "geral";
        if (!file) return json({ error: "Sem arquivo" }, 400, cors);
        const key = `lojas/${loja}/${Date.now()}-${file.name}`;
        if (env.R2) await env.R2.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
        return json({ ok: true, key, url: "/r2/" + key }, 200, cors);
      } catch (e) { return json({ error: e.message }, 500, cors); }
    }

    if (path === "/api/criar-loja" && request.method === "POST") {
      try {
        const b = await request.json();
        const name = (b.storeName || "").trim();
        const ownerName = (b.ownerName || "").trim();
        const email = (b.email || "").trim().toLowerCase();
        const password = b.password || "";
        const whatsapp = (b.whatsapp || "").trim();
        if (!name || !ownerName || !email || !password) return json({ error: "Preencha nome da loja, seu nome, email e senha." }, 400, cors);
        const slug = slugify(name);
        if (env.DB) {
          const exists = await env.DB.prepare("SELECT id FROM stores WHERE slug = ?").bind(slug).first();
          if (exists) return json({ error: "Esse nome de loja ja existe." }, 400, cors);
          const userId = crypto.randomUUID(); const storeId = crypto.randomUUID();
          const passHash = await sha256(password);
          await env.DB.prepare("INSERT INTO users (id, name, email, password_hash, whatsapp) VALUES (?,?,?,?,?)").bind(userId, ownerName, email, passHash, whatsapp).run();
          await env.DB.prepare("INSERT INTO stores (id, owner_id, slug, name, whatsapp) VALUES (?,?,?,?,?)").bind(storeId, userId, slug, name, whatsapp).run();
          await env.DB.prepare("INSERT INTO store_settings (store_id) VALUES (?)").bind(storeId).run();
        }
        return json({ ok: true, slug, storeUrl: "/?loja=" + slug }, 200, cors);
      } catch (e) { return json({ error: e.message }, 500, cors); }
    }

    if (path === "/api/produtos") {
      const slug = url.searchParams.get("loja") || "demo";
      if (env.DB) {
        try {
          const { results } = await env.DB.prepare("SELECT id, name, price_cents, description, image_key FROM products WHERE store_id IN (SELECT id FROM stores WHERE slug = ?) AND active = 1 ORDER BY created_at DESC").bind(slug).all();
          return json({ products: results || [] }, 200, cors);
        } catch (e) {}
      }
      return json({ products: [] }, 200, cors);
    }
    return fetch(request);
  },
};
function json(o,s,c){ return new Response(JSON.stringify(o), {status:s, headers:{"Content-Type":"application/json", ...c}}); }
function slugify(t){ return t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,40); }
async function sha256(t){ const b=await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)); return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join(""); }
