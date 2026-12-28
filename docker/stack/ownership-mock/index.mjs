// Local stand-in for the AlteredOwnership service (OWNERSHIP_API_URL), for the local / CI stack only.
// Zero-dependency Node 22 ESM port of the legacy PHP mock: answers the alt-art and collection endpoints
// proxied by AlteredCore (/api/v1/services/ownership, /api/ownership/*, /api/cards/*), with families
// built from the production CardApi. State and 24h cards cache live under /tmp/ownership-mock.
//
//   node index.mjs

import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const CARD_API = 'https://cardapi.altered.re';
const GROUPS_PER_PAGE = 100; // the most CardApi gives
const STATE_DIR = '/tmp/ownership-mock';
const PORT = Number(process.env.PORT || 8080);

// Standard IEEE 802.3 CRC32 (matches PHP crc32() unsigned values).
const CRC32_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(str) {
  const buf = Buffer.from(str, 'utf8');
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function md5(str) {
  return createHash('md5').update(str).digest('hex');
}

function mockUser(req) {
  const auth = String(req.headers.authorization || '');
  const m = auth.match(/^Bearer\s+[^.]+\.([^.]+)\./);
  if (m) {
    try {
      const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
      const claims = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
      if (typeof claims?.sub === 'string') {
        const clean = claims.sub.replace(/[^A-Za-z0-9-]/g, '');
        if (clean) return clean;
      }
    } catch {
      // ignore malformed JWT payload in mock
    }
  }
  return 'anonymous';
}

function ensureStateDir() {
  mkdirSync(STATE_DIR, { recursive: true });
}

function readJsonFile(path) {
  try {
    if (!existsSync(path)) return null;
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function state(user) {
  const data = readJsonFile(join(STATE_DIR, `${user}.json`));
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
}

function saveState(user, nextState) {
  ensureStateDir();
  writeFileSync(join(STATE_DIR, `${user}.json`), JSON.stringify(nextState));
}

async function cardApi(pathAndQuery) {
  const cachePath = join(STATE_DIR, `cache-${md5(pathAndQuery)}.json`);
  try {
    if (existsSync(cachePath) && Date.now() - statSync(cachePath).mtimeMs < 86400 * 1000) {
      const cached = readJsonFile(cachePath);
      if (cached) return cached;
    }
  } catch {
    // fall through to network fetch
  }
  try {
    const res = await fetch(`${CARD_API}${pathAndQuery}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return {};
    const raw = await res.text();
    const data = JSON.parse(raw);
    ensureStateDir();
    writeFileSync(cachePath, raw);
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function key3(f) {
  return { familyId: f.familyId, faction: f.faction, rarity: f.rarity };
}

function toFamily(g) {
  const prints = [];
  let base = null;
  for (const c of Array.isArray(g?.cards) ? g.cards : []) {
    const ref = String(c?.reference || '');
    const variation = String(c?.variation || '');
    if (variation === 'serialized' || ref === '') continue;
    // By the reference: `variation` was `standard` for the DUSTERTOP promos.
    if (/^ALT_[^_]+_[AP]_/.test(ref)) {
      prints.push({ reference: ref, alt: true });
    } else if (base === null && /^ALT_[^_]+_B_/.test(ref)) {
      base = ref;
    }
  }
  if (base === null || prints.length === 0) return null;
  prints.unshift({ reference: base, alt: false });

  const slug = String(g?.slug || '');
  const lastDash = slug.lastIndexOf('-');
  const rarity = lastDash >= 0 ? slug.slice(lastDash + 1) : '';
  const faction = g?.faction && typeof g.faction === 'object'
    ? String(g.faction.code || '')
    : String(g?.faction || '');
  const cardType = g?.cardType && typeof g.cardType === 'object'
    ? String(g.cardType.reference || '')
    : String(g?.cardType || '');

  const f = {
    familyId: Number(g?.id || 0),
    faction,
    rarity,
    cardType,
    name: g?.name ?? '',
    slug,
    copies: cardType === 'HERO' || cardType.startsWith('TOKEN') ? 1 : 3,
    prints,
  };
  f.key = `${f.familyId}:${faction}:${rarity}`;
  ensureStateDir();
  writeFileSync(join(STATE_DIR, `family-${f.familyId}.json`), JSON.stringify(f));
  return f;
}

async function familyOf(ref) {
  const p = String(ref).split('_');
  if (p.length !== 6 || !/^\d+$/.test(p[4])) return null;
  const res = await cardApi(`/api/card_groups?cards.reference=${encodeURIComponent(ref)}`);
  const group = Array.isArray(res?.member) ? res.member[0] : null;
  return group ? toFamily(group) : null;
}

function familyById(id) {
  const data = readJsonFile(join(STATE_DIR, `family-${id}.json`));
  return data && typeof data === 'object' ? data : null;
}

function owned(print, user) {
  return print.alt ? crc32(`${user}${print.reference}`) % 4 : null;
}

function options(f, user) {
  const chosen = state(user)?.slots?.[f.key] ?? [];
  const slots = [];
  for (let i = 0; i < f.copies; i++) {
    slots.push({
      slotIndex: i + 1,
      reference: chosen[i] ?? f.prints[0].reference,
      isExplicitChoice: chosen[i] !== undefined,
    });
  }
  return {
    ...key3(f),
    options: f.prints.map((p) => ({ reference: p.reference, ownedQuantity: owned(p, user) })),
    slots,
  };
}

function queryList(params, ...names) {
  const out = [];
  for (const name of names) {
    for (const v of params.getAll(`${name}[]`)) if (v !== '') out.push(v);
    for (const v of params.getAll(name)) if (v !== '') out.push(v);
  }
  return out;
}

async function search(params, user) {
  const types = queryList(params, 'type');
  const factions = queryList(params, 'faction');
  const rarities = queryList(params, 'rarity');
  if (queryList(params, 'cardType').length > 1) {
    return { status: 500, data: { error: 'several cardType' } };
  }
  const name = (params.get('name') || '').trim().toLowerCase();
  const locale = params.get('locale') || 'fr';
  const take = Math.max(1, Math.min(100, Number.parseInt(params.get('take') || '25', 10) || 25));
  const skip = Math.max(0, Number.parseInt(params.get('skip') || '0', 10) || 0);

  let q = `itemsPerPage=${GROUPS_PER_PAGE}&rarity[]=COMMON&rarity[]=RARE`;
  for (const t of types) q += `&cardType[]=${encodeURIComponent(t)}`;
  for (const fc of factions) q += `&faction.code[]=${encodeURIComponent(fc)}`;

  const matched = [];
  let more = true;
  for (let page = 1; more && matched.length <= skip + take; page++) {
    const res = await cardApi(`/api/card_groups?${q}&page=${page}`);
    for (const g of Array.isArray(res?.member) ? res.member : []) {
      const f = toFamily(g);
      if (!f || (rarities.length > 0 && !rarities.includes(f.rarity))) continue;
      let label = f.name;
      if (label && typeof label === 'object') {
        label = label[locale] ?? label.en ?? Object.values(label)[0] ?? '';
      }
      const labelStr = String(label ?? '');
      if (name !== '' && !labelStr.toLowerCase().includes(name)) continue;
      matched.push([f, labelStr]);
    }
    more = page * GROUPS_PER_PAGE < Number(res?.totalItems || 0);
  }

  const families = [];
  const opts = [];
  for (const [f, label] of matched.slice(skip, skip + take)) {
    families.push({ ...key3(f), cardType: f.cardType, name: label, reference: f.prints[0].reference });
    opts.push(options(f, user));
  }
  return {
    status: 200,
    data: { families, options: opts, hasMore: more || matched.length > skip + take },
  };
}

function collectionLines(user) {
  const saved = state(user).collection;
  if (Array.isArray(saved)) return saved;
  const lines = [
    { reference: 'ALT_CORE_B_AX_08_C', quantity: 3, name: 'Récupérateur Axiom', faction: 'AX', rarity: 'COMMON', type: 'CHARACTER', set: 'CORE' },
    { reference: 'ALT_CORE_B_AX_08_R1', quantity: 1, name: 'Récupérateur Axiom', faction: 'AX', rarity: 'RARE', type: 'CHARACTER', set: 'CORE' },
    { reference: 'ALT_CORE_B_AX_15_C', quantity: 2, name: 'Brouilleur Axiom', faction: 'AX', rarity: 'COMMON', type: 'CHARACTER', set: 'CORE' },
    { reference: 'ALT_ALIZE_B_AX_32_R1', quantity: 1, name: 'La Machine dans la Glace', faction: 'AX', rarity: 'RARE', type: 'CHARACTER', set: 'ALIZE' },
    { reference: 'ALT_ALIZE_B_AX_32_U_2', quantity: 1, name: 'La Machine dans la Glace', faction: 'AX', rarity: 'UNIQUE', type: 'CHARACTER', set: 'ALIZE' },
    { reference: 'ALT_CORE_B_BR_10_C', quantity: 3, name: 'Red', faction: 'BR', rarity: 'COMMON', type: 'CHARACTER', set: 'CORE' },
  ];
  return lines.map((l, i) => ({ ...l, id: i + 1 }));
}

function refFields(ref) {
  const p = ref.split('_');
  const rarityMap = { C: 'COMMON', R1: 'RARE', R2: 'RARE', U: 'UNIQUE' };
  return {
    name: ref,
    faction: p[3] ?? '',
    rarity: rarityMap[p[5] ?? ''] ?? 'COMMON',
    type: 'CHARACTER',
    set: p[1] ?? '',
  };
}

function collection(params, user) {
  if (queryList(params, 'cardType').length > 1) {
    return { status: 500, data: { error: 'several cardType' } };
  }
  const ownedLines = collectionLines(user);
  const name = (params.get('name') || '').trim().toLowerCase();
  const filters = [
    ['faction', ['faction']],
    ['rarity', ['rarity']],
    ['type', ['type', 'cardType']],
    ['set', ['set', 'cardSet']],
  ];
  const filtered = ownedLines.filter((c) => {
    for (const [field, keys] of filters) {
      for (const k of keys) {
        const wanted = queryList(params, k);
        if (wanted.length > 0 && !wanted.includes(c[field])) return false;
      }
    }
    return name === '' || String(c.name || '').toLowerCase().includes(name);
  });
  return {
    status: 200,
    data: filtered.map((c) => ({
      ...c,
      cardReference: c.reference,
      cardType: c.type,
      cardSet: c.set,
    })),
  };
}

async function applyToDeck(lines, user) {
  const isGlobal = (state(user).mode ?? 'PerDeck') === 'Global';
  const out = [];
  for (const l of Array.isArray(lines) ? lines : []) {
    const ref = String(l?.reference || '');
    const qty = Number.parseInt(String(l?.quantity ?? 0), 10) || 0;
    const f = isGlobal && ref !== '' ? await familyOf(ref) : null;
    if (!f) {
      out.push([{ reference: ref, quantity: qty }]);
      continue;
    }
    const slots = options(f, user).slots;
    const left = {};
    for (const p of f.prints) left[p.reference] = owned(p, user);
    const sum = new Map();
    for (let i = 0; i < qty; i++) {
      const want = slots[i]?.reference ?? ref;
      const avail = Object.hasOwn(left, want) ? left[want] : 0;
      const pick = avail === null || avail > 0 ? want : f.prints[0].reference;
      if (typeof left[pick] === 'number') left[pick]--;
      sum.set(pick, (sum.get(pick) ?? 0) + 1);
    }
    out.push([...sum.entries()].map(([r, n]) => ({ reference: r, quantity: n })));
  }
  return out;
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve([]);
      try {
        const parsed = JSON.parse(text);
        resolve(parsed && typeof parsed === 'object' ? parsed : []);
      } catch {
        resolve([]);
      }
    });
    req.on('error', () => resolve([]));
  });
}

function sendJson(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=UTF-8' });
  if (status === 204) res.end();
  else res.end(JSON.stringify(data));
}

const server = createServer(async (req, res) => {
  const method = req.method || 'GET';
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const path = url.pathname;
  const params = url.searchParams;
  const user = mockUser(req);
  const body = method === 'GET' || method === 'HEAD' ? [] : await readBody(req);

  const collMatch = path.match(/^\/api\/collection\/(\d+)$/);
  if (collMatch && (method === 'PATCH' || method === 'DELETE')) {
    const lines = collectionLines(user);
    const id = Number.parseInt(collMatch[1], 10);
    const at = lines.findIndex((l) => l.id === id);
    if (at < 0) return sendJson(res, { error: 'Unknown collection line' }, 404);
    const qty = Number.parseInt(String(body?.quantity ?? 0), 10) || 0;
    if (method === 'DELETE' || qty <= 0) {
      const deleted = { ...lines[at], quantity: 0 };
      lines.splice(at, 1);
      saveState(user, { ...state(user), collection: lines });
      return sendJson(res, method === 'DELETE' ? null : deleted, method === 'DELETE' ? 204 : 200);
    }
    lines[at] = { ...lines[at], quantity: qty };
    saveState(user, { ...state(user), collection: lines });
    return sendJson(res, lines[at], 200);
  }

  switch (`${method} ${path}`) {
    case 'GET /health':
      return sendJson(res, { status: 'ok' });

    case 'GET /api/alt-arts/preference-mode':
      return sendJson(res, { mode: state(user).mode ?? 'PerDeck' });

    case 'PUT /api/alt-arts/preference-mode':
      if (body?.mode !== 'PerDeck' && body?.mode !== 'Global') {
        return sendJson(res, { error: 'mode must be "PerDeck" or "Global"' }, 400);
      }
      saveState(user, { ...state(user), mode: body.mode });
      return sendJson(res, null, 204);

    case 'POST /api/alt-arts/resolve-references': {
      const out = [];
      for (const ref of Array.isArray(body) ? body : []) {
        if (typeof ref !== 'string') continue;
        const f = await familyOf(ref);
        if (f) out.push({ reference: ref, ...key3(f) });
      }
      return sendJson(res, out);
    }

    case 'POST /api/alt-arts/options': {
      const out = [];
      for (const k of Array.isArray(body) ? body : []) {
        const f = k && typeof k === 'object' ? familyById(Number(k.familyId || 0)) : null;
        if (f) out.push(options(f, user));
      }
      return sendJson(res, out);
    }

    case 'PUT /api/alt-arts/preferences': {
      const f = familyById(Number(body?.familyId || 0));
      if (!f || !Array.isArray(body?.slotReferences)) {
        return sendJson(res, { error: 'Unknown family or missing slotReferences' }, 400);
      }
      const valid = new Set(f.prints.map((p) => p.reference));
      const slots = body.slotReferences.filter((r) => valid.has(r));
      const s = state(user);
      saveState(user, { ...s, slots: { ...(s.slots || {}), [f.key]: slots } });
      return sendJson(res, null, 204);
    }

    case 'GET /api/alt-arts/search': {
      const result = await search(params, user);
      return sendJson(res, result.data, result.status);
    }

    case 'POST /api/alt-arts/apply-to-deck':
      return sendJson(res, { lines: await applyToDeck(body, user) });

    case 'GET /api/collection': {
      const result = collection(params, user);
      return sendJson(res, result.data, result.status);
    }

    case 'POST /api/collection': {
      const ref = String(body?.cardReference || '').toUpperCase();
      const qty = Number.parseInt(String(body?.quantity ?? 0), 10) || 0;
      if (!/^ALT_[A-Z0-9_]+$/.test(ref) || qty <= 0) {
        return sendJson(res, { error: 'cardReference and quantity required' }, 422);
      }
      const lines = collectionLines(user);
      const nextId = lines.reduce((m, l) => Math.max(m, l.id || 0), 0) + 1;
      const line = { id: nextId, reference: ref, quantity: qty, ...refFields(ref) };
      lines.push(line);
      saveState(user, { ...state(user), collection: lines });
      return sendJson(res, line, 201);
    }

    default:
      return sendJson(res, { error: `No mock for ${method} ${path}` }, 404);
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[ownership-mock] listening on 0.0.0.0:${PORT}`);
});
