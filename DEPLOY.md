# Deploy ALRAHIM (24/7 Cloud Hosting)

These files prepare `RESTAURANT-SYSTEM/` for 24/7 hosting on **Railway** or **Render** (no npm packages, pure Node.js 22).

> **Important:** Do **not** upload or commit the local `data/` folder — `.gitignore` and `.dockerignore` already exclude it. Your live host will generate a fresh `orders.json` (with its own Staff PIN and table QR keys) inside its persistent disk.

---

## Option A: Railway (Recommended — Easiest)

1. Push **only the contents of `RESTAURANT-SYSTEM/`** to a **private GitHub repository**.
2. Go to [railway.com](https://railway.com) → **New Project** → **Deploy from GitHub repo** → pick your repo.
   - Railway automatically detects `Dockerfile` and `railway.json`.
3. Open your service → **Volumes** → **Add Volume**:
   - Mount path: **`/data`**
   - *(This keeps orders, Staff PIN, and printed QR codes safe across restarts/redeploys.)*
4. Go to **Variables** (optional):
   - `PUBLIC_ADDRESS` — set this **only** if you connect a custom domain (e.g. `https://order.alrahim.com`). Otherwise Railway's `RAILWAY_PUBLIC_DOMAIN` is picked up automatically.
   - `N8N_WEBHOOK_URL` — optional, for Google Sheets / WhatsApp offers.
5. Open **Settings → Networking → Generate Domain** (gives you a free HTTPS URL like `https://alrahim-production.up.railway.app`).
6. Open **Deploy Logs** and copy the printed **Staff PIN**.
7. Visit `https://<your-domain>/staff`, sign in with the PIN, open **QR codes** (`/codes`), and print your final table QR codes!

---

## Option B: Render (Blueprint — Starter Plan + Disk)

1. Push **only the contents of `RESTAURANT-SYSTEM/`** to a **private GitHub repository**.
2. Go to [render.com](https://render.com) → **New +** → **Blueprint** → select your repo.
   - Render reads `render.yaml` automatically (`plan: starter`, Node 22, 1 GB persistent disk at `/var/data`, `DATA_DIR=/var/data`, `startCommand: npm run wifi`).
   - *(Do not use the free plan without a disk — restarts wipe orders, Staff PIN, and QR codes.)*
3. Once live, Render automatically sets `RENDER_EXTERNAL_URL` so QR codes point to your HTTPS URL (set `PUBLIC_ADDRESS` if adding a custom domain).
4. Check **Logs** for your generated **Staff PIN**, log in at `/staff`, open `/codes`, and print your final table QR codes.

---

## Before Going Live With Real Customers

- Update `settings.json` when ready for real payments:
  - Set `"upiId": "yourupi@bank"`
  - Set `"demoPayments": false`
  - *(Remember: staff still verify every UPI/cash/card payment manually.)*
- Remove any sample veg dishes you don't serve from `menu.json`.
- Optionally compress the larger generated food photos in `public/photos/` for faster mobile loading.
- If you add a custom domain later, set `PUBLIC_ADDRESS` (no trailing slash) and re-print `/codes`.
