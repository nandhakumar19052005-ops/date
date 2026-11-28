const express = require("express");
const { claimNotification, createBooking, deleteBooking, listBookings, updateNotification } = require("../database");
const { sendNotification } = require("../notification");

const router = express.Router();
const foodOptions = new Set(["Pizza", "Sushi", "Burgers", "Pasta", "Tacos", "Starbucks"]);
const timeOptions = new Set(["Morning", "Afternoon", "Evening", "Night"]);
const customTimePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function isValidDate(value, timezoneOffset) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  const localToday = new Date(Date.now() - timezoneOffset * 60_000).toISOString().slice(0, 10);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    && value >= localToday;
}

function validateBooking(body, submissionId) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return "A booking is required.";
  if (typeof submissionId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(submissionId)) {
    return "A valid submission ID is required.";
  }
  const girlfriendName = typeof body.girlfriendName === "string" ? body.girlfriendName.trim() : "";
  if (!girlfriendName || girlfriendName.length > 60 || /[\r\n<>]/.test(girlfriendName)) {
    return "Enter a name between 1 and 60 characters.";
  }
  if (body.girlfriendEmail !== undefined && body.girlfriendEmail !== "") {
    if (typeof body.girlfriendEmail !== "string"
      || body.girlfriendEmail.length > 254
      || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(body.girlfriendEmail.trim())) {
      return "Enter a valid email address or leave it blank.";
    }
  }
  if (body.location !== undefined && body.location !== null
    && (typeof body.location !== "string" || body.location.length > 100 || /[\r\n<>]/.test(body.location))) {
    return "Enter a meet-up place up to 100 characters long.";
  }
  if (!Number.isInteger(body.timezoneOffset) || body.timezoneOffset < -840 || body.timezoneOffset > 840) {
    return "A valid local time zone is required.";
  }
  if (!isValidDate(body.date, body.timezoneOffset)) return "Choose a valid date that is not in the past.";
  if (!foodOptions.has(body.food)) return "Choose one of the available food options.";

  if (body.timeOption === "Custom") {
    if (typeof body.customTime !== "string" || !customTimePattern.test(body.customTime)) {
      return "Choose a valid custom time.";
    }
    return null;
  }
  if (!timeOptions.has(body.timeOption) || body.customTime !== undefined) {
    return "Choose one of the available time options.";
  }
  return null;
}

function timeLabelFor(body) {
  if (body.timeOption === "Custom") {
    const [hour, minute] = body.customTime.split(":").map(Number);
    const suffix = hour >= 12 ? "PM" : "AM";
    return `${String(hour % 12 || 12).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${suffix}`;
  }
  return body.timeOption;
}

async function deliverNotification(bookingId) {
  const booking = await claimNotification(bookingId);
  if (!booking) return null;
  try {
    const delivery = await sendNotification(booking);
    return await updateNotification(bookingId, delivery);
  } catch (error) {
    console.error(`Notification delivery failed for booking ${bookingId}:`, error.message);
    return await updateNotification(bookingId, {
      ...booking.notification,
      status: "failed",
      lastError: error.message,
    });
  }
}

router.post("/bookings", async (req, res, next) => {
  try {
    const submissionId = req.get("Idempotency-Key");
    const validationError = validateBooking(req.body, submissionId);
    if (validationError) return res.status(400).json({ error: validationError });

    const result = await createBooking({
      submissionId,
      girlfriendName: req.body.girlfriendName.trim(),
      girlfriendEmail: typeof req.body.girlfriendEmail === "string" ? req.body.girlfriendEmail.trim() || null : null,
      location: typeof req.body.location === "string" ? req.body.location.trim() || null : null,
      date: req.body.date,
      timeOption: req.body.timeOption,
      timeLabel: timeLabelFor(req.body),
      food: req.body.food,
    });

    const booking = result.created ? await deliverNotification(result.booking.id) : result.booking;
    const latest = booking || await result.booking;
    return res.status(result.created ? 201 : 200).json({
      booking: {
        id: latest.id,
        status: latest.status,
        notification: latest.notification.status,
        notificationError: latest.notification.lastError,
        notificationChannels: {
          telegram: latest.notification.telegram.status,
          email: latest.notification.email.status,
        },
      },
    });
  } catch (error) {
    next(error);
  }
});

function requireAdmin(req, res, next) {
  if (typeof req.isAdmin !== "function" || !req.isAdmin()) {
    return res.status(401).json({ error: "Please sign in to the admin dashboard." });
  }
  next();
}

router.get("/admin/bookings", requireAdmin, async (req, res, next) => {
  try {
    const bookings = await listBookings();
    res.json({ bookings });
  } catch (error) {
    next(error);
  }
});

router.post("/admin/bookings/:id/retry", requireAdmin, async (req, res, next) => {
  try {
    const booking = await deliverNotification(req.params.id);
    if (!booking) {
      return res.status(409).json({ error: "This notification is already sent, currently being delivered, or the booking does not exist." });
    }
    res.json({
      booking: {
        id: booking.id,
        notification: booking.notification.status,
        notificationError: booking.notification.lastError,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.delete("/admin/bookings/:id", requireAdmin, async (req, res, next) => {
  try {
    const deleted = await deleteBooking(req.params.id);
    if (!deleted) return res.status(404).json({ error: "Booking not found." });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

module.exports = { router, validateBooking };
