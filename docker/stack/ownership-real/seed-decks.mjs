// LEGACY / DEPRECATED: Retained solely for `docker-compose.ownership.yml` (service `alice-decks`,
// lines 7 & 103), which runs this standalone Node 22 helper to seed two alt-art demo decks.
// The main local dev stack uses `alteredcore-server seed-decks` instead.
// Zero-dependency Node 22 ESM replacement for the legacy PHP helper.

const KC_URL = (process.env.KC_URL || 'http://auth.altered.local.gd:18080').replace(/\/+$/, '');
const KC_REALM = process.env.KC_REALM || 'players';
const KC_CLIENT_ID = process.env.KC_CLIENT_ID || 'main-site';
const KC_CLIENT_SECRET = process.env.KC_CLIENT_SECRET || 'dev-main-site-secret';
const DECKS_API_URL = (process.env.DECKS_API_URL || 'http://decks-api:80').replace(/\/+$/, '');

async function playerAuth(username) {
  const form = new URLSearchParams({
    grant_type: 'password',
    client_id: KC_CLIENT_ID,
    client_secret: KC_CLIENT_SECRET,
    username,
    password: 'TestPassword1234',
    scope: 'openid',
  });
  const res = await fetch(`${KC_URL}/realms/${KC_REALM}/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status !== 200 || !data?.access_token) {
    console.error(`[alt-art-decks] no token for ${username} (HTTP ${res.status})`);
    process.exit(1);
  }
  return {
    Authorization: `Bearer ${data.access_token}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
}

const line = (cardReference, quantity) => ({ cardReference, quantity });
const decks = [
  {
    owner: 'alice',
    name: 'Axiom (arts de base)',
    deckCards: [
      line('ALT_ALIZE_B_AX_01_C', 1),  // Sierra & Oddball
      line('ALT_ALIZE_B_AX_35_C', 3),  // Vaike, l'Énergéticienne
      line('ALT_BISE_B_AX_56_C', 3),   // Icare
      line('ALT_CORE_B_AX_09_C', 3),   // Fée Clochette
      line('ALT_CORE_B_AX_22_C', 3),   // Entraînement Mécanique
      line('ALT_CYCLONE_B_AX_74_C', 2), // Lucan, Léviathan Affamé
      line('ALT_CYCLONE_B_AX_76_C', 2), // Sceau Axiom
      line('ALT_EOLE_B_AX_106_C', 1),  // Salamandre Furtive
      line('ALT_ALIZE_B_AX_46_C', 2),  // Galeries Saisies par les Glaces
      line('ALT_CORE_B_AX_08_C', 3),   // Récupérateur Axiom (one illustration)
    ],
  },
  {
    owner: 'bob',
    name: 'Axiom (arts choisis)',
    deckCards: [
      line('ALT_ALIZE_B_AX_01_C', 1),
      line('ALT_ALIZE_A_AX_35_C', 2),
      line('ALT_ALIZE_B_AX_35_C', 1),
      line('ALT_CORE_A_AX_22_C', 1),
      line('ALT_CORE_B_AX_22_C', 2),
      line('ALT_CORE_B_AX_09_C', 2),
    ],
  },
];

let created = 0;
for (const { owner, name, deckCards } of decks) {
  const headers = await playerAuth(owner);
  const listRes = await fetch(`${DECKS_API_URL}/api/decks?itemsPerPage=1000`, {
    headers,
    signal: AbortSignal.timeout(20_000),
  });
  const mine = await listRes.json().catch(() => []);
  const items = Array.isArray(mine) ? mine : (Array.isArray(mine?.member) ? mine.member : []);
  for (const existing of items) {
    if (existing?.name === name && existing?.id) {
      await fetch(`${DECKS_API_URL}/api/decks/${encodeURIComponent(existing.id)}`, {
        method: 'DELETE',
        headers,
        signal: AbortSignal.timeout(20_000),
      });
    }
  }
  const createRes = await fetch(`${DECKS_API_URL}/api/decks`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ name, deckCards, format: 'standard', isPublic: false, isDraft: true }),
    signal: AbortSignal.timeout(20_000),
  });
  if (createRes.status === 201) created++;
  else console.error(`[alt-art-decks] ${name}: HTTP ${createRes.status}`);
}
console.log(`[alt-art-decks] ${created} decks created`);
