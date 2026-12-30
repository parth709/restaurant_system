import { $app, api, h, toast } from "./common.js";
try {
  const s = await api("staff/codes");
  const card = (n, title, text) => h("article", {}, h("p", {}, s.restaurant), h("img", { src: `/api/staff/code/${n}`, alt: `QR code: ${title}` }), h("h2", {}, title), h("p", {}, text));
  $app.append(h("header", { class: "noprint" }, h("a", { href: "/manager" }, "Back"), h("button", { class: "main", onclick: () => print() }, "Print")),
    !s.phones && h("p", { class: "warn noprint" }, "These codes work only on this computer. For phones, start the system with the Wi-Fi start file, then print."), h("p", { class: "noprint" }, `Address in the codes: ${s.address}`),
    h("div", { class: "sheet" }, s.tables.map((n) => card(n, `Table ${n}`, "Scan to see the menu and order")), card("site", "Takeaway and delivery", "Scan to order from home")));
  if (!s.phones) $app.querySelectorAll("article").forEach((a, i) => i < s.tables.length && a.append(h("button", { class: "noprint", onclick: async () => window.open((await api(`staff/table-link/${i + 1}`)).link) }, "Open")));
} catch (e) { if (e.code === 401) location.href = "/staff"; else toast(e.message, true); }
