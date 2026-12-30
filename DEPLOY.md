# Free Deploy Guide — ALRAHIM

`render.yaml` is now configured for **Render Free** (₹0 / $0, **no credit card required**).

## Option 1: Render Free (Fastest — Zero Cost, No Card)

1. Go to [render.com](https://render.com) and sign in with **GitHub**.
2. Click **New + → Blueprint**.
3. Pick your repository: **`parth709/restaurant_system`**.
4. Render will ask for **`STAFF_PIN`** — type your own 6-digit PIN (example: `482916`).
   - `QR_SEED` is generated automatically by Render and stays fixed, so **printed Table 1–12 QR codes never break** even after restarts!
   - `RENDER_EXTERNAL_URL` is set automatically by Render, so QR codes point straight to your live `https://...onrender.com` link.
5. Click **Apply** and wait ~1–2 minutes for the build to go live.
6. Open `https://<your-app>.onrender.com/staff`, log in with your `STAFF_PIN`, open **QR codes** (`/codes`), and share/print them!

**Good to know on Render Free:**
- Spins down after 15 minutes of inactivity (~50s cold start when the next guest opens it).
- No persistent disk — orders reset when the container restarts/sleeps (your **menu, photos, Staff PIN, and QR codes all stay intact**).
- Connect `N8N_WEBHOOK_URL` to save every order permanently to Google Sheets for free if needed.

---

## Option 2: Oracle Cloud Always Free VPS (₹0 Forever + Persistent Disk)

If you want **24/7 no-sleep + orders saved permanently on disk** for free (requires card verification during signup, never charged on Always Free):
1. Create an Always Free Ubuntu VM on Oracle Cloud.
2. Install Node.js 22, PM2, and Caddy.
3. Clone `parth709/restaurant_system` and run: `pm2 start server.js --name alrahim && pm2 save`.
4. Point your domain (or free subdomain) with Caddy for automatic HTTPS.

---

## Option 3: Paid Persistent Hosting (Railway / Render Starter)

When running live daily restaurant traffic with zero sleep and permanent disk orders, use `Dockerfile` + `railway.json` with a volume mounted at `/data` (set `DATA_DIR=/data`), or upgrade Render to **Starter** + add a Persistent Disk at `/var/data`.
