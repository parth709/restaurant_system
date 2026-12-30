// Restaurant ordering system. No packages needed: Node.js 20 or newer.
//   node server.js          only this computer can open it
//   node server.js --wifi   phones on the same Wi-Fi can open it too
// Change settings.json and menu.json. Orders and the staff PIN are kept in the data folder.
import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import dgram from "node:dgram";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { qrSvg } from "./lib/qr.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.DATA_DIR || path.join(HERE, "data");
const PORT = Number(process.env.PORT || 4000);
const WIFI = process.argv.includes("--wifi");
const readJson = (file) => { try { return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")); } catch (e) { console.error(`\n  ${path.basename(file)} has a mistake: ${e.message}\n  Fix it (often a missing comma) and start again.\n`); process.exit(1); } };
const CONFIG = process.env.CONFIG_DIR || HERE;
const envPublicAddress = process.env.PUBLIC_ADDRESS || process.env.RENDER_EXTERNAL_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : "");
const settings = { ...readJson(path.join(CONFIG, "settings.json")), ...(process.env.N8N_WEBHOOK_URL ? { n8nWebhookUrl: process.env.N8N_WEBHOOK_URL } : {}), ...(envPublicAddress ? { publicAddress: envPublicAddress } : {}) };
const menu = readJson(path.join(CONFIG, "menu.json"));
const TABLES = Math.min(200, Math.max(1, Math.floor(Number(settings.tables) || 1)));
for (const d of menu) if (!d.id || !d.name || !(d.price >= 0) || (d.toppings ?? []).some((t) => !t.name || !(t.price >= 0))) { console.error(`\n  menu.json: "${d.name || d.id || "a dish"}" needs an id, a name and a price.\n`); process.exit(1); }
if (new Set(menu.map((d) => d.id)).size !== menu.length) { console.error("\n  menu.json: two dishes have the same id.\n"); process.exit(1); }

// ---------- Storage: one file, replaced in one step so a power cut cannot leave half a file ----------
mkdirSync(DATA, { recursive: true });
const FILE = path.join(DATA, "orders.json");
const secret = (n = 12) => randomBytes(n).toString("base64url");
const stableKey = (n) => (process.env.QR_SEED ? createHmac("sha256", process.env.QR_SEED).update(`table:${n}`).digest("base64url").slice(0, 16) : secret());
const envPin = /^\d{4,12}$/.test(process.env.STAFF_PIN || "") ? process.env.STAFF_PIN : "";
const db = existsSync(FILE) ? readJson(FILE) : { pin: envPin || String(randomInt(100000, 1000000)), webhookSecret: secret(24), nextNumber: Math.max(1, Math.floor(settings.firstOrderNumber) || 1), tables: {}, orders: [], calls: [], soldOut: [], offers: {}, outbox: [] };
if (envPin) db.pin = envPin;
for (let n = 1; n <= TABLES; n++) db.tables[n] ??= { key: stableKey(n), visit: randomUUID() };
const save = () => { const tmp = `${FILE}.tmp`; writeFileSync(tmp, JSON.stringify(db)); renameSync(tmp, FILE); };
save();
const changed = () => { save(); for (const s of streams) s.write("data: changed\n\n"); };

// ---------- Helpers ----------
const streams = new Set(), sessions = new Map(), hits = new Map();
class Stop extends Error { constructor(code, message) { super(message); this.code = code; } }
const clean = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);
const same = (a, b) => timingSafeEqual(createHash("sha256").update(String(a)).digest(), createHash("sha256").update(String(b)).digest());
/** At most `max` calls for `key` in `minutes`. */
const limit = (key, max, minutes) => { const now = Date.now(), list = (hits.get(key) ?? []).filter((t) => now - t < minutes * 6e4); if (list.length >= max) throw new Stop(429, "Too many tries. Please wait a few minutes."); list.push(now); hits.set(key, list); };
setInterval(() => { const now = Date.now(); for (const [k, l] of hits) if (now - l.at(-1) > 36e5) hits.delete(k); for (const [k, t] of sessions) if (t < now) sessions.delete(k); }, 6e5).unref();
const mobile = (v) => { let d = String(v ?? "").replace(/\D/g, ""); if (d.length === 11 && d[0] === "0") d = d.slice(1); if (d.length === 10) d = `91${d}`; return /^91[6-9]\d{9}$/.test(d) ? d : ""; };
const STEPS = ["new", "accepted", "preparing", "ready", "served"];
const money = (n) => Math.round(n * 100) / 100;

function priceLines(input) {
  if (!Array.isArray(input) || !input.length || input.length > 40) throw new Stop(400, "Your order is empty.");
  return input.map((l) => {
    const dish = menu.find((d) => d.id === l?.dish);
    if (!dish) throw new Stop(400, "That dish is not on the menu any more. Please reload the page.");
    if (db.soldOut.includes(dish.id)) throw new Stop(409, `${dish.name} just sold out. Please remove it.`);
    const qty = Number(l.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) throw new Stop(400, "Please choose between 1 and 20 of a dish.");
    const pick = (list, all) => [...new Set(Array.isArray(list) ? list : [])].filter((x) => all.includes(x));
    const removed = pick(l.removed, dish.ingredients ?? []), added = pick(l.added, (dish.toppings ?? []).map((t) => t.name));
    // The price always comes from menu.json, never from the customer's phone.
    const each = money(dish.price + added.reduce((s, a) => s + dish.toppings.find((t) => t.name === a).price, 0));
    return { dish: dish.id, name: dish.name, qty, removed, added, each, sum: money(each * qty) };
  });
}
function createOrder(body, place) {
  const ref = clean(body.ref, 60);
  const twice = ref && db.orders.find((o) => o.ref === ref && o.type === place.type && o.visit === place.visit);
  if (twice) return twice; // the phone sent the same order again, for example on a bad connection
  const lines = priceLines(body.lines), phone = mobile(body.phone), consent = body.consent === true && !!phone;
  if (body.consent === true && !phone) throw new Stop(400, "For offers we need a 10-digit mobile number.");
  const order = { id: randomUUID(), ref, track: secret(), number: db.nextNumber++, ...place, lines, total: money(lines.reduce((s, l) => s + l.sum, 0)), note: clean(body.note, 200), name: clean(body.name, 60), phone: consent || place.type !== "table" ? phone : "", address: place.type === "delivery" ? clean(body.address, 250) : "", consent, status: "new", paid: "", placedAt: new Date().toISOString() };
  db.orders.push(order); tellN8n("order.placed", order); changed();
  return order;
}
const view = (o) => ({ number: o.number, track: o.track, type: o.type, table: o.table, lines: o.lines, total: o.total, note: o.note, status: o.status, paid: o.paid, claimed: o.claimed || "", placedAt: o.placedAt });
const upiLink = (amount, note) => (settings.upiId ? `upi://pay?${new URLSearchParams({ pa: settings.upiId, pn: settings.restaurantName, am: amount.toFixed(2), cu: "INR", tn: note }).toString().replaceAll("+", "%20")}` : "");
const payInfo = (due, note) => ({ due, demo: !!settings.demoPayments && !settings.upiId, upi: due ? upiLink(due, note) : "" });
const tableOf = (n) => (/^\d+$/.test(n ?? "") && Number(n) <= TABLES ? db.tables[Number(n)] : undefined);
const live = (o) => o.status !== "cancelled";
const bill = (orders) => ({ total: money(orders.filter(live).reduce((s, o) => s + o.total, 0)), due: money(orders.filter((o) => live(o) && !o.paid).reduce((s, o) => s + o.total, 0)) });
function markPaid(orders, how) { for (const o of orders) if (live(o) && !o.paid) { o.paid = how; o.paidAt = new Date().toISOString(); delete o.claimed; tellN8n("order.paid", o); } }
/** The customer pressed the pay button. Only the demo button finishes by itself: real money is checked by staff. */
function customerPays(orders, how) {
  const open = orders.filter((o) => live(o) && !o.paid);
  if (!open.length) throw new Stop(409, "This bill is already paid.");
  if (how === "demo" && payInfo(0).demo) markPaid(open, "demo");
  else if (how === "upi" && settings.upiId) for (const o of open) o.claimed = "upi";
  else if (how === "counter") for (const o of open) o.claimed = "counter";
  else throw new Stop(400, "This way to pay is not switched on.");
  changed();
}

// ---------- n8n: every order goes into a waiting list first, so nothing is lost when n8n is off ----------
function tellN8n(event, o) {
  if (!settings.n8nWebhookUrl) return;
  const last = db.offers[o.phone], offer = event === "order.paid" && o.consent && (!last || Date.now() - last > settings.daysBetweenOffers * 864e5);
  if (offer) db.offers[o.phone] = Date.now();
  db.outbox.push({ tries: 0, body: { event, orderId: o.id, orderNumber: o.number, placedAt: o.placedAt, type: o.type, table: o.table ?? "", items: o.lines.map((l) => `${l.qty} x ${l.name}${l.removed.length ? ` (no ${l.removed.join(", ")})` : ""}${l.added.length ? ` (+ ${l.added.join(", ")})` : ""}`).join("; "), total: o.total, payment: o.paid ? `Paid (${o.paid})` : "Pending", customerName: o.name, phone: o.phone, offersAllowed: o.consent, sendOffer: !!offer, restaurant: settings.restaurantName } });
}
let sending = false;
async function flush() {
  if (sending || !db.outbox.length || !settings.n8nWebhookUrl) return;
  sending = true;
  try {
    while (db.outbox.length) {
      const job = db.outbox[0];
      const r = await fetch(settings.n8nWebhookUrl, { method: "POST", headers: { "content-type": "application/json", "x-restaurant-secret": db.webhookSecret }, body: JSON.stringify(job.body), signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`n8n answered ${r.status}`);
      db.outbox.shift(); lastError = ""; save();
    }
  } catch (e) { lastError = `${e.cause?.code ?? e.message}`; if (db.outbox[0]) db.outbox[0].tries++; } finally { sending = false; }
}
let lastError = "";
setInterval(flush, 3000).unref();

// ---------- Pages and API ----------
// The address that this computer really uses on its network. Asking for the route sends nothing.
// Without it, a virtual adapter (VirtualBox, VMware, WSL) could end up in the QR codes.
const lan = Object.entries(os.networkInterfaces()).flatMap(([name, list]) => list.filter((i) => i.family === "IPv4" && !i.internal && !i.address.startsWith("169.254.") && !/virtual|vmware|vbox|vethernet|wsl|docker/i.test(name)).map((i) => i.address));
const routed = await new Promise((done) => { const s = dgram.createSocket("udp4"); const end = (a) => { try { s.close(); } catch { /* closed */ } done(a); }; s.once("error", () => end("")); s.connect(53, "192.0.2.1", () => end(s.address().address)); setTimeout(() => done(""), 1000).unref(); });
const wifiAddress = () => (routed && routed !== "0.0.0.0" ? routed : lan[0]);
const address = () => String(settings.publicAddress || "").replace(/\/+$/, "") || `http://${(WIFI && wifiAddress()) || "localhost"}:${PORT}`;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".ttf": "font/ttf", ".svg": "image/svg+xml", ".txt": "text/plain; charset=utf-8" };
const HEAD = { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY", "content-security-policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" };
const send = (res, code, body, type = "application/json; charset=utf-8", extra = {}) => { res.writeHead(code, { ...HEAD, "content-type": type, "cache-control": "no-store", ...extra }); res.end(type.startsWith("application/json") ? JSON.stringify(body) : body); };
const PUBLIC = path.join(HERE, "public");
const file = (res, name) => { const f = path.normalize(path.join(PUBLIC, name)); if (!f.startsWith(PUBLIC + path.sep) || !TYPES[path.extname(f)] || !existsSync(f)) throw new Stop(404, "Page not found."); send(res, 200, readFileSync(f), TYPES[path.extname(f)], /\.(jpg|ttf|png|webp)$/.test(f) ? { "cache-control": "max-age=86400" } : {}); };
const readBody = async (req) => {
  if (!String(req.headers["content-type"]).startsWith("application/json")) throw new Stop(415, "Wrong format.");
  let t = ""; for await (const c of req) { t += c; if (t.length > 20000) throw new Stop(413, "Too large."); }
  try { const b = JSON.parse(t || "{}"); if (!b || typeof b !== "object") throw 0; return b; } catch { throw new Stop(400, "Wrong format."); }
};
const cookie = (req) => /(?:^|;\s*)staff=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1];
const isStaff = (req) => (sessions.get(cookie(req)) ?? 0) > Date.now();
const stream = (req, res) => { if (streams.size > 500) throw new Stop(503, "Too many open pages."); res.writeHead(200, { ...HEAD, "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" }); res.write("data: hello\n\n"); streams.add(res); const beat = setInterval(() => res.write(": still here\n\n"), 25000); req.on("close", () => { clearInterval(beat); streams.delete(res); }); };
const shop = () => ({ restaurant: settings.restaurantName, takeaway: !!settings.takeawayOpen, delivery: !!settings.deliveryOpen, menu: menu.map((d) => ({ ...d, soldOut: db.soldOut.includes(d.id) })) });
const csv = (v) => { const s = String(v ?? ""); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`; };

async function handle(req, res) {
  const url = new URL(req.url, "http://x"), p = url.pathname.split("/").filter(Boolean).map(decodeURIComponent), post = req.method === "POST", ip = req.socket.remoteAddress;
  if (!post && req.method !== "GET") throw new Stop(405, "Not allowed.");
  if (post && req.headers.origin && req.headers.origin.replace(/^https?:\/\//, "") !== req.headers.host) throw new Stop(403, "Not allowed from another site.");
  if (p[0] !== "api") {
    if (post) throw new Stop(405, "Not allowed.");
    if (!p.length) return file(res, "site.html");
    if (p[0] === "t" && p.length === 2) return file(res, "table.html");
    if (p[0] === "o" && p.length === 2) return file(res, "track.html");
    if (p.length === 1 && ["staff", "kitchen", "manager", "codes"].includes(p[0])) return file(res, p[0] === "staff" ? "login.html" : `${p[0]}.html`);
    return file(res, p.join("/"));
  }
  if (p[1] === "events") return stream(req, res);
  if (p[1] === "shop") return send(res, 200, shop());

  // Customer at a table. The key in the QR code decides which table it is.
  if (p[1] === "table") {
    const n = Object.keys(db.tables).find((k) => Number(k) <= TABLES && db.tables[k].key === p[2]);
    if (!n) throw new Stop(404, "This QR code is not in use. Please ask the staff.");
    const t = db.tables[n], mine = db.orders.filter((o) => o.visit === t.visit);
    if (!post) { const b = bill(mine); return send(res, 200, { ...shop(), table: Number(n), visit: t.visit, orders: mine.map(view), bill: { ...b, ...payInfo(b.due, `Table ${n}`) }, calling: db.calls.some((c) => c.table === Number(n)) }); }
    const body = await readBody(req);
    // A phone from an earlier visit must not add to the next guests' bill.
    if (body.visit !== t.visit) throw new Stop(409, "This table was closed. Please scan the QR code again.");
    if (p[3] === "order") { limit(`order ${n}`, 15, 10); return send(res, 201, view(createOrder(body, { type: "table", table: Number(n), visit: t.visit }))); }
    if (p[3] === "call") { limit(`call ${n}`, 10, 10); if (!db.calls.some((c) => c.table === Number(n))) { db.calls.push({ id: randomUUID(), table: Number(n), at: new Date().toISOString() }); changed(); } return send(res, 200, { ok: true }); }
    if (p[3] === "pay") { customerPays(mine, body.how); return send(res, 200, { ok: true }); }
  }
  // Takeaway and delivery from the website.
  if (p[1] === "order" && post) {
    limit(`web ${ip}`, 10, 10);
    const body = await readBody(req), type = body.type;
    if (!((type === "takeaway" && settings.takeawayOpen) || (type === "delivery" && settings.deliveryOpen))) throw new Stop(400, "We are not taking these orders right now.");
    if (!clean(body.name, 60) || !mobile(body.phone)) throw new Stop(400, "Please enter your name and a 10-digit mobile number.");
    if (type === "delivery" && clean(body.address, 250).length < 8) throw new Stop(400, "Please enter your full address.");
    return send(res, 201, view(createOrder(body, { type })));
  }
  if (p[1] === "track") {
    const o = db.orders.find((x) => x.track === p[2]);
    if (!o) throw new Stop(404, "We cannot find this order.");
    if (post) { if (o.type === "table") throw new Stop(400, "Please pay from the table's page."); customerPays([o], (await readBody(req)).how); }
    return send(res, 200, { restaurant: settings.restaurantName, order: view(o), bill: { total: o.total, ...payInfo(o.paid || !live(o) ? 0 : o.total, `Order ${o.number}`) } });
  }

  // Staff.
  if (p[1] !== "staff") throw new Stop(404, "Not found.");
  if (p[2] === "login" && post) {
    limit(`login ${ip}`, 8, 10);
    if (!same((await readBody(req)).pin, db.pin)) throw new Stop(401, "Wrong PIN.");
    hits.delete(`login ${ip}`); const id = secret(24); sessions.set(id, Date.now() + 12 * 36e5);
    return send(res, 200, { ok: true }, undefined, { "set-cookie": `staff=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${address().startsWith("https:") ? "; Secure" : ""}` });
  }
  if (!isStaff(req)) throw new Stop(401, "Please log in.");
  if (!post) {
    if (p[2] === "state") {
      const tables = Object.entries(db.tables).filter(([n]) => Number(n) <= TABLES).map(([n, t]) => { const list = db.orders.filter((o) => o.visit === t.visit); return { table: Number(n), orders: list.map((o) => ({ id: o.id, ...view(o) })), ...bill(list) }; }).filter((t) => t.orders.length);
      const day = new Date(); day.setHours(0, 0, 0, 0); const today = db.orders.filter((o) => new Date(o.placedAt) >= day && live(o));
      return send(res, 200, { restaurant: settings.restaurantName, tables, calls: db.calls, open: db.orders.filter((o) => STEPS.indexOf(o.status) >= 0 && o.status !== "served").map((o) => ({ id: o.id, ...view(o), name: o.name })), away: db.orders.filter((o) => o.type !== "table" && live(o) && (o.status !== "served" || !o.paid)).map((o) => ({ id: o.id, ...view(o), name: o.name, phone: o.phone, address: o.address })), menu: shop().menu.map(({ id, name, soldOut }) => ({ id, name, soldOut })), today: { orders: today.length, total: money(today.reduce((s, o) => s + o.total, 0)), paid: money(today.filter((o) => o.paid).reduce((s, o) => s + o.total, 0)) }, offers: [...new Set(db.orders.filter((o) => o.consent).map((o) => o.phone))], n8n: { on: !!settings.n8nWebhookUrl, waiting: db.outbox.length, error: lastError, secret: db.webhookSecret } });
    }
    if (p[2] === "codes") return send(res, 200, { restaurant: settings.restaurantName, address: address(), phones: !/\/\/(localhost|127\.)/.test(address()), tables: Array.from({ length: TABLES }, (_, i) => i + 1), site: address() });
    if (p[2] === "code") { const t = tableOf(p[3]); if (!t && p[3] !== "site") throw new Stop(404, "Not found."); return send(res, 200, qrSvg(t ? `${address()}/t/${t.key}` : address()), "image/svg+xml"); }
    if (p[2] === "table-link") { const t = tableOf(p[3]); if (!t) throw new Stop(404, "Not found."); return send(res, 200, { link: `/t/${t.key}` }); }
    if (p[2] === "orders.csv") return send(res, 200, "\uFEFF" + [["Order", "Placed at", "Type", "Table", "Items", "Total", "Status", "Payment", "Name", "Phone", "Offers allowed"], ...db.orders.map((o) => [o.number, o.placedAt, o.type, o.table, o.lines.map((l) => `${l.qty} x ${l.name}`).join("; "), o.total, o.status, o.paid || "pending", o.name, o.phone, o.consent ? "yes" : "no"])].map((r) => r.map(csv).join(",")).join("\r\n"), "text/csv; charset=utf-8", { "content-disposition": 'attachment; filename="orders.csv"' });
    throw new Stop(404, "Not found.");
  }
  const body = await readBody(req);
  if (p[2] === "logout") { sessions.delete(cookie(req)); return send(res, 200, { ok: true }); }
  if (p[2] === "order") {
    const o = db.orders.find((x) => x.id === p[3]);
    if (!o) throw new Stop(404, "Order not found.");
    if (body.status) {
      const from = STEPS.indexOf(o.status), to = STEPS.indexOf(body.status);
      if (body.status === "cancelled") { if (o.paid) throw new Stop(409, "This order is paid. Refund it first."); if (o.status === "served") throw new Stop(409, "This order is already served."); o.status = "cancelled"; }
      else if (from < 0 || to !== from + 1) throw new Stop(409, "Somebody already changed this order.");
      else o.status = body.status;
    }
    if (body.paid) markPaid([o], ["cash", "upi", "card"].includes(body.paid) ? body.paid : "cash");
    changed(); return send(res, 200, { ok: true });
  }
  if (p[2] === "table" && tableOf(p[3])) {
    const t = tableOf(p[3]), list = db.orders.filter((o) => o.visit === t.visit);
    if (body.paid) markPaid(list, ["cash", "upi", "card"].includes(body.paid) ? body.paid : "cash");
    if (body.close) { if (bill(list).due) throw new Stop(409, "The bill is not paid yet."); if (list.some((o) => live(o) && o.status !== "served")) throw new Stop(409, "An order of this table is not served yet."); t.visit = randomUUID(); db.calls = db.calls.filter((c) => c.table !== Number(p[3])); }
    if (body.newCode) t.key = secret();
    changed(); return send(res, 200, { ok: true });
  }
  if (p[2] === "call") { db.calls = db.calls.filter((c) => c.id !== p[3]); changed(); return send(res, 200, { ok: true }); }
  if (p[2] === "dish" && menu.some((d) => d.id === p[3])) { db.soldOut = db.soldOut.filter((x) => x !== p[3]); if (body.soldOut) db.soldOut.push(p[3]); changed(); return send(res, 200, { ok: true }); }
  if (p[2] === "stop-offers") { for (const o of db.orders) if (o.phone === mobile(body.phone)) { o.consent = false; if (o.type === "table") o.phone = ""; } changed(); return send(res, 200, { ok: true }); }
  throw new Stop(404, "Not found.");
}

const server = http.createServer((req, res) => handle(req, res).catch((e) => {
  if (!(e instanceof Stop) && !(e instanceof URIError)) console.error(e);
  if (res.headersSent) return res.end();
  const code = e.code >= 400 && e.code < 600 ? e.code : e instanceof URIError ? 400 : 500, message = code === 500 ? "Something went wrong. Please try again." : e.message;
  if (req.url.startsWith("/api")) send(res, code, { error: message }); else send(res, code, message, "text/plain; charset=utf-8");
}));
server.on("error", (e) => { console.error(e.code === "EADDRINUSE" ? `\n  Port ${PORT} is busy. Is the system already running in another window?\n` : e); process.exit(1); });
server.listen(PORT, WIFI ? "0.0.0.0" : "127.0.0.1", () => {
  console.log(`\n  ${settings.restaurantName} is running\n\n  Website      ${address()}\n  Staff login  ${address()}/staff\n  Staff PIN    ${db.pin}\n\n  ${WIFI ? "Phones on this Wi-Fi can open it." : "Only this computer can open it. For phones, use the Wi-Fi start file."}\n  Keep this window open. Close it to stop.\n`);
});
