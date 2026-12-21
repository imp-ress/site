// Copies PDF des articles de presse liés sur le site (archive privée, jamais publiée).
// Lancé uniquement à la demande par .github/workflows/archive-press.yml
import fs from "node:fs";
import { chromium } from "playwright";

const press = JSON.parse(fs.readFileSync("content/press.json", "utf-8"));
const items = [];
const walk = (o) => {
  if (Array.isArray(o)) return o.forEach(walk);
  if (o && typeof o === "object") {
    if (typeof o.url === "string" && /^https?:\/\//.test(o.url)) items.push(o);
    Object.values(o).forEach(walk);
  }
};
walk(press);

const slug = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const OUT = "press-archive";
fs.mkdirSync(OUT, { recursive: true });

const CONSENT = [/^alle akzeptieren$/i, /^alles akzeptieren$/i, /^akzeptieren$/i, /^zustimmen$/i,
  /^alle zulassen$/i, /^einverstanden$/i, /^accept all$/i, /^accept$/i, /^i agree$/i, /^agree$/i, /^ok$/i,
  /akzeptieren und weiter/i, /zustimmen und weiter/i];

const browser = await chromium.launch();
const ctx = await browser.newContext({
  locale: "de-AT", viewport: { width: 1280, height: 1800 },
  userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
});
const report = [];
const seen = new Set();
for (const it of items) {
  if (seen.has(it.url)) continue;
  seen.add(it.url);
  const outlet = it.outlet || it.media || it.source || new URL(it.url).hostname;
  const name = `${it.date || "sans-date"}_${slug(outlet)}_${slug(it.title || new URL(it.url).pathname)}.pdf`;
  const page = await ctx.newPage();
  try {
    await page.goto(it.url, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(4000);
    for (const fr of page.frames()) {
      for (const re of CONSENT) {
        const b = fr.getByRole("button", { name: re }).first();
        if (await b.isVisible().catch(() => false)) { await b.click({ timeout: 3000 }).catch(() => {}); break; }
      }
    }
    await page.waitForTimeout(1500);
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 800) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 150)); }
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(1500);
    await page.emulateMedia({ media: "screen" });
    await page.pdf({
      path: `${OUT}/${name}`, format: "A4", printBackground: true,
      margin: { top: "12mm", bottom: "12mm", left: "10mm", right: "10mm" },
      displayHeaderFooter: true, headerTemplate: "<span></span>",
      footerTemplate: `<div style="font-size:7px;width:100%;padding:0 10mm;color:#666">${it.url.replace(/&/g, "&amp;").replace(/</g, "&lt;")} — copie du ${new Date().toISOString().slice(0, 10)}</div>`,
    });
    report.push(`OK\t${name}\t${it.url}`);
  } catch (e) {
    report.push(`ÉCHEC\t${name}\t${it.url}\t${String(e.message).split("\n")[0]}`);
  }
  await page.close();
}
await browser.close();
fs.writeFileSync(`${OUT}/_rapport.tsv`, report.join("\n") + "\n");
console.log(report.join("\n"));
