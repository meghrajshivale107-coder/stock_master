# Smart Dukaan AI

AI Business Growth Assistant for local shops. React + Vite + TypeScript + Tailwind + Recharts.

## Run locally

```bash
npm install
npm run dev
```

## Supabase authentication and cloud storage setup

1. Create a Supabase project at https://supabase.com/dashboard.
2. Open **Project Settings → API** (or API Keys) and copy the Project URL and the publishable/anon key. Never use or expose the `service_role` / secret key in this frontend project.
3. In the project root, create a file named `.env` by copying `.env.example`.
4. Put your values in `.env`:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
```

5. In Supabase, open **SQL Editor → New query**, paste all contents of `supabase-schema.sql`, and click **Run**.
6. In Supabase **Authentication → URL Configuration**, set the Site URL to your local URL while testing (for example `http://localhost:5173`). Add your deployed Vercel URL to Redirect URLs too.
7. In **Authentication → Providers → Email**, choose whether email confirmation is required. If enabled, users must confirm their email before logging in.
8. Restart the local server after changing `.env`:

```bash
npm run dev
```

New users can register with a shop name, email and password. Each authenticated account gets a separate `shop_data` row. Row Level Security policies ensure a user can access only the row whose `user_id` matches their Supabase Auth user ID.

## Vercel deployment

Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under **Project → Settings → Environment Variables** in Vercel for the environments you use. Redeploy after adding or changing environment variables. The anon/publishable key is intended for browser use when Row Level Security is correctly enabled. Never add a service-role key to a `VITE_` variable.

## Current implementation scope

- Supabase email/password registration, login, logout and forgot password (minimum 6 characters).
- Shop name saved as Supabase Auth user metadata.
- Cloud JSON storage per authenticated user with Row Level Security.
- Existing inventory, sales, udhaar, purchases and advisor modules remain in the application.
- The AI advisor still uses the existing optional Vercel Gemini endpoint with a rule-based fallback.

The separate administrator dashboard, relational tables for each business module, audit logs and production-grade role management are not included in this first authentication/database phase. They should be added as a separately secured phase, not simulated with a client-side admin password.
