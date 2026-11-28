const nodemailer = require("nodemailer");

function formatTelegramMessage(booking) {
  return [
    "❤️ NEW DATE CONFIRMATION!",
    "",
    "Hey! Someone accepted your date invitation! 🥹",
    "",
    "💕 Date Invitation Details:",
    "",
    `👩 Name: ${booking.girlfriendName}`,
    "",
    `📅 Date: ${booking.date}`,
    "",
    ...(booking.location ? [`📍 Meet-up place: ${booking.location}`, ""] : []),
    `⏰ Time: ${booking.timeLabel}`,
    "",
    `🍕 Food Choice: ${booking.food}`,
    "",
    "❤️ Status: CONFIRMED",
    "",
    "🎉 She accepted your invitation!",
  ].join("\n");
}

async function sendTelegramNotification(booking) {
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chatId } = process.env;
  if (!token || !chatId) {
    throw new Error("Telegram is not configured. Add TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID to backend/.env.");
  }

  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: formatTelegramMessage(booking) }),
    signal: AbortSignal.timeout(10_000),
  });

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`Telegram returned an unreadable response (HTTP ${response.status}).`);
  }
  if (!response.ok || result.ok !== true) {
    const description = typeof result.description === "string" ? result.description : `HTTP ${response.status}`;
    throw new Error(`Telegram could not deliver the notification: ${description}`);
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

async function sendEmailNotification(booking) {
  const { EMAIL_HOST: host, EMAIL_USER: user, EMAIL_PASSWORD: password, EMAIL_FROM: from } = process.env;
  const port = Number(process.env.EMAIL_PORT) || 587;
  if (!host || !user || !password || !from) {
    throw new Error("Email is not configured. Add the SMTP sender settings to backend/.env.");
  }

  const secure = process.env.EMAIL_SECURE === "true" || port === 465;
  const transport = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass: password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  const name = escapeHtml(booking.girlfriendName);
  const date = escapeHtml(booking.date);
  const time = escapeHtml(booking.timeLabel);
  const food = escapeHtml(booking.food);

  await transport.sendMail({
    from,
    to: booking.girlfriendEmail,
    subject: "It's a date! ❤️",
    text: [
      `Hi ${booking.girlfriendName}!`,
      "",
      "Your date is confirmed! Here are the details:",
      `Date: ${booking.date}`,
      `Time: ${booking.timeLabel}`,
      `Food: ${booking.food}`,
      "",
      "Looking forward to our little adventure. ❤️",
    ].join("\n"),
    html: [
      `<p>Hi ${name}! 💕</p>`,
      "<p>Your date is confirmed! Here are the details:</p>",
      `<p><strong>Date:</strong> ${date}<br>`,
      `<strong>Time:</strong> ${time}<br>`,
      `<strong>Food:</strong> ${food}</p>`,
      "<p>Looking forward to our little adventure. ❤️</p>",
    ].join(""),
  });
}

async function attemptChannel(channel, send, bookingId, channelName) {
  if (["sent", "not_requested"].includes(channel.status)) return channel;
  try {
    await send();
    return { ...channel, status: "sent", sentAt: new Date().toISOString(), lastError: null };
  } catch (error) {
    console.error(`${channelName} notification failed for booking ${bookingId}:`, error.message);
    return {
      ...channel,
      status: "failed",
      lastError: channelName === "email"
        ? "Email delivery failed. Check the recipient address and SMTP settings, then retry."
        : error.message,
    };
  }
}

async function sendNotification(booking) {
  const current = booking.notification;
  const telegram = await attemptChannel(
    current.telegram,
    () => sendTelegramNotification(booking),
    booking.id,
    "telegram",
  );
  const email = await attemptChannel(
    current.email,
    () => sendEmailNotification(booking),
    booking.id,
    "email",
  );
  const failures = [telegram, email]
    .filter((channel) => channel.status === "failed")
    .map((channel) => channel.lastError);
  return {
    status: failures.length ? "failed" : "sent",
    sentAt: failures.length ? current.sentAt : new Date().toISOString(),
    lastError: failures.join(" "),
    telegram,
    email,
  };
}

module.exports = { sendNotification };
