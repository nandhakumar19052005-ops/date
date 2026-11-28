const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const temporaryDirectory = path.join(os.tmpdir(), `romantic-date-test-${crypto.randomUUID()}`);
process.env.BOOKINGS_FILE = path.join(temporaryDirectory, "bookings.json");
process.env.ADMIN_USERNAME = "test-admin";
process.env.ADMIN_PASSWORD = "a-long-test-password";
process.env.SESSION_SECRET = "test-session-secret-with-more-than-32-characters";
process.env.NODE_ENV = "test";
process.env.TELEGRAM_BOT_TOKEN = "";
process.env.TELEGRAM_CHAT_ID = "";
process.env.FRONTEND_ORIGINS = "https://for-us-romantic-date.pages.dev,https://test.pages.dev";

const { createApp } = require("../backend/server");
const { validateBooking } = require("../backend/routes/booking");
const { listBookings } = require("../backend/database");
const { sendNotification } = require("../backend/notification");
const nodemailer = require("nodemailer");

let server;
let baseUrl;

function futureDate(days = 2) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function validPayload(overrides = {}) {
  return {
    girlfriendName: "Avery",
    date: futureDate(),
    timezoneOffset: new Date().getTimezoneOffset(),
    timeOption: "Evening",
    food: "Sushi",
    ...overrides,
  };
}

before(async () => {
  await fs.mkdir(temporaryDirectory, { recursive: true });
  await new Promise((resolve) => {
    server = createApp().listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await fs.rm(temporaryDirectory, { recursive: true, force: true });
});

test("validates date, time, food, name, local timezone, and idempotency key", () => {
  const id = crypto.randomUUID();
  assert.equal(validateBooking(validPayload(), id), null);
  assert.match(validateBooking(validPayload({ date: "not-a-date" }), id), /valid date/i);
  assert.match(validateBooking(validPayload({ food: "Cake" }), id), /food/i);
  assert.match(validateBooking(validPayload({ girlfriendName: "Avery\nInjected" }), id), /name/i);
  assert.equal(validateBooking(validPayload({ girlfriendEmail: "avery@example.com" }), id), null);
  assert.match(validateBooking(validPayload({ girlfriendEmail: "not-an-email" }), id), /email/i);
  assert.equal(validateBooking(validPayload({ location: "Starbucks by the park" }), id), null);
  assert.match(validateBooking(validPayload({ location: "x".repeat(101) }), id), /meet-up place/i);
  assert.match(validateBooking(validPayload({ location: "Cafe\nInjected" }), id), /meet-up place/i);
  assert.equal(validateBooking(validPayload({ food: "Starbucks" }), id), null);
  assert.match(validateBooking(validPayload({ food: "Ramen" }), id), /food/i);
  assert.match(validateBooking(validPayload({ timeOption: "Custom", customTime: "25:61" }), id), /custom time/i);
  assert.match(validateBooking(validPayload({ timezoneOffset: 900 }), id), /time zone/i);
  assert.match(validateBooking(validPayload(), "not-a-uuid"), /submission ID/i);
});

test("allows the configured GitHub Pages origin and rejects other browser origins", async () => {
  const preflight = await fetch(`${baseUrl}/api/bookings`, {
    method: "OPTIONS",
    headers: {
      Origin: "https://for-us-romantic-date.pages.dev",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type,idempotency-key",
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "https://for-us-romantic-date.pages.dev");

  const denied = await fetch(`${baseUrl}/api/health`, { headers: { Origin: "https://attacker.example" } });
  assert.equal(denied.status, 403);
});

test("saves a booking, reports actual Telegram failure, and deduplicates repeat submissions", async () => {
  const submissionId = crypto.randomUUID();
  const payload = validPayload({ girlfriendEmail: "avery@example.com", location: "Starbucks by the park" });
  const first = await fetch(`${baseUrl}/api/bookings`, {
    method: "POST",
    headers: { "content-type": "application/json", "Idempotency-Key": submissionId },
    body: JSON.stringify(payload),
  });
  assert.equal(first.status, 201);
  const firstBody = await first.json();
  assert.equal(firstBody.booking.status, "CONFIRMED");
  assert.equal(firstBody.booking.notification, "failed");
  assert.match(firstBody.booking.notificationError, /not configured/i);
  assert.deepEqual(firstBody.booking.notificationChannels, { telegram: "failed", email: "failed" });

  const second = await fetch(`${baseUrl}/api/bookings`, {
    method: "POST",
    headers: { "content-type": "application/json", "Idempotency-Key": submissionId },
    body: JSON.stringify(payload),
  });
  assert.equal(second.status, 200);
  const secondBody = await second.json();
  assert.equal(secondBody.booking.id, firstBody.booking.id);
  const [stored] = await listBookings();
  assert.equal(stored.notification.attempts, 1);
  assert.equal(stored.girlfriendName, "Avery");
  assert.equal(stored.girlfriendEmail, "avery@example.com");
  assert.equal(stored.location, "Starbucks by the park");
});

test("sends Telegram to the owner, emails the guest, and retries only failed channels", async () => {
  const originalFetch = global.fetch;
  const originalCreateTransport = nodemailer.createTransport;
  const savedEnvironment = {
    TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
    TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID,
    EMAIL_HOST: process.env.EMAIL_HOST,
    EMAIL_PORT: process.env.EMAIL_PORT,
    EMAIL_SECURE: process.env.EMAIL_SECURE,
    EMAIL_USER: process.env.EMAIL_USER,
    EMAIL_PASSWORD: process.env.EMAIL_PASSWORD,
    EMAIL_FROM: process.env.EMAIL_FROM,
  };
  let telegramAttempts = 0;
  let emailAttempts = 0;
  let telegramChatId;
  let telegramText;
  let emailRecipient;
  process.env.TELEGRAM_BOT_TOKEN = "test-token";
  process.env.TELEGRAM_CHAT_ID = "owner-chat-id";
  process.env.EMAIL_HOST = "smtp.example.com";
  process.env.EMAIL_PORT = "465";
  process.env.EMAIL_SECURE = "true";
  process.env.EMAIL_USER = "sender@example.com";
  process.env.EMAIL_PASSWORD = "test-app-password";
  process.env.EMAIL_FROM = "Date host <sender@example.com>";
  global.fetch = async (url, options) => {
    telegramAttempts += 1;
    const message = JSON.parse(options.body);
    telegramChatId = message.chat_id;
    telegramText = message.text;
    return { ok: true, json: async () => ({ ok: true }) };
  };
  nodemailer.createTransport = () => ({
    sendMail: async (mail) => {
      emailAttempts += 1;
      emailRecipient = mail.to;
      if (emailAttempts === 1) throw new Error("temporary SMTP outage");
    },
  });

  try {
    const booking = {
      id: "notification-test",
      girlfriendName: "Avery",
      girlfriendEmail: "avery@example.com",
      location: "Starbucks by the park",
      date: futureDate(),
      timeLabel: "Evening",
      food: "Sushi",
      notification: {
        status: "sending",
        telegram: { status: "pending", sentAt: null, lastError: null },
        email: { status: "pending", recipient: "avery@example.com", sentAt: null, lastError: null },
      },
    };
    const first = await sendNotification(booking);
    assert.equal(first.status, "failed");
    assert.equal(first.telegram.status, "sent");
    assert.equal(first.email.status, "failed");
    assert.equal(telegramChatId, "owner-chat-id");
    assert.match(telegramText, /Meet-up place: Starbucks by the park/);
    assert.equal(emailRecipient, "avery@example.com");

    const retry = await sendNotification({ ...booking, notification: { ...booking.notification, ...first } });
    assert.equal(retry.status, "sent");
    assert.equal(retry.telegram.status, "sent");
    assert.equal(retry.email.status, "sent");
    assert.equal(telegramAttempts, 1);
    assert.equal(emailAttempts, 2);
  } finally {
    global.fetch = originalFetch;
    nodemailer.createTransport = originalCreateTransport;
    for (const [key, value] of Object.entries(savedEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("protects the admin dashboard and supports login, listing, deletion, and logout", async () => {
  const unauthorized = await fetch(`${baseUrl}/api/admin/bookings`);
  assert.equal(unauthorized.status, 401);

  const wrongLogin = await fetch(`${baseUrl}/api/admin/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "test-admin", password: "wrong" }),
  });
  assert.equal(wrongLogin.status, 401);

  const login = await fetch(`${baseUrl}/api/admin/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "test-admin", password: "a-long-test-password" }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const session = await fetch(`${baseUrl}/api/admin/session`, { headers: { cookie } });
  assert.deepEqual(await session.json(), { authenticated: true });

  const listing = await fetch(`${baseUrl}/api/admin/bookings`, { headers: { cookie } });
  const { bookings } = await listing.json();
  assert.equal(bookings.length, 1);
  const deletion = await fetch(`${baseUrl}/api/admin/bookings/${bookings[0].id}`, { method: "DELETE", headers: { cookie } });
  assert.equal(deletion.status, 204);
  assert.equal((await listBookings()).length, 0);

  const logout = await fetch(`${baseUrl}/api/admin/logout`, { method: "POST", headers: { cookie } });
  assert.equal(logout.status, 200);
  const noLongerAuthenticated = await fetch(`${baseUrl}/api/admin/bookings`, { headers: { cookie } });
  assert.equal(noLongerAuthenticated.status, 401);
});
