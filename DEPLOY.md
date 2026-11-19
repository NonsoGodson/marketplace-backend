# Deploying the API to Railway (Neon database)

1. **Push this folder to GitHub** (repo root = this folder, so `Dockerfile` is at the top).
2. Railway -> New Project -> Deploy from GitHub repo -> pick the repo. `railway.json` tells it to build the `Dockerfile` and health-check `/health`.
3. Service -> Variables, add:
   - `DATABASE_URL` — Neon connection string (pooled host, no `channel_binding`, add `&pgbouncer=true&connect_timeout=15`)
   - `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` — two different strong secrets (`openssl rand -base64 48`)
   - `JWT_ACCESS_TTL=15m`, `JWT_REFRESH_TTL=30d`
   - `CORS_ORIGIN` — website origin(s), comma-separated
   - `PAYSTACK_SECRET_KEY` — `sk_test_...` for now
   - `PAYMENT_CALLBACK_URL` — `https://<your website>/payment/callback`
   - (`PORT` is set by Railway automatically)
4. Service -> Settings -> Networking -> Generate Domain, then open `https://<that-domain>/health` — it should return `{"status":"ok"}`. Also try `https://<that-domain>/categories?type=SERVICE`.
5. Custom domain (optional, later): Networking -> Custom Domain -> `api.naijamarkethub.app`, then add the CNAME record Railway shows at your domain registrar.
6. Paystack dashboard -> Settings -> API & Webhooks: set the webhook URL to `https://<api domain>/payments/webhook`.
7. Put the final API address in the mobile app's `eas.json` (`API_URL`) before building.

Schema changes: this project has no Prisma migrations folder, so the Neon database was set up by hand/`db push`. The container never changes the schema on start.
