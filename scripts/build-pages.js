const fs = require("node:fs/promises");
const crypto = require("node:crypto");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");
const frontendDirectory = path.join(projectRoot, "frontend");
const outputDirectory = path.join(projectRoot, "dist", "pages");
const publicFiles = ["index.html", "style.css", "script.js"];

function getApiBaseUrl() {
  const value = process.env.API_BASE_URL;
  if (!value) return "";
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
  const script = await fs.readFile(path.join(frontendDirectory, "script.js"));
  const scriptVersion = crypto.createHash("sha256").update(script).digest("hex").slice(0, 12);
  const indexPath = path.join(outputDirectory, "index.html");
  let indexHtml = await fs.readFile(indexPath, "utf8");
  const scriptReference = 'src="./script.js"';
  if (!indexHtml.includes(scriptReference)) {
    throw new Error("Could not find the frontend script reference in index.html.");
  }
  indexHtml = indexHtml.replace(scriptReference, `src="./script.js?v=${scriptVersion}"`);
  await fs.writeFile(indexPath, indexHtml, "utf8");
  await fs.writeFile(
    path.join(outputDirectory, "api-config.js"),
    `window.ROMANTIC_DATE_API_BASE = ${JSON.stringify(apiBaseUrl)};\n`,
    { encoding: "utf8" },
  );
  console.log(`GitHub Pages frontend built at ${outputDirectory}`);
}

buildPagesSite().catch((error) => {
  console.error("Could not build the GitHub Pages frontend:", error.message);
  process.exitCode = 1;
});
