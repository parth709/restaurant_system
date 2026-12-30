export const $app = document.getElementById("app");
/** h("div", { class: "card", onclick }, "text", child). Text is always text, never HTML. */
export const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (["value", "checked", "disabled"].includes(k)) e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return e;
};
export const rupees = (n) => "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const toast = (t, bad) => { const e = document.getElementById("toast"); e.textContent = t; e.className = bad ? "show bad" : "show"; clearTimeout(toast.t); toast.t = setTimeout(() => (e.className = ""), 4200); };
export const api = async (path, body) => {
  let r;
  try { r = await fetch("/api/" + path, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); }
  catch { throw Object.assign(new Error("No connection. Please check the Wi-Fi."), { offline: true }); }
  const d = await r.json().catch(() => ({ error: "Something went wrong." }));
  if (!r.ok) throw Object.assign(new Error(d.error), { code: r.status });
  return d;
};
/** Runs a button's work once, and shows a clear message if it fails. */
export const act = (fn) => async (ev) => { const b = ev.currentTarget; if (b.disabled) return; b.disabled = true; try { await fn(ev); } catch (e) { toast(e.message, true); } finally { b.disabled = false; } };
/** Calls `load` now, on every change in the restaurant, and every 20 seconds in case the live line is cut. */
export const live = (load) => { let busy = false, again = false; const go = async () => { if (busy) return void (again = true); busy = true; try { await load(); } catch (e) { toast(e.message, true); } busy = false; if (again) { again = false; go(); } }; new EventSource("/api/events").onmessage = go; setInterval(go, 20000); return go; };
export const extras = (l) => [...l.removed.map((x) => "No " + x.toLowerCase()), ...l.added.map((x) => "+ " + x)].join(", ");
export const LABEL = { new: "New", accepted: "Accepted", preparing: "Preparing", ready: "Ready", served: "Served", cancelled: "Cancelled" };
export const steps = (o) => {
  if (o.status === "cancelled") return h("p", { class: "tag bad" }, "Cancelled by the restaurant");
  const list = ["accepted", "preparing", "ready"], at = ["new", ...list, "served"].indexOf(o.status);
  const say = { accepted: "The kitchen has it", preparing: "Being cooked now", ready: o.type === "table" ? "Coming to you" : o.type === "delivery" ? "On its way soon" : "Please collect it" };
  return h("ol", { class: "steps" }, at === 0 && h("li", { class: "wait" }, "Sent. Waiting for the kitchen"), list.map((s, i) => h("li", { class: (at > i ? "done " : "") + (s === "ready" && at > i ? "ready" : "") }, h("b", {}, LABEL[s]), at === i + 1 && h("span", {}, say[s]))));
};
export const lines = (o) => h("ul", { class: "lines" }, o.lines.map((l) => h("li", {}, h("span", {}, h("b", {}, `${l.qty} × ${l.name}`), extras(l) && h("small", {}, extras(l))), h("span", {}, rupees(l.sum)))));
/** Plays a branded welcome intro overlay once per session key, then reveals the menu. */
export const showIntro = (name, { badge = "", tagline = "Royal Biryani · Fresh Flavours", key = "intro", force = false } = {}) => {
  if (!force) { try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, "1"); } catch { /* private window */ } }
  const label = /^hotel\b/i.test(name) ? name : `HOTEL ${name}`;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ns = "http://www.w3.org/2000/svg";
  const svg = (tag, attrs = {}, kids = []) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); kids.forEach((c) => e.append(c)); return e; };
  const emblem = svg("svg", { viewBox: "0 0 88 88", class: "intro-emblem", "aria-hidden": "true" }, [
    svg("circle", { cx: "44", cy: "44", r: "40", class: "intro-ring" }),
    svg("circle", { cx: "44", cy: "44", r: "34", class: "intro-ring inner" }),
    svg("path", { d: "M24 52c0-11 9-20 20-20s20 9 20 20H24Z", class: "intro-cloche" }),
    svg("path", { d: "M20 56h48", class: "intro-base" }),
    svg("circle", { cx: "44", cy: "28", r: "3.2", class: "intro-knob" }),
    svg("path", { d: "M37 22c0-3 2.5-4.5 2.5-7M44 20c0-3 2.5-4.5 2.5-7M51 22c0-3 2.5-4.5 2.5-7", class: "intro-steam" }),
  ]);
  const sparks = Array.from({ length: 14 }, () => h("span", { class: "spark" }));
  let done = false;
  const close = () => {
    if (done) return; done = true; clearTimeout(timer);
    overlay.classList.add("out");
    document.body.classList.add("intro-done");
    setTimeout(() => overlay.remove(), reduced ? 120 : 650);
    setTimeout(() => document.body.classList.remove("intro-done"), reduced ? 200 : 1200);
  };
  const overlay = h("div", { class: "intro", role: "dialog", "aria-label": `Welcome to ${label}`, onclick: close },
    h("div", { class: "intro-bg" }, h("div", { class: "intro-glow" }), ...sparks),
    h("div", { class: "intro-core" },
      emblem,
      h("p", { class: "intro-kicker" }, "WELCOME TO"),
      h("div", { class: "intro-title" }, h("span", {}, label.toUpperCase())),
      h("div", { class: "intro-line" }, h("i", {})),
      badge && h("span", { class: "intro-badge" }, badge),
      h("p", { class: "intro-tag" }, tagline),
    ),
    h("div", { class: "intro-foot" },
      h("div", { class: "intro-bar" }, h("span", {})),
      h("small", { class: "intro-skip" }, "Tap anywhere to open menu"),
    ),
  );
  document.body.append(overlay);
  requestAnimationFrame(() => overlay.classList.add("in"));
  const timer = setTimeout(close, reduced ? 450 : 2700);
};
/** The bill with the ways to pay that are switched on. `pay(how)` tells the server. */
export const payBox = (bill, claimed, pay) => h("section", { class: "card pay" },
  h("div", { class: "row" }, h("span", {}, bill.due ? "To pay" : "Bill"), h("strong", { class: "big" }, rupees(bill.due || bill.total))),
  !bill.due ? h("p", { class: "tag ok" }, "Paid") : [
    claimed && h("p", { class: "tag" }, claimed === "upi" ? "Staff are checking your UPI payment" : "Staff are coming to take the payment"),
    bill.demo && h("button", { class: "main", onclick: act(() => pay("demo")) }, `Pay ${rupees(bill.due)} online (demo)`),
    bill.demo && h("small", {}, "Demo: no money moves."),
    bill.upi && h("a", { class: "main", href: bill.upi }, `Pay ${rupees(bill.due)} with UPI`),
    bill.upi && claimed !== "upi" && h("button", { onclick: act(() => pay("upi")) }, "I have paid with UPI"),
    claimed !== "counter" && h("button", { onclick: act(() => pay("counter")) }, "Pay by cash or card")]);
