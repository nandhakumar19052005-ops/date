# A little date for us ♡

A responsive five-step date invitation with a private admin dashboard, a JSON-backed booking API, Telegram notifications for the host, and an optional confirmation email for the guest. For local development, Express serves both frontend and API. For public deployment, Cloudflare Pages hosts the frontend and a separate HTTPS Node host runs the backend.

## What is included

- Playful invitation with a moving “NO” button, a personalized name, heart/confetti effects, and a CSS-drawn puppy.
- Date/time and food selection saved in browser local storage.
- Server-validated final confirmation, saved to `backend/data/bookings.json`.
- The host's Telegram notification and the guest's optional confirmation email are sent only after the final confirmation. Each channel has its own delivery status; retries skip channels that already succeeded.
- The Cloudflare Pages build contains only the invitation frontend; it connects to the separately hosted API using a public backend URL configured at build time.
- Password-protected admin dashboard at `/admin`, with confirmation details, notification delivery status, retry, delete, and logout actions.
- Short-lived, signed, HTTP-only admin cookie; login and confirmation rate limits; secure headers; and a same-origin guard on admin changes.
- Optional Web Audio-generated background melody. It only plays after the music button is pressed; it does not require an audio download.

The puppy is an original inline SVG and the food/flower illustrations use emoji and CSS, so the experience does not depend on third-party image hosts or placeholder GIFs.

## Requirements

- Node.js 20 or newer
- npm
- A Telegram bot and the host's Telegram chat ID
- SMTP credentials for the email address that will send the guest confirmation email (optional until an email is entered)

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

4. Open `backend\.env` and set your admin credentials, Telegram bot credentials, and a random `SESSION_SECRET`. For guest emails, also set the SMTP credentials below. Generate a session secret with:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

5. Configure Telegram and, if you want guest confirmation emails, SMTP as described below. Then start the app:

   ```powershell
   npm start
   ```

6. Visit [http://localhost:3000](http://localhost:3000). Open [http://localhost:3000/admin](http://localhost:3000/admin) for the private dashboard.

For development with automatic server restarts, use `npm run dev`. The `.env` file and booking database are excluded from Git.

## Notifications

The host receives date details through **Telegram only**. If the guest enters an email address, that address receives the confirmation email after the final confirmation button is pressed. Leaving the email field blank skips guest email; it does not change the host's Telegram notification.

### Telegram setup

1. In Telegram, message **@BotFather**, create a bot with `/newbot`, and copy its bot token.
2. Start a conversation with your new bot and send it `/start`. A bot cannot message you until you have started the conversation.
3. Obtain your chat ID using the official Telegram Bot API `getUpdates` method. Keep the bot token private; do not paste it into frontend code, screenshots, public issue trackers, or a public terminal log.
4. Put the values in `backend\.env`:

   ```dotenv
   TELEGRAM_BOT_TOKEN=your_private_bot_token
   TELEGRAM_CHAT_ID=your_numeric_chat_id
   ```

### Guest email setup (optional)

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

After **YES, CONFIRM OUR DATE**, the server tries both deliveries independently: Telegram to the configured host chat, and email to the guest only when she entered an address. A missing/failed email setup does not stop the booking or Telegram delivery. The admin dashboard shows per-channel results; retry only attempts failed channels, so a successful Telegram alert or email is not resent.

## Admin and data

- Admin credentials are configured only in `backend/.env`; login is rate-limited. Use a stronger password before deploying online.
- The signed admin cookie is HTTP-only, `SameSite=Strict`, and expires after eight hours. In production it is marked `Secure`, so deploy behind HTTPS.
- Confirmations are written atomically to `backend/data/bookings.json`. Back up this file. For deployment, attach persistent storage to the directory containing the database; an ephemeral container filesystem can lose bookings on redeploy.
- Only one server instance should write to this JSON database. Use a transactional database before running multiple app instances.
- Admin deletion permanently removes the selected booking; the dashboard asks for confirmation first.
- If a process stops during notification delivery, the booking remains saved and interrupted channels are marked failed at the next startup for a manual retry.
- To clear local test data, stop the server and remove the specific file `backend/data/bookings.json`.

## Deploy online

The deployment uses two services: Cloudflare Pages hosts the public invitation, and a Node web host (such as Render) runs the API, database writes, admin dashboard, Telegram, and email. Cloudflare Pages cannot run the Node backend itself.

1. Create a **new repository named `romantic-date`** in your GitHub account. Keep the existing `bill-print` repository unchanged. Push this project to the new repository's `main` branch.
2. Deploy the repository root as a Node web service. Use `npm install` as the build command and `npm start` as the start command.
3. Configure these backend environment variables in the host's private settings: `ADMIN_USERNAME`, a strong `ADMIN_PASSWORD`, `SESSION_SECRET` (at least 32 random characters), `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `FRONTEND_ORIGINS=https://for-us-romantic-date.pages.dev`, `NODE_ENV=production`, and `TRUST_PROXY=1` when behind the host's HTTPS proxy. Add `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_SECURE`, `EMAIL_USER`, `EMAIL_PASSWORD`, and `EMAIL_FROM` if guest email is enabled. Never publish `backend/.env`.
4. Attach persistent storage for `backend/data` and set `BOOKINGS_FILE` to a file on that mounted disk. The JSON file on an ephemeral disk can be lost when the service restarts or redeploys. The admin dashboard stays on the backend host at `/admin`, so its login cookie remains same-origin.
5. After the backend is deployed, create a Cloudflare Pages project named `for-us-romantic-date` and connect it to the new GitHub repository. Set the production build command to `npm run build:pages`, the output directory to `dist/pages`, and `API_BASE_URL` to the backend's HTTPS base URL (for example, `https://your-service.onrender.com`). Set Node.js to version 20 for the Pages build.
6. Cloudflare then publishes the invitation at `https://for-us-romantic-date.pages.dev/` (if that project name is available); the admin dashboard remains at `https://your-service.onrender.com/admin`. The Pages URL uses the project name, not your personal GitHub username.
7. Test a real booking after configuring Telegram/SMTP. The booking stays in the backend database; notifications are delivered by the backend, never by Cloudflare Pages.

`npm run build:pages` builds the frontend artifact locally and requires `API_BASE_URL`. For development, the default empty API base keeps the frontend and Express API on the same origin at `http://localhost:3000`.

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
