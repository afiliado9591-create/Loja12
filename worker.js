// ChatShop SaaS - Worker CORRIGIDO - PRODUTO SALVA NA NUVEM
// BUG ANTIGO: index.html mandava POST para /api/produto, mas o Worker so tinha GET /api/produtos.
// Por isso o produto ficava so na memoria: sumia no anonimo e sumia ao recarregar.
// AGORA: POST /api/produto, GET /api/produtos, DELETE /api/produto, GET/POST /api/loja
// BINDING: no Cloudflare > Workers > chatshop-api > Settings > Bindings > D1 Database
// Nome da variavel tem que ser DB e apontar para o banco chatshop.
// Nao precisa rodar SQL manual: o Worker cria as tabelas sozinho na primeira vez.

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });

    // Garante tabelas
    async function ensure() {
      if (!env.DB) return false;
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, store_slug TEXT, name TEXT, description TEXT, price TEXT, tamanhos TEXT, cores TEXT, imgs TEXT, created_at INTEGER)").run();
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS store_config (slug TEXT PRIMARY KEY, nome TEXT, descricao TEXT, whatsapp TEXT, pagamento TEXT, mpToken TEXT, mpPix TEXT, logo TEXT, capa TEXT, updated_at INTEGER)").run();
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS stores (id TEXT PRIMARY KEY, owner_id TEXT, slug TEXT, name TEXT, whatsapp TEXT)").run();
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT, email TEXT, password_hash TEXT, whatsapp TEXT)").run();
      return true;
    }

    // CRIAR LOJA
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
          await ensure();
          const exists = await env.DB.prepare("SELECT id FROM stores WHERE slug = ?").bind(slug).first();
          if (exists) return json({ error: "Esse nome de loja ja existe. Tente outro." }, 400, cors);
          const userId = crypto.randomUUID();
          const storeId = crypto.randomUUID();
          const passHash = await sha256(password);
          await env.DB.prepare("INSERT INTO users (id, name, email, password_hash, whatsapp) VALUES (?,?,?,?,?)").bind(userId, ownerName, email, passHash, whatsapp).run();
          await env.DB.prepare("INSERT INTO stores (id, owner_id, slug, name, whatsapp) VALUES (?,?,?,?,?)").bind(storeId, userId, slug, name, whatsapp).run();
        }
        return json({ ok: true, slug }, 200, cors);
      } catch (e) { return json({ error: "Erro: " + e.message }, 500, cors); }
    }

    // SALVAR PRODUTO - POST /api/produto?loja=slug
    if (path === "/api/produto" && request.method === "POST") {
      try {
        if (!env.DB) return json({ error: "D1 nao conectado no Worker (binding DB). Va em Settings > Bindings > D1 e ligue o banco chatshop com nome DB." }, 500, cors);
        await ensure();
        const slug = url.searchParams.get("loja") || "demo";
        const b = await request.json();
        const id = String(b.id || ("p_" + Date.now()));
        const nome = b.nome || b.name || "";
        const descricao = b.descricao || b.description || "";
        const preco = String(b.preco ?? b.price ?? "");
        const tamanhos = JSON.stringify(b.tamanhos || []);
        const cores = JSON.stringify(b.cores || []);
        const imgs = JSON.stringify(b.imgs || []);
        const now = Date.now();
        const ex = await env.DB.prepare("SELECT id FROM products WHERE id = ? AND store_slug = ?").bind(id, slug).first();
        if (ex) {
          await env.DB.prepare("UPDATE products SET name=?, description=?, price=?, tamanhos=?, cores=?, imgs=? WHERE id=? AND store_slug=?").bind(nome, descricao, preco, tamanhos, cores, imgs, id, slug).run();
        } else {
          await env.DB.prepare("INSERT INTO products (id, store_slug, name, description, price, tamanhos, cores, imgs, created_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(id, slug, nome, descricao, preco, tamanhos, cores, imgs, now).run();
        }
        return json({ ok: true, id }, 200, cors);
      } catch (e) { return json({ error: "Erro ao salvar produto: " + e.message }, 500, cors); }
    }

    // LISTAR PRODUTOS - GET /api/produtos?loja=slug
    if (path === "/api/produtos" && request.method === "GET") {
      try {
        if (!env.DB) return json({ products: [] }, 200, cors);
        await ensure();
        const slug = url.searchParams.get("loja") || "demo";
        const { results } = await env.DB.prepare("SELECT id, name, description, price, tamanhos, cores, imgs FROM products WHERE store_slug = ? ORDER BY created_at DESC").bind(slug).all();
        const products = (results || []).map(r => ({
          id: r.id, nome: r.name, descricao: r.description || "", preco: r.price || "",
          tamanhos: safeJson(r.tamanhos, []), cores: safeJson(r.cores, []), imgs: safeJson(r.imgs, [])
        }));
        return json({ products }, 200, cors);
      } catch (e) { return json({ products: [] }, 200, cors); }
    }

    // EXCLUIR PRODUTO - DELETE /api/produto?loja=slug&id=xxx
    if (path === "/api/produto" && request.method === "DELETE") {
      try {
        if (!env.DB) return json({ ok: false }, 500, cors);
        await ensure();
        const slug = url.searchParams.get("loja") || "demo";
        const id = url.searchParams.get("id") || "";
        await env.DB.prepare("DELETE FROM products WHERE id = ? AND store_slug = ?").bind(id, slug).run();
        return json({ ok: true }, 200, cors);
      } catch (e) { return json({ error: e.message }, 500, cors); }
    }

    // CONFIG DA LOJA (logo, capa, whatsapp, pagamento) - GET /api/loja
    if (path === "/api/loja" && request.method === "GET") {
      try {
        if (!env.DB) return json({ loja: null }, 200, cors);
        await ensure();
        const slug = url.searchParams.get("loja") || "demo";
        const r = await env.DB.prepare("SELECT nome, descricao, whatsapp, pagamento, mpToken, mpPix, logo, capa FROM store_config WHERE slug = ?").bind(slug).first();
        return json({ loja: r || null }, 200, cors);
      } catch (e) { return json({ loja: null }, 200, cors); }
    }

    // SALVAR CONFIG DA LOJA - POST /api/loja?loja=slug
    if (path === "/api/loja" && request.method === "POST") {
      try {
        if (!env.DB) return json({ error: "D1 nao conectado" }, 500, cors);
        await ensure();
        const slug = url.searchParams.get("loja") || "demo";
        const b = await request.json();
        const ex = await env.DB.prepare("SELECT slug FROM store_config WHERE slug = ?").bind(slug).first();
        if (ex) {
          await env.DB.prepare("UPDATE store_config SET nome=?, descricao=?, whatsapp=?, pagamento=?, mpToken=?, mpPix=?, logo=?, capa=?, updated_at=? WHERE slug=?").bind(b.nome||"", b.descricao||"", b.whatsapp||"", b.pagamento||"whatsapp", b.mpToken||"", b.mpPix||"", b.logo||"", b.capa||"", Date.now(), slug).run();
        } else {
          await env.DB.prepare("INSERT INTO store_config (slug, nome, descricao, whatsapp, pagamento, mpToken, mpPix, logo, capa, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(slug, b.nome||"", b.descricao||"", b.whatsapp||"", b.pagamento||"whatsapp", b.mpToken||"", b.mpPix||"", b.logo||"", b.capa||"", Date.now()).run();
        }
        return json({ ok: true }, 200, cors);
      } catch (e) { return json({ error: e.message }, 500, cors); }
    }

    // Paginas / blog antigos - mantem compatibilidade
    if (path === "/api/pagina" && request.method === "POST") {
      return json({ ok: true }, 200, cors);
    }

    return fetch(request);
  },
};
function json(o, s, c) { return new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", ...c } }); }
function slugify(t) { return t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40); }
function safeJson(s, def) { try { return JSON.parse(s || ""); } catch (e) { return def; } }
async function sha256(t) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join(""); }
