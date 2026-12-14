// ChatShop Worker - SaaS multi-loja
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/?/, '').replace(/\/$/, '') || 'store';
    const loja = url.searchParams.get('loja') || '';
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization" };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    const json = (o,s=200)=> new Response(JSON.stringify(o),{status:s,headers:{"Content-Type":"application/json",...cors}});
    try {
      if (path === 'criar-loja' && request.method === 'POST') {
        const b = await request.json();
        const name=(b.storeName||'').trim(); const ownerName=(b.ownerName||'').trim(); const email=(b.email||'').trim().toLowerCase(); const password=b.password||''; const whatsapp=(b.whatsapp||'').trim();
        if(!name||!ownerName||!email||!password) return json({error:'Preencha nome da loja, seu nome, email e senha.'},400);
        const slug = slugify(name);
        if(env.DB){
          const ex = await env.DB.prepare("SELECT id FROM stores WHERE slug=?").bind(slug).first();
          if(ex) return json({error:'Esse nome de loja ja existe.'},400);
          const uid=crypto.randomUUID(); const sid=crypto.randomUUID(); const ph=await sha256(password);
          await env.DB.prepare("INSERT INTO users (id,name,email,password_hash,whatsapp) VALUES (?,?,?,?,?)").bind(uid,ownerName,email,ph,whatsapp).run();
          await env.DB.prepare("INSERT INTO stores (id,owner_id,slug,name,whatsapp) VALUES (?,?,?,?,?)").bind(sid,uid,slug,name,whatsapp).run();
          try{ await env.DB.prepare("INSERT INTO store_config (store_id, nomeLoja) VALUES (?,?)").bind(sid,name).run(); }catch(e){}
        }
        return json({ok:true, slug, storeUrl:'/?loja='+encodeURIComponent(name)});
      }
      if (path === 'upload' && request.method === 'POST') {
        const fd = await request.formData(); const file = fd.get('file');
        if(!file) return json({error:'Sem arquivo'},400);
        const key = `lojas/${slugify(loja||'geral')}/${Date.now()}-${file.name}`;
        if(env.R2) await env.R2.put(key, file.stream(), {httpMetadata:{contentType:file.type}});
        const publicUrl = env.R2_PUBLIC_URL ? `${env.R2_PUBLIC_URL}/${key}` : `/r2/${key}`;
        return json({ok:true, url: publicUrl, key});
      }
      if (path === 'store' && request.method === 'GET') {
        if(!env.DB) return json({produtos:[], paginas:[], config:{nomeLoja: loja || 'Sua Loja'}});
        const store = await env.DB.prepare("SELECT * FROM stores WHERE slug=? OR name=?").bind(slugify(loja), loja).first();
        let produtos=[]; let paginas=[]; let config={nomeLoja: loja || 'Sua Loja'};
        if(store){
          const pr = await env.DB.prepare("SELECT * FROM products WHERE store_id=? ORDER BY id DESC").bind(store.id).all();
          produtos=(pr.results||[]).map(p=>({id:p.id, nome:p.name, preco:Number(p.price||0), descricao:p.description||'', tamanhos: safeJson(p.sizes,['P','M','G']), cores: safeJson(p.colors,[]), imagens: safeJson(p.images,[]), faqs: safeJson(p.faqs,[])}));
          try{ const cf = await env.DB.prepare("SELECT * FROM store_config WHERE store_id=?").bind(store.id).first(); if(cf) config={nomeLoja: cf.nomeLoja||store.name, logo: cf.logo||'', banner: cf.banner||'', popupProdutoId: cf.popupProdutoId||null, bumpProdutoId: cf.bumpProdutoId||null, bumpPreco: Number(cf.bumpPreco||0)}; }catch(e){}
        }
        return json({produtos, paginas, config});
      }
      if (path === 'config' && request.method === 'POST') {
        const b = await request.json();
        if(env.DB){
          const store = await env.DB.prepare("SELECT * FROM stores WHERE slug=? OR name=?").bind(slugify(loja), loja).first();
          if(store){
            if(b.nomeLoja) await env.DB.prepare("UPDATE stores SET name=? WHERE id=?").bind(b.nomeLoja, store.id).run();
            const ex = await env.DB.prepare("SELECT store_id FROM store_config WHERE store_id=?").bind(store.id).first();
            if(!ex) await env.DB.prepare("INSERT INTO store_config (store_id, nomeLoja, bumpProdutoId, bumpPreco, popupProdutoId) VALUES (?,?,?,?,?)").bind(store.id, b.nomeLoja||store.name, b.bumpProdutoId||null, b.bumpPreco||0, b.popupProdutoId||null).run();
            else {
              if(b.bumpProdutoId!==undefined) await env.DB.prepare("UPDATE store_config SET bumpProdutoId=?, bumpPreco=? WHERE store_id=?").bind(b.bumpProdutoId, b.bumpPreco||0, store.id).run();
              if(b.nomeLoja) await env.DB.prepare("UPDATE store_config SET nomeLoja=? WHERE store_id=?").bind(b.nomeLoja, store.id).run();
            }
          }
        }
        return json({ok:true});
      }
      return json({error:'Rota nao encontrada: '+path},404);
    } catch(e){ return json({error:e.message},500); }
  }
};
function safeJson(t, def){ try{ const v=JSON.parse(t||''); return Array.isArray(v)?v:def; }catch(e){ return def; } }
function slugify(t){ return (t||'').toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,40); }
async function sha256(t){ const b=await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)); return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join(""); }
