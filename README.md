# Portal Permohonan Jawatan Kosong – MDPP

A simple static website for the MDPP job application portal. The page uses plain HTML, one JavaScript file, and a small configuration file. It does not need Node.js, npm, Vite, or a build step.

## Files to know

- `index.html` – page structure and external browser libraries.
- `app.js` – page behavior, form checks, uploads, and Supabase requests.
- `config.js` – your Supabase project URL and public key.
- `style.css` – small custom styles and print rules.
- `supabase/schema.sql` and `supabase/seed.sql` – database setup and example job listings.
- `supabase/functions/interview-email/index.ts` – server-side interview email sender.

## Configure Supabase

1. In Supabase, open **SQL Editor** and run `supabase/schema.sql`, then `supabase/seed.sql`. If the project already uses an older schema, run the updated `schema.sql` again to add the review decision field and update the status function.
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
- Lets applicants print or save a report of their submitted application after successful submission.
- Checks application status using both the applicant's IC number and reference number through `semak_status`.

New applications stay pending until staff updates them. In Supabase **Table Editor → permohonan**, leave `keputusan` as `NULL` while reviewing. To invite someone to an interview, add the interview date, time, and location to `catatan`, then set `status` to `DIPANGGIL TEMU DUGA`. The applicant sees the invitation on their next status check. If email notifications are configured as below, an email is also sent. For the final decision, set `keputusan` to `true` to accept or `false` to reject. The final decision takes precedence over the interview status.

## Set up interview invitation emails

Email is sent by a Supabase Edge Function through Resend; credentials stay on the server and are never added to `config.js`.

1. Create a Resend account, verify a sender domain you control, and create an API key. Do not use an MDPP address unless you are authorized to send from it.
2. In Supabase **SQL Editor**, run the updated `supabase/schema.sql`. It creates a private email log and a function that prevents duplicate sends.
3. In Supabase **Edge Functions**, create a function named `interview-email`, paste in `supabase/functions/interview-email/index.ts`, disable JWT verification for this function, and deploy it. The function authenticates the database webhook with its own secret header.
4. In the Edge Function secrets/settings, set:
   - `RESEND_API_KEY` – the Resend API key.
   - `EMAIL_FROM` – an address on your verified sender domain, e.g. `eJawatan <notis@your-verified-domain>`.
   - `WEBHOOK_SECRET` – a long random value used only by the webhook and function.
   - Supabase provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions automatically. The service role key must stay server-side; never add it to the website or GitHub.
5. In Supabase **Database → Webhooks**, create an HTTP webhook for `UPDATE` on `public.permohonan`. Set the URL to `https://YOUR-PROJECT-REF.supabase.co/functions/v1/interview-email` and add the header `x-webhook-secret` with the same `WEBHOOK_SECRET`. Set the function's JWT verification off because the webhook uses this header instead.
6. Test with an application that uses your own email address. Enter the interview schedule in `catatan` before setting `status` to `DIPANGGIL TEMU DUGA`. Changing the schedule while the status is still an interview invitation sends an updated email. Check the `interview_email_log` table and Edge Function logs if delivery fails.

Only updates that invite an applicant (or change the invitation details) send email. The applicant can still check their status in the portal if email is delayed or not delivered.

HR can manage job listings and applications in the Supabase dashboard. Review the privacy notice and security setup before using real applicant information.
