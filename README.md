# Portal Permohonan Jawatan Kosong – MDPP

A simple static website for the MDPP job application portal. The page uses plain HTML, one JavaScript file, and a small configuration file. It does not need Node.js, npm, Vite, or a build step.

## Files to know

- `index.html` – page structure and external browser libraries.
- `app.js` – page behavior, form checks, uploads, and Supabase requests.
- `config.js` – your Supabase project URL and public key.
- `style.css` – small custom styles and print rules.
- `supabase/schema.sql` and `supabase/seed.sql` – database setup and example job listings.

## Configure Supabase

1. In Supabase, open **SQL Editor** and run `supabase/schema.sql`, then `supabase/seed.sql`.
2. In **Project Settings → API Keys**, copy the Project URL and the Publishable key (or legacy `anon` key).
3. Open `config.js` and replace the example values:

   ```js
   window.APP_CONFIG = {
     SUPABASE_URL: 'https://your-project.supabase.co',
     SUPABASE_KEY: 'your-publishable-or-anon-key',
   }
   ```

   The website runs in visitors' browsers, so this file must only contain the public key. **Never use a secret or `service_role` key.** Supabase Row Level Security and database functions protect the data.

## Run locally

Open the project folder in XAMPP and visit `http://localhost/portal-jawatan-mdpp/`, or use any static web server. Opening `index.html` directly may prevent browser requests from working correctly.

## Publish

Upload the project files as-is to any static web host, including Cloudflare Pages. Set the build command to **None** and the output directory to the project root (or `/`). Keep `config.js` beside `index.html`.

The app loads Tailwind CSS, Supabase JS, Font Awesome, and the font from public CDNs, so an internet connection is needed to load those libraries.

## What the portal does

- Reads active jobs and advert dates from Supabase.
- Checks form data and uploads documents to the private `dokumen` bucket.
- Submits applications through the `hantar_permohonan` database function.
- Checks application status using both the applicant's IC number and reference number through `semak_status`.

HR can manage job listings and applications in the Supabase dashboard. Review the privacy notice and security setup before using real applicant information.
