#!/usr/bin/env node
// Live-update (SignalR) verification for a running NafaFlow API. Creates disposable synthetic tenants; run it against a
// development or test database only. Uses the same client library the frontend uses (@microsoft/signalr).
//
//   cd deployment/scripts/realtime && npm ci
//   node Verify-Realtime.mjs --base http://localhost:5080
//   node Verify-Realtime.mjs --base http://localhost:5080 --limited-url http://localhost:5192   # + rate limit check (instance started with NafaFlow__Realtime__RateLimitPerMinute=5)
//
// Optional demo accounts (env only, never printed): VERIFY_OWNER_EMAIL / VERIFY_OWNER_PASSWORD / VERIFY_STAFF_EMAIL / VERIFY_STAFF_PASSWORD.
import { HubConnectionBuilder, HttpTransportType, LogLevel } from '@microsoft/signalr';
import { randomUUID } from 'node:crypto';

const argv = process.argv.slice(2);
const arg = (name, fallback) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : fallback; };
const BASE = (arg('--base', process.env.NAFAFLOW_BASE ?? 'http://localhost:5080')).replace(/\/$/, '');
const LIMITED = arg('--limited-url', null);
const HUB = `${BASE}/hubs/live`;
const QUIET_MS = 1500;      // how long "nothing arrives" is observed
const WAIT_MS = 6000;       // how long an expected event may take

let failures = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ' ' + info}`); if (!ok) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- cookie-aware API client (same CSRF handshake the SPA uses) ---------------------------------------------------
class Api {
  jar = new Map(); csrf = null;
  cookieHeader() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '); }
  async send(method, path, body, { csrf = true, base = BASE } = {}) {
    const headers = { Cookie: this.cookieHeader() };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (csrf && this.csrf && method !== 'GET') headers['X-CSRF-TOKEN'] = this.csrf;
    const res = await fetch(`${base}/api/v1${path}`, { method, headers, body: body === undefined && method !== 'GET' ? '{}' : body === undefined ? undefined : JSON.stringify(body) });
    for (const sc of res.headers.getSetCookie()) { const [pair] = sc.split(';'); const i = pair.indexOf('='); this.jar.set(pair.slice(0, i), pair.slice(i + 1)); }
    const text = await res.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
    return { status: res.status, json, text };
  }
  async refreshCsrf() { this.csrf = (await this.send('GET', '/auth/csrf', undefined, { csrf: false })).json.csrfToken; }
}

const pkt = (day, hour) => new Date(day.getTime() + (hour - 5) * 3600_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
const tomorrowPkt = (() => { const d = new Date(Date.now() + 5 * 3600_000); d.setUTCHours(0, 0, 0, 0); return new Date(d.getTime() + 24 * 3600_000); })();

async function newTenant(label) {
  const api = new Api(); await api.refreshCsrf();
  const email = `${label}-${randomUUID().slice(0, 8)}@example.test`;
  const reg = await api.send('POST', '/auth/register', { businessName: `Live ${label}`, name: 'Live Owner', email, password: randomUUID().replaceAll('-', '') + 'Aa1' });
  if (reg.status !== 201) throw new Error(`register failed ${reg.status}`);
  await api.refreshCsrf();
  const svc = (await api.send('POST', '/services', { name: 'Hair Styling', durationMinutes: 60, price: 3000, isActive: true })).json;
  const staff = (await api.send('POST', '/staff', { name: 'Ayesha', isActive: true })).json;
  const customer = async (n) => (await api.send('POST', '/customers', { name: `Customer ${n}`, phone: `0300${Math.floor(1000000 + Math.random() * 8999999)}` })).json;
  return { api, svc, staff, customer, label };
}

// ---- SignalR helpers ---------------------------------------------------------------------------------------------
async function connect(api, transport, { origin } = {}) {
  const headers = { Cookie: api.cookieHeader() };
  if (origin) headers.Origin = origin;
  const events = [];
  const conn = new HubConnectionBuilder().withUrl(HUB, { transport, headers }).configureLogging(LogLevel.None).build();
  conn.on('changed', (payload) => events.push(payload));
  await conn.start();
  return { conn, events };
}
const tryConnect = async (api, transport, opts) => { try { const c = await connect(api, transport, opts); await c.conn.stop(); return true; } catch { return false; } };
async function waitFor(events, from, topics, timeout = WAIT_MS) {
  const need = new Set(topics); const end = Date.now() + timeout;
  while (Date.now() < end) { for (const e of events.slice(from)) need.delete(e.topic); if (need.size === 0) return true; await sleep(50); }
  return false;
}
async function quiet(events, from, ms = QUIET_MS) { await sleep(ms); return events.length === from; }
const topicsSince = (events, from) => [...new Set(events.slice(from).map((e) => e.topic))].sort();
const payloadIsOnlyTopic = (events) => events.every((e) => Object.keys(e).length === 1 && typeof e.topic === 'string');

// ---- 1. Authentication gate -----------------------------------------------------------------------------------------
console.log(`Verifying live updates against ${BASE}\n`);
const anon = await fetch(`${HUB}/negotiate?negotiateVersion=1`, { method: 'POST' });
check('anonymous negotiate -> 401', anon.status === 401, `got ${anon.status}`);
const junk = await fetch(`${HUB}/negotiate?negotiateVersion=1`, { method: 'POST', headers: { Cookie: 'nafaflow.auth=not-a-valid-cookie' } });
check('forged auth cookie -> 401', junk.status === 401, `got ${junk.status}`);
const hubGet = await fetch(HUB, { method: 'GET' });
check('anonymous hub GET (upgrade/poll) -> 401', hubGet.status === 401, `got ${hubGet.status}`);
const noCookie = new Api();
check('anonymous SignalR client cannot connect (WebSockets)', !(await tryConnect(noCookie, HttpTransportType.WebSockets)));
check('anonymous SignalR client cannot connect (LongPolling)', !(await tryConnect(noCookie, HttpTransportType.LongPolling)));

// ---- 2. Tenants ------------------------------------------------------------------------------------------------------
const A = await newTenant('tenantA');
const B = await newTenant('tenantB');

const neg = await fetch(`${HUB}/negotiate?negotiateVersion=1`, { method: 'POST', headers: { Cookie: A.api.cookieHeader() } });
const negJson = await neg.json().catch(() => ({}));
const transports = (negJson.availableTransports ?? []).map((t) => t.transport).sort();
check('authenticated negotiate works without X-CSRF-TOKEN (nothing state-changing; CSRF still enforced on /api)', neg.status === 200 && !!negJson.connectionToken, `got ${neg.status}`);
check('only WebSockets and LongPolling are offered', JSON.stringify(transports) === JSON.stringify(['LongPolling', 'WebSockets']), JSON.stringify(transports));
const noCsrf = await A.api.send('POST', '/customers', { name: 'No CSRF', phone: '03001239999' }, { csrf: false });
check('existing CSRF protection unchanged: unsafe /api POST without token -> 400', noCsrf.status === 400, `got ${noCsrf.status}`);

// ---- 3. Origin rules (no wildcard) -----------------------------------------------------------------------------------
check('WebSocket upgrade from a foreign Origin is rejected', !(await tryConnect(A.api, HttpTransportType.WebSockets, { origin: 'https://evil.example' })));
check('WebSocket upgrade from the configured public origin is accepted', await tryConnect(A.api, HttpTransportType.WebSockets, { origin: process.env.VERIFY_PUBLIC_ORIGIN ?? 'http://localhost:5173' }));
check('WebSocket upgrade from the same origin is accepted', await tryConnect(A.api, HttpTransportType.WebSockets, { origin: new URL(BASE).origin }));

// ---- 4. Tenant isolation and event content, per transport -----------------------------------------------------------
for (const [label, transport] of [['WebSockets', HttpTransportType.WebSockets], ['LongPolling', HttpTransportType.LongPolling]]) {
  console.log(`\n-- transport: ${label}`);
  const a1 = await connect(A.api, transport), a2 = await connect(A.api, transport), b1 = await connect(B.api, transport);
  const mark = () => [a1.events.length, a2.events.length, b1.events.length];

  // customer create in A -> A windows get customers; B nothing
  let m = mark();
  const cA = await A.customer(`A-${label}`);
  check(`[${label}] tenant A customer create -> both A windows receive "customers"`, await waitFor(a1.events, m[0], ['customers']) && await waitFor(a2.events, m[1], ['customers']));
  check(`[${label}] tenant B receives nothing for a tenant A mutation`, await quiet(b1.events, m[2]));

  // appointment create + cancel in A -> schedule topics
  m = mark();
  const bookTime = pkt(tomorrowPkt, 10 + (label === 'WebSockets' ? 0 : 3));
  const appt = await A.api.send('POST', '/appointments', { customerId: cA.id, staffId: A.staff.id, serviceId: A.svc.id, startAtUtc: bookTime });
  check(`[${label}] appointment create -> 201`, appt.status === 201, `got ${appt.status}`);
  check(`[${label}] appointment create pushes appointments + recovery + dashboard`, await waitFor(a1.events, m[0], ['appointments', 'recovery', 'dashboard']));
  check(`[${label}] second A window receives the same topics`, await waitFor(a2.events, m[1], ['appointments', 'recovery', 'dashboard']));
  check(`[${label}] tenant B still receives nothing`, await quiet(b1.events, m[2]));
  m = mark();
  const cancel = await A.api.send('POST', `/appointments/${appt.json.id}/cancel`, { reason: 'live update check' });
  check(`[${label}] cancel -> 200`, cancel.status === 200);
  check(`[${label}] cancel pushes appointments + recovery + dashboard`, await waitFor(a1.events, m[0], ['appointments', 'recovery', 'dashboard']));

  // waitlist, catalog
  m = mark();
  const wl = await A.api.send('POST', '/waitlist', { customerId: cA.id, serviceId: A.svc.id, availableFromUtc: pkt(tomorrowPkt, 9), availableToUtc: pkt(tomorrowPkt, 20), consentToContact: true, priority: 'normal' });
  check(`[${label}] waitlist create -> 201 and pushes waitlist + recovery`, wl.status === 201 && await waitFor(a1.events, m[0], ['waitlist', 'recovery']));
  m = mark();
  const svcUp = await A.api.send('PUT', `/services/${A.svc.id}`, { name: 'Hair Styling', durationMinutes: 60, price: 3100, isActive: true });
  check(`[${label}] service update pushes catalog`, svcUp.status === 200 && await waitFor(a1.events, m[0], ['catalog']));
  check(`[${label}] tenant B still receives nothing`, await quiet(b1.events, m[2]));

  // failed mutation pushes nothing
  m = mark();
  const bad = await A.api.send('POST', '/customers', { name: 'No contact' });
  check(`[${label}] rejected mutation (400) pushes nothing`, bad.status === 400 && await quiet(a1.events, m[0]));

  // B mutation reaches B only
  m = mark();
  await B.customer(`B-${label}`);
  check(`[${label}] tenant B mutation reaches B`, await waitFor(b1.events, m[2], ['customers']));
  check(`[${label}] tenant A receives nothing for a tenant B mutation`, await quiet(a1.events, m[0]) && a2.events.length === m[1]);

  check(`[${label}] payload carries only "topic" (no ids, names or customer data)`, payloadIsOnlyTopic(a1.events) && payloadIsOnlyTopic(b1.events) && a1.events.length > 0);
  check(`[${label}] only documented topics are used`, [...a1.events, ...b1.events].every((e) => ['appointments', 'recovery', 'waitlist', 'dashboard', 'customers', 'catalog'].includes(e.topic)));
  await Promise.all([a1.conn.stop(), a2.conn.stop(), b1.conn.stop()]);
}

// ---- 5. Public offer accept/decline notifies the owning business only --------------------------------------------------
console.log('\n-- public offer flow (no cookie) notifies the owning business');
{
  const owner = A.api, cust = new Api(); await cust.refreshCsrf();
  const cx = await A.customer('Booked'), cw = await A.customer('Waiting');
  const day = new Date(tomorrowPkt.getTime() + 24 * 3600_000); // two days ahead keeps clear of earlier bookings
  const slot = await owner.send('POST', '/appointments', { customerId: cx.id, staffId: A.staff.id, serviceId: A.svc.id, startAtUtc: pkt(day, 14) });
  const entry = await owner.send('POST', '/waitlist', { customerId: cw.id, serviceId: A.svc.id, availableFromUtc: pkt(day, 12), availableToUtc: pkt(day, 18), consentToContact: true, priority: 'high' });
  const cancel = await owner.send('POST', `/appointments/${slot.json.id}/cancel`, { reason: 'public offer check' });
  const offer = await owner.send('POST', `/recovery/${cancel.json.recoveryCase.id}/offers`, {});
  check('offer created for the public flow', slot.status === 201 && entry.status === 201 && offer.status === 201, `${slot.status}/${entry.status}/${offer.status}`);
  const token = offer.json.offerUrl.slice(offer.json.offerUrl.lastIndexOf('/') + 1);
  const a1 = await connect(owner, HttpTransportType.WebSockets), b1 = await connect(B.api, HttpTransportType.WebSockets);
  const accept = await cust.send('POST', `/public/offers/${token}/accept`, {}, { csrf: true });
  check('public accept -> 200', accept.status === 200 && accept.json?.status === 'accepted', `got ${accept.status}`);
  check('public accept pushes appointments + recovery + waitlist + dashboard to the owning business', await waitFor(a1.events, 0, ['appointments', 'recovery', 'waitlist', 'dashboard']));
  check('other tenant receives nothing for the public accept', await quiet(b1.events, 0));
  // a second offer on the same entry is not possible; decline path uses a fresh case
  await Promise.all([a1.conn.stop(), b1.conn.stop()]);
}

// ---- 6. Optional: demo owner and staff of one business ---------------------------------------------------------------
const env = process.env;
if (env.VERIFY_OWNER_EMAIL && env.VERIFY_OWNER_PASSWORD && env.VERIFY_STAFF_EMAIL && env.VERIFY_STAFF_PASSWORD) {
  console.log('\n-- demo owner mutates, demo staff and demo owner windows receive; other tenant does not');
  const login = async (email, password) => { const api = new Api(); await api.refreshCsrf(); const r = await api.send('POST', '/auth/login', { email, password }); if (r.status !== 200) throw new Error(`login ${r.status}`); await api.refreshCsrf(); return api; };
  const owner = await login(env.VERIFY_OWNER_EMAIL, env.VERIFY_OWNER_PASSWORD);
  const staff = await login(env.VERIFY_STAFF_EMAIL, env.VERIFY_STAFF_PASSWORD);
  const o1 = await connect(owner, HttpTransportType.WebSockets), s1 = await connect(staff, HttpTransportType.WebSockets), b1 = await connect(B.api, HttpTransportType.WebSockets);
  check('staff role can connect', s1.conn.state === 'Connected');
  await owner.send('POST', '/customers', { name: 'Live Demo Customer', phone: `0301${Math.floor(1000000 + Math.random() * 8999999)}` });
  check('owner window receives "customers"', await waitFor(o1.events, 0, ['customers']));
  check('staff window of the same business receives "customers"', await waitFor(s1.events, 0, ['customers']));
  check('other tenant receives nothing for the demo business mutation', await quiet(b1.events, 0));
  await Promise.all([o1.conn.stop(), s1.conn.stop(), b1.conn.stop()]);
} else {
  console.log('\n(demo owner/staff check skipped: set VERIFY_OWNER_EMAIL, VERIFY_OWNER_PASSWORD, VERIFY_STAFF_EMAIL, VERIFY_STAFF_PASSWORD)');
}

// ---- 7. Optional: hub rate limit ---------------------------------------------------------------------------------------
if (LIMITED) {
  console.log('\n-- rate limit (instance started with NafaFlow__Realtime__RateLimitPerMinute=5)');
  const t = await (async () => { const api = new Api(); await api.refreshCsrf(); const email = `rl-${randomUUID().slice(0, 8)}@example.test`; await api.send('POST', '/auth/register', { businessName: 'Live RL', name: 'RL Owner', email, password: randomUUID().replaceAll('-', '') + 'Aa1' }, { base: LIMITED }); return api; })();
  const codes = [];
  for (let i = 0; i < 9; i++) codes.push((await fetch(`${LIMITED}/hubs/live/negotiate?negotiateVersion=1`, { method: 'POST', headers: { Cookie: t.cookieHeader() } })).status);
  check('hub requests beyond the per-minute limit -> 429, others unaffected', codes.includes(429) && codes[0] === 200 && (await fetch(`${LIMITED}/api/v1/health`)).status === 200, codes.join(','));
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll realtime checks passed.');
process.exit(failures ? 1 : 0);
