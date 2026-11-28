const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const databasePath = process.env.BOOKINGS_FILE || path.join(__dirname, "data", "bookings.json");
let writeQueue = Promise.resolve();

async function readBookings() {
  try {
    const contents = await fs.readFile(databasePath, "utf8");
    const data = JSON.parse(contents);
    if (!Array.isArray(data)) {
      throw new Error("The bookings database must contain a JSON array.");
    }
    return data;
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

function serialize(operation) {
  const result = writeQueue.then(operation);
  writeQueue = result.catch(() => {});
  return result;
}

async function writeBookings(bookings) {
  await fs.mkdir(path.dirname(databasePath), { recursive: true });
  const temporaryPath = `${databasePath}.${randomUUID()}.tmp`;
  await fs.writeFile(temporaryPath, `${JSON.stringify(bookings, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  await fs.rename(temporaryPath, databasePath);
}

function listBookings() {
  return serialize(async () => (await readBookings()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
}

function findBooking(id) {
  return serialize(async () => (await readBookings()).find((booking) => booking.id === id) || null);
}

function createBooking(details) {
  return serialize(async () => {
    const bookings = await readBookings();
    const existing = bookings.find((booking) => booking.submissionId === details.submissionId);
    if (existing) return { booking: existing, created: false };

    const booking = {
      id: randomUUID(),
      ...details,
      status: "CONFIRMED",
      createdAt: new Date().toISOString(),
      notification: {
        status: "pending",
        attempts: 0,
        lastAttemptAt: null,
        sentAt: null,
        lastError: null,
        telegram: { status: "pending", sentAt: null, lastError: null },
        email: details.girlfriendEmail
          ? { status: "pending", recipient: details.girlfriendEmail, sentAt: null, lastError: null }
          : { status: "not_requested", recipient: null, sentAt: null, lastError: null },
      },
    };
    bookings.push(booking);
    await writeBookings(bookings);
    return { booking, created: true };
  });
}

function updateNotification(id, update) {
  return serialize(async () => {
    const bookings = await readBookings();
    const booking = bookings.find((entry) => entry.id === id);
    if (!booking) return null;
    booking.notification = { ...booking.notification, ...update };
    await writeBookings(bookings);
    return booking;
  });
}

function claimNotification(id) {
  return serialize(async () => {
    const bookings = await readBookings();
    const booking = bookings.find((entry) => entry.id === id);
    if (!booking || !["pending", "failed"].includes(booking.notification.status)) return null;
    const previous = booking.notification;
    const telegram = previous.telegram || {
      status: previous.status === "sent" ? "sent" : "pending",
      sentAt: previous.sentAt || null,
      lastError: previous.lastError || null,
    };
    const email = previous.email || (booking.girlfriendEmail
      ? { status: "pending", recipient: booking.girlfriendEmail, sentAt: null, lastError: null }
      : { status: "not_requested", recipient: null, sentAt: null, lastError: null });
    if (telegram.status === "sent" && ["sent", "not_requested"].includes(email.status)) return null;
    booking.notification = {
      ...previous,
      status: "sending",
      attempts: (previous.attempts || 0) + 1,
      lastAttemptAt: new Date().toISOString(),
      lastError: null,
      telegram: telegram.status === "sending" ? { ...telegram, status: "failed" } : telegram,
      email: email.status === "sending" ? { ...email, status: "failed" } : email,
    };
    await writeBookings(bookings);
    return booking;
  });
}

function deleteBooking(id) {
  return serialize(async () => {
    const bookings = await readBookings();
    const remaining = bookings.filter((booking) => booking.id !== id);
    if (remaining.length === bookings.length) return false;
    await writeBookings(remaining);
    return true;
  });
}

function recoverInterruptedNotifications() {
  return serialize(async () => {
    const bookings = await readBookings();
    let changed = false;
    for (const booking of bookings) {
      if (booking.notification.status === "sending") {
        booking.notification.status = "failed";
        booking.notification.lastError = "The server restarted before delivery could be verified. Retry from the admin dashboard.";
        for (const channel of ["telegram", "email"]) {
          if (booking.notification[channel]?.status === "sending") {
            booking.notification[channel].status = "failed";
            booking.notification[channel].lastError = booking.notification.lastError;
          }
        }
        changed = true;
      }
    }
    if (changed) await writeBookings(bookings);
  });
}

module.exports = {
  claimNotification,
  createBooking,
  deleteBooking,
  findBooking,
  listBookings,
  recoverInterruptedNotifications,
  updateNotification,
};
