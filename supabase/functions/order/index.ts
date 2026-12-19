// Orders from the landing page https://yousoft.site/anaket-el-muslim/pack-parfumes-6-1/
// (pack of 6 men's perfumes, 30 ml each, 2900 DA + ZR delivery price).
//
// GET  ?                    -> {ok, wilayas:[{id, code, name, price}]}
// GET  ?wilaya=<uuid>       -> {ok, communes:[{id, name, price}], desks:[{id, name, street, commune, price}]}
//                              communes: home delivery (price null = none); desks: ZR offices (stop desk)
// POST {name, phone, qty, delivery:'home', commune_id}  or  {..., delivery:'office', desk_id}  (+ website?, test?)
//                           -> {ok:true, ref, total, delivery}  or {ok:false, error}
//
// Each order: saved in public.orders, sent to ZR Express as a parcel for home or
// office (pickup-point) delivery (state "Commande reçue": you confirm it by phone, then move it to
// "ready to dispatch" in ZR), and a Telegram message to you.
// The same phone again within 30 minutes: no second parcel, one short Telegram note.
// test:true -> saved and sent to Telegram marked TEST, never sent to ZR.
// "website" is a hidden field: bots fill it, people don't.
//
// Secrets (Supabase > Edge Functions > Secrets): ZR_API_KEY, ZR_TENANT_ID,
// TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID. SUPABASE_URL and the server key
// (SUPABASE_SECRET_KEYS or SUPABASE_SERVICE_ROLE_KEY) are provided by Supabase.
// Deploy with "Verify JWT" OFF: the page is public and sends no key.

const PRODUCT = 'باك 6 عطور رجالية 30 مل';
const PRICE = 2900;
const MAX_QTY = 5;
const ZR = 'https://api.zrexpress.app/api/v1';
const CACHE_MS = 6 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const env = (k: string) => Deno.env.get(k) ?? '';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const reply = (value: unknown, status = 200, cache = 'no-store') =>
  new Response(JSON.stringify(value), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache },
  });

// ---------- ZR Express ----------

function zr(path: string, init: RequestInit = {}, ms = 15000) {
  return fetch(ZR + path, {
    ...init,
    signal: AbortSignal.timeout(ms),
    headers: {
      'Content-Type': 'application/json', Accept: 'application/json',
      'X-Api-Key': env('ZR_API_KEY'), 'X-Tenant': env('ZR_TENANT_ID'),
    },
  });
}

type Wilaya = { id: string; code: number; name: string; price: number | null };
type Commune = { id: string; w: string; name: string; price: number | null };
type Desk = { id: string; w: string; district: string; name: string; street: string; commune: string; price: number };
type Cache = {
  at: number; wilayas: Wilaya[]; byWilaya: Map<string, Commune[]>; communes: Map<string, Commune>; wById: Map<string, Wilaya>;
  desksByWilaya: Map<string, Desk[]>; desks: Map<string, Desk>;
};
let cache: Cache | null = null;
let loading: Promise<Cache> | null = null;

// The buyer pays ZR's delivery price rounded down to the hundred (580 -> 500, 1280 -> 1200);
// the shop pays the difference. Used for the form, the total and the amount sent to ZR.
const roundDown = (v: number) => Math.floor(Math.round(v) / 100) * 100;

async function loadTerritories() {
  // deno-lint-ignore no-explicit-any
  const items: any[] = [];
  for (let page = 1; page <= 5; page++) {
    const r = await zr('/territories/search', {
      method: 'POST', body: JSON.stringify({ pageNumber: page, pageSize: 1000, orderBy: ['code asc'] }),
    });
    if (!r.ok) throw Error('territories ' + r.status);
    const d = await r.json();
    items.push(...(d.items ?? []));
    if (!d.hasNext) break;
  }
  const r = await zr('/delivery-pricing/rates');
  if (!r.ok) throw Error('rates ' + r.status);
  const d = await r.json();
  const home = new Map<string, number>();
  const office = new Map<string, number>();
  for (const x of d.rates ?? []) {
    for (const [type, map] of [['home', home], ['pickup-point', office]] as const) {
      // deno-lint-ignore no-explicit-any
      const p = (x.deliveryPrices ?? []).find((p: any) => p.deliveryType === type);
      const v = typeof p?.discountedPrice === 'number' ? p.discountedPrice : p?.price;
      if (typeof v === 'number' && v >= 0) map.set(x.toTerritoryId, roundDown(v));
    }
  }
  const wilayas: Wilaya[] = [];
  const wById = new Map<string, Wilaya>();
  const wHome = new Map<string, boolean>();
  for (const t of items) {
    if (t.level !== 'wilaya' || !UUID.test(t.id)) continue;
    const ok = t.delivery?.hasHomeDelivery !== false;
    const w = { id: t.id, code: t.code, name: t.nameArabic || t.name, price: ok ? home.get(t.id) ?? null : null };
    wilayas.push(w); wById.set(w.id, w); wHome.set(w.id, ok);
  }
  const byWilaya = new Map<string, Commune[]>();
  const communes = new Map<string, Commune>();
  for (const t of items) {
    if (t.level !== 'commune' || !UUID.test(t.id) || !wById.has(t.parentId)) continue;
    const w = wById.get(t.parentId)!;
    const ok = t.delivery?.hasHomeDelivery !== false && wHome.get(w.id);
    const c = { id: t.id, w: w.id, name: t.nameArabic || t.name, price: ok ? home.get(t.id) ?? w.price : null };
    communes.set(c.id, c);
    if (!byWilaya.has(w.id)) byWilaya.set(w.id, []);
    byWilaya.get(w.id)!.push(c);
  }
  for (const list of byWilaya.values()) list.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  wilayas.sort((a, b) => a.code - b.code);

  // ZR offices where the buyer can collect the parcel (stop desk). Price: the office's
  // commune rate, else its wilaya rate.
  const desksByWilaya = new Map<string, Desk[]>();
  const desks = new Map<string, Desk>();
  for (let page = 1; page <= 5; page++) {
    const r = await zr('/hubs/search', { method: 'POST', body: JSON.stringify({ pageNumber: page, pageSize: 100 }) });
    if (!r.ok) throw Error('hubs ' + r.status);
    const h = await r.json();
    for (const x of h.items ?? []) {
      const a = x.address ?? {};
      const wid = String(a.cityTerritoryId ?? '').toLowerCase();
      const did = String(a.districtTerritoryId ?? '').toLowerCase();
      if (!x.isPickupPoint || x.isVisible === false || !UUID.test(x.id) || !wById.has(wid) || !UUID.test(did)) continue;
      const price = office.get(did) ?? office.get(wid);
      if (typeof price !== 'number') continue;
      const ar = String(x.name ?? '').match(/[\u0600-\u06ff].*$/)?.[0]?.trim();
      const desk = {
        id: x.id.toLowerCase(), w: wid, district: did, name: ar || String(x.name ?? 'مكتب ZR'),
        street: String(a.street ?? '').slice(0, 120), commune: communes.get(did)?.name ?? String(a.district ?? ''), price,
      };
      desks.set(desk.id, desk);
      if (!desksByWilaya.has(wid)) desksByWilaya.set(wid, []);
      desksByWilaya.get(wid)!.push(desk);
    }
    if (!h.hasNext) break;
  }
  for (const list of desksByWilaya.values()) list.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  return { at: Date.now(), wilayas, byWilaya, communes, wById, desksByWilaya, desks };
}

async function territories() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache;
  loading ??= loadTerritories().finally(() => { loading = null; });
  cache = await loading;
  return cache!;
}

// ---------- database (service key, table public.orders, closed to the public) ----------

// New projects give secret keys (sb_secret_..., in SUPABASE_SECRET_KEYS); older
// ones the service_role JWT. A sb_secret_ key goes only in the apikey header.
function serverKey() {
  try {
    const keys = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}');
    const k = keys.default ?? Object.values(keys)[0];
    if (typeof k === 'string' && k) return k;
  } catch { /* fall back */ }
  return env('SUPABASE_SERVICE_ROLE_KEY');
}

function db(path: string, init: RequestInit = {}) {
  const key = serverKey();
  const auth: Record<string, string> = key.startsWith('sb_') ? {} : { Authorization: 'Bearer ' + key };
  return fetch(env('SUPABASE_URL') + '/rest/v1/' + path, {
    ...init,
    signal: AbortSignal.timeout(10000),
    headers: {
      apikey: key, ...auth, 'Content-Type': 'application/json',
      Prefer: 'return=minimal', ...(init.headers ?? {}),
    },
  });
}

// ---------- Telegram ----------

async function telegram(text: string) {
  const token = env('TELEGRAM_BOT_TOKEN');
  const chat = env('TELEGRAM_CHAT_ID');
  if (!token || !chat) return false;
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
    });
    return r.ok;
  } catch { return false; }
}

// ---------- checks ----------

function cleanText(v: unknown, min: number, max: number) {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim();
  return s.length >= min && s.length <= max && !/[\u0000-\u001f\u007f<>]/.test(s) ? s : null;
}

function cleanPhone(v: unknown) {
  if (typeof v !== 'string') return null;
  let p = v.replace(/[\s.\-()]/g, '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  if (p.startsWith('+213')) p = '0' + p.slice(4);
  else if (p.startsWith('00213')) p = '0' + p.slice(5);
  else if (p.startsWith('213') && p.length === 12) p = '0' + p.slice(3);
  return /^0[5-7]\d{8}$/.test(p) || /^0[2-4]\d{7}$/.test(p) ? p : null;
}

const dzd = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' دج';

function newRef() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = crypto.getRandomValues(new Uint8Array(6));
  return 'AM-' + Array.from(b, (x) => abc[x % abc.length]).join('');
}

// A few orders per address per 10 minutes, per running copy of the function.
const hits = new Map<string, number[]>();
function tooMany(ip: string) {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < 10 * 60 * 1000);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 6;
}

// ---------- handler ----------

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  if (req.method === 'GET') {
    try {
      const t = await territories();
      const w = new URL(req.url).searchParams.get('wilaya');
      if (w) {
        if (!UUID.test(w) || !t.wById.has(w.toLowerCase())) return reply({ ok: false, error: 'invalid' }, 400);
        const communes = (t.byWilaya.get(w.toLowerCase()) ?? []).map(({ id, name, price }) => ({ id, name, price }));
        const desks = (t.desksByWilaya.get(w.toLowerCase()) ?? []).map(({ id, name, street, commune, price }) => ({ id, name, street, commune, price }));
        return reply({ ok: true, communes, desks }, 200, 'public, max-age=3600');
      }
      return reply({ ok: true, wilayas: t.wilayas }, 200, 'public, max-age=3600');
    } catch (e) {
      console.error('territories failed', String(e));
      return reply({ ok: false, error: 'unavailable' }, 503);
    }
  }

  if (req.method !== 'POST') return reply({ ok: false, error: 'method' }, 405);

  // deno-lint-ignore no-explicit-any
  let body: any;
  try {
    const text = await req.text();
    if (text.length > 4000) throw Error('large');
    body = JSON.parse(text);
  } catch { return reply({ ok: false, error: 'invalid' }, 400); }
  if (!body || typeof body !== 'object') return reply({ ok: false, error: 'invalid' }, 400);

  // A bot filled the hidden field: answer like a success, do nothing.
  if (typeof body.website === 'string' && body.website.trim()) return reply({ ok: true, ref: newRef() });

  const name = cleanText(body.name, 2, 80);
  const phone = cleanPhone(body.phone);
  const toOffice = body.delivery === 'office';
  const placeId = toOffice ? body.desk_id : body.commune_id;
  const pickedId = typeof placeId === 'string' && UUID.test(placeId) ? placeId.toLowerCase() : null;
  const qty = Number.isInteger(body.qty) && body.qty >= 1 && body.qty <= MAX_QTY ? body.qty : null;
  const test = body.test === true;
  if (!name || !phone || !pickedId || !qty) return reply({ ok: false, error: 'invalid' }, 400);

  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  if (tooMany(ip)) return reply({ ok: false, error: 'too_many' }, 429);

  let t;
  try { t = await territories(); } catch (e) {
    console.error('territories failed', String(e));
    return reply({ ok: false, error: 'unavailable' }, 503);
  }
  const desk = toOffice ? t.desks.get(pickedId) : undefined;
  // For an office, the parcel's address is the office's commune.
  const c = t.communes.get(desk ? desk.district : pickedId);
  if (!c || (toOffice && !desk)) return reply({ ok: false, error: 'invalid' }, 400);
  const w = t.wById.get(c.w)!;
  const delivery = desk ? desk.price : c.price;
  const placeText = desk ? `${desk.name} (${desk.commune}${desk.street ? '، ' + desk.street : ''})` : c.name;
  const total = PRICE * qty + (delivery ?? 0);
  const wilayaText = `${String(w.code).padStart(2, '0')} - ${w.name}`;
  const intl = '+213' + phone.slice(1);
  const tag = test ? 'TEST ' : '';

  // Same phone in the last 30 minutes: keep the first order.
  try {
    const since = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const r = await db(`orders?select=ref&phone=eq.${phone}&created_at=gte.${encodeURIComponent(since)}&order=created_at.desc&limit=1`, { method: 'GET' });
    const rows = r.ok ? await r.json() : [];
    if (rows.length) {
      await telegram(`🔁 ${tag}نفس الزبون عاود بعث الطلب (${rows[0].ref})\nالاسم: ${name}\nالهاتف: ${phone}\nما تزادش طرد ثاني في ZR.`);
      return reply({ ok: true, ref: rows[0].ref, total, delivery, duplicate: true });
    }
  } catch (e) { console.error('dedupe failed', String(e)); }

  const ref = newRef();
  let saved = false;
  try {
    const r = await db('orders', {
      method: 'POST',
      body: JSON.stringify({
        ref, name, phone, wilaya: wilayaText, commune: c.name, wilaya_id: w.id, commune_id: c.id,
        delivery_type: desk ? 'office' : 'home', desk_id: desk?.id ?? null, desk: desk ? placeText : null,
        qty, product_dzd: PRICE * qty, delivery_dzd: delivery, total_dzd: total, test,
      }),
    });
    saved = r.ok;
    if (!r.ok) console.error('insert failed', r.status, await r.text());
  } catch (e) { console.error('insert failed', String(e)); }

  // ZR Express parcel (home or office delivery).
  let zrStatus = 'skipped';
  let zrLine = '';
  let parcelId: string | null = null;
  let tracking: string | null = null;
  let zrError: string | null = null;
  if (test) {
    zrLine = '🧪 طلب تجريبي: ما تبعثش لـ ZR.';
  } else if (delivery === null) {
    zrError = 'no home delivery';
    zrLine = '⚠️ ما كاش توصيل للدار لهذي البلدية في ZR: زيد الطرد بيدك (مكتب ZR).';
  } else if (!env('ZR_API_KEY') || !env('ZR_TENANT_ID')) {
    zrError = 'zr not configured';
    zrLine = '⚠️ مفتاح ZR ماهوش مسجّل: زيد الطرد بيدك.';
  } else {
    try {
      const r = await zr('/parcels', {
        method: 'POST',
        body: JSON.stringify({
          customer: { customerId: crypto.randomUUID(), name, phone: { number1: intl } },
          deliveryAddress: { cityTerritoryId: w.id, districtTerritoryId: c.id },
          ...(desk ? { hubId: desk.id } : {}),
          orderedProducts: [{ productName: PRODUCT, unitPrice: PRICE, quantity: qty, stockType: 'none' }],
          amount: total,
          description: `${PRODUCT} × ${qty}`,
          deliveryType: desk ? 'pickup-point' : 'home',
          externalId: ref,
        }),
      }, 20000);
      const d = await r.json().catch(() => null);
      if (r.ok && typeof d?.id === 'string') {
        zrStatus = 'created';
        parcelId = d.id;
        try {
          const g = await zr(`/parcels/${parcelId}`, { method: 'GET' }, 6000);
          const p = g.ok ? await g.json() : null;
          if (typeof p?.trackingNumber === 'string') tracking = p.trackingNumber;
        } catch { /* tracking is optional */ }
        zrLine = `✅ تزاد في ZR Express${tracking ? ': ' + tracking : ''} (أكّد مع الزبون، ومن بعد حطّو "prêt à expédier").`;
      } else {
        zrStatus = 'refused';
        const parts: string[] = [];
        if (Array.isArray(d?.errors)) {
          for (const e of d.errors) { if (typeof e?.description === 'string') parts.push(e.description); }
        } else if (d?.errors && typeof d.errors === 'object') {
          for (const l of Object.values(d.errors)) { if (Array.isArray(l)) parts.push(...l.filter((x) => typeof x === 'string')); }
        }
        zrError = (parts.join(' · ') || d?.detail || d?.title || `HTTP ${r.status}`).slice(0, 300);
        zrLine = `⚠️ ZR رفض الطرد: ${zrError}\nزيدو بيدك.`;
      }
    } catch (e) {
      zrStatus = 'unknown';
      zrError = String(e).slice(0, 300);
      zrLine = `⚠️ ZR ما جاوبش. شوف في ZR إذا الطرد ${ref} راهو، وإلا زيدو بيدك.`;
    }
  }

  const sent = await telegram([
    `🛒 ${tag}طلب جديد ${ref}`,
    `الاسم: ${name}`,
    `الهاتف: ${phone}`,
    `واتساب: https://wa.me/${intl.slice(1)}`,
    `الولاية: ${wilayaText}`,
    desk ? `🏢 للمكتب: ${placeText}` : `🏠 للدار، البلدية: ${c.name}`,
    `${PRODUCT} × ${qty} = ${dzd(PRICE * qty)}`,
    `التوصيل ${desk ? 'للمكتب' : 'للدار'}: ${delivery === null ? 'غير متوفر' : dzd(delivery)}`,
    `المجموع: ${dzd(total)}، الدفع عند الاستلام`,
    zrLine,
    saved ? '' : '⚠️ الطلب ما تسجّلش في قاعدة البيانات.',
  ].filter(Boolean).join('\n'));

  if (saved) {
    try {
      await db(`orders?ref=eq.${ref}`, {
        method: 'PATCH',
        body: JSON.stringify({ zr_status: zrStatus, zr_parcel_id: parcelId, zr_tracking: tracking, zr_error: zrError, telegram_ok: sent }),
      });
    } catch (e) { console.error('update failed', String(e)); }
  }

  // Nothing kept anywhere: tell the buyer so they can call instead.
  if (!saved && !sent && zrStatus !== 'created') return reply({ ok: false, error: 'not_saved' }, 503);
  return reply({ ok: true, ref, total, delivery });
});
