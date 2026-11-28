require("dotenv").config({ path: require("node:path").join(__dirname, ".env") });

const crypto = require("node:crypto");
const path = require("node:path");
const express = require("express");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const { recoverInterruptedNotifications } = require("./database");
const { router: bookingRouter } = require("./routes/booking");

const frontendPath = path.join(__dirname, "..", "frontend");
const cookieName = "date_admin";
const adminCookieLifetime = 8 * 60 * 60 * 1000;
const processGeneration = crypto.randomBytes(16).toString("hex");
const revokedTokens = new Map();

function safeEqual(left, right) {
  const leftDigest = crypto.createHash("sha256").update(String(left)).digest();
  const rightDigest = crypto.createHash("sha256").update(String(right)).digest();
  return crypto.timingSafeEqual(leftDigest, rightDigest);
}

function signPayload(payload, secret) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}

function verifyToken(token, secret) {
  if (typeof token !== "string") return false;
  const fingerprint = crypto.createHash("sha256").update(token).digest("hex");
  const revokedUntil = revokedTokens.get(fingerprint);
  if (revokedUntil) {
    if (revokedUntil > Date.now()) return false;
    revokedTokens.delete(fingerprint);
  }
  const [encoded, signature, extra] = token.split(".");
  if (!encoded || !signature || extra) return false;
  const expected = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  if (!safeEqual(signature, expected)) return false;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    return payload.username === process.env.ADMIN_USERNAME
      && payload.generation === processGeneration
      && Number.isFinite(payload.exp)
      && payload.exp > Date.now();
  } catch {
    return false;
  }
}

function readCookie(header, name) {
  if (!header) return "";
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return "";
    }
  }
  return "";
}

function cookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/admin",
    maxAge: adminCookieLifetime,
  };
}

function allowApiOrigin(allowedOrigins) {
  return (req, res, next) => {
    const origin = req.get("origin");
    if (!origin) return next();

    const sameOrigin = origin === `${req.protocol}://${req.get("host")}`;
    if (!sameOrigin && !allowedOrigins.has(origin)) {
      return res.status(403).json({ error: "Request origin is not allowed." });
    }

    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Idempotency-Key");
    if (req.method === "OPTIONS") return res.status(204).end();
    next();
  };
}

function requireConfiguration() {
  const missing = ["ADMIN_USERNAME", "ADMIN_PASSWORD", "SESSION_SECRET"].filter((key) => !process.env[key]);
  if (missing.length) {
    throw new Error(`Missing required backend/.env values: ${missing.join(", ")}. See backend/.env.example.`);
  }
  if (process.env.NODE_ENV === "production" && process.env.SESSION_SECRET.length < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 characters in production.");
  }
}

function createApp() {
  requireConfiguration();
  const app = express();
  const allowedFrontendOrigins = new Set(
    (process.env.FRONTEND_ORIGINS || "").split(",").map((origin) => origin.trim()).filter(Boolean),
  );
  if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);

  app.disable("x-powered-by");
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "https://cdn.jsdelivr.net"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com", "https://cdn.jsdelivr.net", "data:"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        mediaSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: process.env.NODE_ENV === "production" ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  }));
  app.use(express.json({ limit: "16kb", strict: true }));

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 120,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many requests. Please try again in a little while." },
  });
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 8,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many sign-in attempts. Please wait 15 minutes and try again." },
  });
  const bookingLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 12,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many confirmation attempts. Please wait a little while and try again." },
  });
  app.use("/api", allowApiOrigin(allowedFrontendOrigins));
  app.use("/api", apiLimiter);
  app.use("/api/bookings", bookingLimiter);

  app.get("/api/health", (req, res) => res.json({ status: "ok" }));
  app.use("/api/admin", (req, res, next) => {
    req.isAdmin = () => verifyToken(readCookie(req.headers.cookie, cookieName), process.env.SESSION_SECRET);
    if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
      const origin = req.get("origin");
      if (origin && origin !== `${req.protocol}://${req.get("host")}`) {
        return res.status(403).json({ error: "Request origin is not allowed." });
      }
    }
    next();
  });

  app.post("/api/admin/login", loginLimiter, (req, res) => {
    const username = typeof req.body?.username === "string" ? req.body.username : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const valid = safeEqual(username, process.env.ADMIN_USERNAME) && safeEqual(password, process.env.ADMIN_PASSWORD);
    if (!valid) return res.status(401).json({ error: "The username or password is incorrect." });

    const token = signPayload({
      username: process.env.ADMIN_USERNAME,
      generation: processGeneration,
      exp: Date.now() + adminCookieLifetime,
    }, process.env.SESSION_SECRET);
    res.cookie(cookieName, token, cookieOptions());
    res.json({ authenticated: true });
  });

  app.get("/api/admin/session", (req, res) => res.json({ authenticated: req.isAdmin() }));
  app.post("/api/admin/logout", (req, res) => {
    const token = readCookie(req.headers.cookie, cookieName);
    if (verifyToken(token, process.env.SESSION_SECRET)) {
      for (const [fingerprint, expiry] of revokedTokens) {
        if (expiry <= Date.now()) revokedTokens.delete(fingerprint);
      }
      revokedTokens.set(crypto.createHash("sha256").update(token).digest("hex"), Date.now() + adminCookieLifetime);
    }
    res.clearCookie(cookieName, { ...cookieOptions(), maxAge: undefined });
    res.json({ authenticated: false });
  });
  app.use("/api", bookingRouter);
  app.get("/admin", (req, res) => res.sendFile(path.join(frontendPath, "admin.html")));
  app.use(express.static(frontendPath, {
    index: "index.html",
    maxAge: process.env.NODE_ENV === "production" ? "1h" : 0,
    setHeaders(res, filePath) {
      if (path.basename(filePath) === "admin.html") res.setHeader("Cache-Control", "no-store");
    },
  }));

  app.use((req, res) => {
    if (req.path.startsWith("/api/")) return res.status(404).json({ error: "API endpoint not found." });
    res.status(404).send("That page could not be found.");
  });
  app.use((error, req, res, next) => {
    console.error("Request failed:", error);
    if (res.headersSent) return next(error);
    const status = error.status === 413 ? 413 : 500;
    res.status(status).json({
      error: status === 413 ? "Request is too large." : "Something went wrong. Please try again.",
    });
  });
  return app;
}

async function start() {
  requireConfiguration();
  await recoverInterruptedNotifications();
  const app = createApp();
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => {
    console.log(`Romantic Date is ready at http://localhost:${port}`);
  });
}

if (require.main === module) {
  start().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { createApp };
