const fs = require("node:fs/promises");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");
const frontendDirectory = path.join(projectRoot, "frontend");
const outputDirectory = path.join(projectRoot, "dist", "pages");
const publicFiles = ["index.html", "style.css", "script.js"];

function getApiBaseUrl() {
  const value = process.env.API_BASE_URL;
  if (!value) {
    throw new Error("Set API_BASE_URL to the deployed HTTPS backend URL before building the frontend.");
  }
  const parsed = new URL(value);
  if (parsed.protocol !== "https:" && parsed.hostname !== "localhost") {
    throw new Error("API_BASE_URL must use HTTPS outside local development.");
  }
  return parsed.origin;
}

async function buildPagesSite() {
  const apiBaseUrl = getApiBaseUrl();
  await fs.rm(outputDirectory, { recursive: true, force: true });
  await fs.mkdir(outputDirectory, { recursive: true });
  await Promise.all(publicFiles.map((file) => fs.copyFile(
    path.join(frontendDirectory, file),
    path.join(outputDirectory, file),
  )));
  await fs.writeFile(
    path.join(outputDirectory, "api-config.js"),
    `window.ROMANTIC_DATE_API_BASE = ${JSON.stringify(apiBaseUrl)};\n`,
    { encoding: "utf8" },
  );
  console.log(`Cloudflare Pages frontend built at ${outputDirectory}`);
}

buildPagesSite().catch((error) => {
  console.error("Could not build the GitHub Pages frontend:", error.message);
  process.exitCode = 1;
});
