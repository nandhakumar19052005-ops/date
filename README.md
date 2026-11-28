# A little date for us ♡

A responsive date invitation with a private admin dashboard, a JSON-backed booking API, Telegram notifications for the host, and an optional email channel for API-submitted guest addresses. For local development, Express serves both frontend and API. GitHub Pages hosts the public invitation; a separate HTTPS Node host is needed for server-saved bookings, admin access, and notifications.

## What is included

- Playful invitation with a moving “NO” button, a personalized name, heart/confetti effects, and a CSS-drawn puppy.
- Date/time, optional meet-up place, and food selection saved in browser local storage, with a date countdown.
- Server-validated final confirmation, saved to `backend/data/bookings.json`.
- The host's Telegram notification and optional guest email are sent only after the final confirmation. The invitation page does not collect email addresses; email delivery is available for API bookings that include a recipient. Each channel has its own delivery status; retries skip channels that already succeeded.
- The GitHub Pages build contains only the invitation frontend. Without a deployed Node backend, final confirmation is saved only in the visitor's browser and displays a thank-you page; no server booking or notification is sent.
- Password-protected admin dashboard at `/admin`, with confirmation details, notification delivery status, retry, delete, and logout actions.
- Short-lived, signed, HTTP-only admin cookie; login and confirmation rate limits; secure headers; and a same-origin guard on admin changes.
- Optional Web Audio-generated background melody. It only plays after the music button is pressed; it does not require an audio download.

The puppy is an original inline SVG and the food/flower illustrations use emoji and CSS, so the experience does not depend on third-party image hosts or placeholder GIFs.

## Requirements

- Node.js 20 or newer
- npm
- A Telegram bot and the host's Telegram chat ID
- SMTP credentials only if enabling guest email notifications for API-submitted bookings (optional)

## Run locally in VS Code

1. Open the `romantic-date` folder in VS Code.
2. In the integrated terminal, install dependencies:

   ```powershell
   npm install
   ```

3. If `backend\.env` does not already exist, create your private environment file:

   ```powershell
   if (!(Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
   ```

4. Open `backend\.env` and set your admin credentials, Telegram bot credentials, and a random `SESSION_SECRET`. To enable guest emails for API-submitted bookings, also set the SMTP credentials below. Generate a session secret with:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

5. Configure Telegram and, if needed, SMTP as described below. Then start the app:

   ```powershell
   npm start
   ```

6. Visit [http://localhost:3000](http://localhost:3000). Open [http://localhost:3000/admin](http://localhost:3000/admin) for the private dashboard.

For development with automatic server restarts, use `npm run dev`. The `.env` file and booking database are excluded from Git.

## Notifications

The host receives date details through **Telegram**. The invitation page does not ask the guest for an email address. The optional SMTP channel only sends an email when a booking submitted directly to the API includes a guest email; this does not change the host's Telegram notification.

### Telegram setup

1. In Telegram, message **@BotFather**, create a bot with `/newbot`, and copy its bot token.
2. Start a conversation with your new bot and send it `/start`. A bot cannot message you until you have started the conversation.
3. Obtain your chat ID using the official Telegram Bot API `getUpdates` method. Keep the bot token private; do not paste it into frontend code, screenshots, public issue trackers, or a public terminal log.
4. Put the values in `backend\.env`:

   ```dotenv
   TELEGRAM_BOT_TOKEN=your_private_bot_token
   TELEGRAM_CHAT_ID=your_numeric_chat_id
   ```

### Optional API guest email setup

Set SMTP credentials for an email address you control in `backend\.env`:

```dotenv
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=465
EMAIL_SECURE=true
EMAIL_USER=your-sender@gmail.com
EMAIL_PASSWORD=your-gmail-app-password
EMAIL_FROM=Your Name <your-sender@gmail.com>
```

For Gmail, use a Google **App Password** (with 2-Step Verification enabled), not your normal account password. Other email providers may require a different SMTP host, port, and TLS setting. Keep SMTP credentials private and restart the server after changing them.

After **YES, CONFIRM OUR DATE**, the server tries Telegram to the configured host chat. It sends a guest email only if an API booking included an email address. A missing/failed email setup does not stop the booking or Telegram delivery. The admin dashboard shows per-channel results; retry only attempts failed channels, so a successful Telegram alert or email is not resent.

## Admin and data

- Admin credentials are configured only in `backend/.env`; login is rate-limited. Use a stronger password before deploying online.
- The signed admin cookie is HTTP-only, `SameSite=Strict`, and expires after eight hours. In production it is marked `Secure`, so deploy behind HTTPS.
- Confirmations are written atomically to `backend/data/bookings.json`. Back up this file. For deployment, attach persistent storage to the directory containing the database; an ephemeral container filesystem can lose bookings on redeploy.
- Only one server instance should write to this JSON database. Use a transactional database before running multiple app instances.
- Admin deletion permanently removes the selected booking; the dashboard asks for confirmation first.
- If a process stops during notification delivery, the booking remains saved and interrupted channels are marked failed at the next startup for a manual retry.
- To clear local test data, stop the server and remove the specific file `backend/data/bookings.json`.

## Deploy online

### GitHub Pages preview

The invitation is deployed from this repository by `.github/workflows/pages.yml`.

1. In GitHub, open **Settings → Pages** for this repository and select **GitHub Actions** as the build/deployment source.
2. Push the workflow to `main` (already included), then open the **Actions** tab and wait for **Deploy romantic date to GitHub Pages** to finish.
3. GitHub Pages publishes the invitation at `https://nandhakumar19052005-ops.github.io/date/` once repository Pages are enabled.

The Pages build animates the full invitation and shows the thank-you screen; selections and the local confirmation stay in the visitor's browser. It does not create a server booking or send Telegram/email. To enable those features, also deploy the Node backend as an HTTPS web service (for example, Render): set `npm install` and `npm start`, configure the secret backend variables described above, use persistent storage for the JSON database, and set `FRONTEND_ORIGINS=https://nandhakumar19052005-ops.github.io`. Then set `API_BASE_URL` in the GitHub Pages build to that backend's HTTPS base URL. Never upload `backend/.env`.

For development, the default empty API base keeps the frontend and Express API on the same origin at `http://localhost:3000`.

## API overview

- `GET /api/health` — service health
- `POST /api/bookings` — validate and save a confirmed booking; requires an `Idempotency-Key` UUID
- `POST /api/admin/login` — admin sign-in
- `GET /api/admin/session` — current admin sign-in status
- `POST /api/admin/logout` — clear admin cookie
- `GET /api/admin/bookings` — list bookings (admin)
- `POST /api/admin/bookings/:id/retry` — retry a failed notification (admin)
- `DELETE /api/admin/bookings/:id` — delete a booking (admin)

Run the focused backend and API tests with `npm test`.
