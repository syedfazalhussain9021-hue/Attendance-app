# OrbitAttend

React + Vite attendance portal backed by Supabase and deployed on Vercel.

## Features
- Separate `/admin` administrator portal and `/employee` employee portal
- Google OAuth and email/password authentication
- Employee sign-up with email-confirmation and resend guidance
- Employee check-in using browser geolocation
- Server-side geofence validation through the Supabase `check_in` RPC
- One check-in per user per Pakistan-local date
- Admin dashboard, team directory, daily reports, and workplace map/radius settings
- Responsive desktop and mobile layout

## Environment variables
Set these in Vercel:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Never put a Supabase service-role key in browser code.

## Supabase Auth URL configuration
Set the Site URL to `https://attendance-app-fazal21.vercel.app` and add this redirect URL:
`https://attendance-app-fazal21.vercel.app/**`

Admin sign-in: `https://attendance-app-fazal21.vercel.app/admin`
Employee sign-in and registration: `https://attendance-app-fazal21.vercel.app/employee`

In Google Cloud OAuth, add this Authorized JavaScript origin:
`https://attendance-app-fazal21.vercel.app`

Keep the Supabase callback URI as:
`https://dtanollxsocdfvbfywsw.supabase.co/auth/v1/callback`

Google Client ID and Client Secret belong in Supabase Authentication > Providers > Google. Do not commit them to this repository.

## First admin
After creating the intended first account, promote its exact email from the Supabase SQL Editor using trusted app metadata:

```sql
UPDATE auth.users
SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
WHERE email = 'YOUR_EMAIL';
```

Sign out and sign back in so the refreshed session includes the admin role. Do not let users edit their own role.

## Attendance rules
The database calculates distance against the configured workplace and decides present/late status (late after 9:15 AM Asia/Karachi). Browser GPS can be inaccurate or spoofed; geofencing is a practical check, not proof of physical presence.

## Development
```bash
npm install
npm run dev
npm run build
```
