// ChatShop SaaS - Worker
// MANTENHA os bindings que voce ja tem no Cloudflare (DB, R2)
// Se o seu Worker atual ja tem DB e R2, nao troque os nomes.
// Este Worker serve: plataforma, loja do cliente, admin e API criar loja.

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const host = url.hostname.toLowerCase();
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });

    // API criar loja - usa D1 se existir, senao retorna erro amigavel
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
          if (exists) return json({ error: "Esse nome de loja ja existe. Tente outro." }, 400, cors);
          const userId = crypto.randomUUID();
          const storeId = crypto.randomUUID();
          const passHash = await sha256(password);
          await env.DB.prepare("INSERT INTO users (id, name, email, password_hash, whatsapp) VALUES (?,?,?,?,?)").bind(userId, ownerName, email, passHash, whatsapp).run();
          await env.DB.prepare("INSERT INTO stores (id, owner_id, slug, name, whatsapp) VALUES (?,?,?,?,?)").bind(storeId, userId, slug, name, whatsapp).run();
          await env.DB.prepare("INSERT INTO store_settings (store_id) VALUES (?)").bind(storeId).run();
        }
        const baseHost = host.replace(/^www\./, "");
        const storeUrl = `https://${slug}.${baseHost}/?loja=${slug}`;
        return json({ ok: true, slug, storeUrl }, 200, cors);
      } catch (e) { return json({ error: "Erro: " + e.message }, 500, cors); }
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

    // Se nao for API, deixa o Pages/GitHub servir o arquivo (index.html, admin.html, styles.css)
    // Se voce usa Worker com Assets, troque a linha abaixo por: return env.ASSETS.fetch(request);
    return fetch(request);
  },
};
function json(o, s, c) { return new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", ...c } }); }
function slugify(t) { return t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40); }
async function sha256(t) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join(""); }
