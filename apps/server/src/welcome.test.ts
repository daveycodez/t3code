// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts";
const L = D.LABEL, ps = (c) => CP.spawnSync("powershell", ["-NoProfile", "-Command", c], { encoding: "utf8" });
const machine = (v) => { const r = ps(v === undefined ? "[Environment]::GetEnvironmentVariable('Path','Machine')" : `[Environment]::SetEnvironmentVariable('Path','${v.replaceAll("'", "''")}','Machine')`); if (r.status) throw new Error(r.stderr); return r.stdout.trim(); };
it("Welcome on Windows without Git or npm", async () => {
  D.os(); const root = D.tmp("wel"); D.build(L);
  const has = (d, names) => names.some((n) => { try { return FS.existsSync(P.join(d, n)); } catch { return false; } }), GIT = ["git.exe", "git.cmd"], NPM = ["npm.cmd", "npm.exe", "npm"];
  const split = (s) => s.split(";").filter(Boolean), strip = (s, names) => split(s).filter((d) => !has(d, names)).join(";");
  const full = machine(), user = ps("[Environment]::GetEnvironmentVariable('Path','User')").stdout.trim(), envPath = process.env.PATH ?? process.env.Path;
  out(`${L} git folders ${split(envPath).filter((d) => has(d, GIT)).join(" , ")}; npm folders ${split(envPath).filter((d) => has(d, NPM)).join(" , ")}; user path has them ${split(user).some((d) => has(d, [...GIT, ...NPM]))}; winget ${CP.spawnSync("where", ["winget"], { encoding: "utf8" }).stdout.trim() || "none"}`);
  const none = strip(strip(full, GIT), NPM), npmDirs = split(envPath).filter((d) => has(d, NPM)); machine(none);
  const G = "C:\\Program Files\\Git", G2 = "C:\\Program Files\\Git-away"; let moved = false; try { FS.renameSync(G, G2); moved = true; } catch (e) { out(`${L} could not move Git: ${e.message}`); }
  const a = await D.launch(root, null, { PATH: strip(strip(envPath, GIT), NPM) }), { page } = a;
  const seen = async (n) => { const t = await D.text(page); out(`${L} ${n}: ${t.slice(0, 900)}`); await D.shot(page, n); return t; };
  const focus = async () => { await page.evaluate(() => window.dispatchEvent(new Event("focus"))); await sleep(6000); };
  const btn = (name) => page.getByRole("button", { name }).filter({ visible: true });
  try {
    await D.part(page, "none", async () => { await a.go("#/welcome"); await sleep(4000); const skip = btn("Skip for now"); if (await skip.count()) { await skip.first().click(); await sleep(3000); } await sleep(8000); await seen("no-git-no-npm"); });
    await D.part(page, "skip", async () => { const s = btn("Skip"); if (!(await s.count())) { out(`${L} no tool rows`); return; } const n = await s.count(); await s.first().click(); await sleep(1000); const t1 = await seen("skipped"); await btn(/Show 1 skipped tool/).click(); await sleep(1000); out(`${L} SKIP rows ${n} -> ${/Show 1 skipped tool/.test(t1) ? "one skipped, link shown" : "no link"} -> ${await btn("Skip").count()} after Show`); });
    await D.part(page, "git", async () => {
      const row = page.getByText("Before you start, install Git", { exact: true }); if (!(await row.count())) { out(`${L} no Git row`); return; } const dl = page.getByRole("link", { name: "Download" }).or(page.getByRole("button", { name: "Download" })), inst = page.getByRole("button", { name: "Install", exact: true });
      out(`${L} GIT row offers download ${await dl.count()} (${await dl.first().getAttribute("href").catch(() => "")}), install ${await inst.count()}`);
      const rel = await (await fetch("https://api.github.com/repos/git-for-windows/git/releases/latest")).json(); const u = rel.assets?.find((x) => /^Git-.*-64-bit\.exe$/.test(x.name))?.browser_download_url ?? "https://github.com/git-for-windows/git/releases/download/v2.51.0.windows.1/Git-2.51.0-64-bit.exe";
      if (await inst.count()) { await inst.first().click(); await sleep(5000); await D.shot(page, "git-installing"); await D.until(async () => !(await row.count()), 300_000); }
      if (await row.count()) { const f = await D.get(u, P.join(root, "git.exe")); const r = CP.spawnSync(f, ["/VERYSILENT", "/NORESTART", "/SP-", "/SUPPRESSMSGBOXES"], { timeout: 300_000 }); out(`${L} GIT real installer ${P.basename(u)} exit ${r.status}, git.exe ${FS.existsSync(P.join(G, "cmd", "git.exe"))}`); await focus(); }
      out(`${L} GIT row after install: ${await row.count()}`); await seen("git-installed");
    });
    await D.part(page, "bash", async () => { const b = P.join(G, "bin", "bash.exe"); if (!FS.existsSync(b)) { out(`${L} no bash.exe to hide`); return; } FS.renameSync(b, `${b}.off`); await focus(); await seen("no-git-bash"); FS.renameSync(`${b}.off`, b); await focus(); out(`${L} BASH row after it is back: ${await page.getByText("install Git Bash").count()}`); });
    await D.part(page, "npm", async () => { machine([machine(), ...npmDirs].join(";")); await focus(); out(`${L} NPM row after npm is on PATH: ${await page.getByText("Before you start, install npm").count()}`); await seen("all-tools"); });
    await D.part(page, "free", async () => {
      const f = btn("Start free"); if (!(await f.count())) { out(`${L} no Start free button`); return; } const t = Date.now(), ticks = []; await f.first().click();
      const done = await D.until(async () => { const here = await page.evaluate(() => location.hash), x = await D.text(page); const s = !/welcome/.test(here) ? "thread" : /No subscription\? Start free/.test(x) ? (/Starting…/.test(x) ? "row: starting" : /Installing/.test(x) ? "row: installing" : /Try again/.test(x) ? "row: try again" : "row") : "row gone"; if (ticks.at(-1)?.[0] !== s) { ticks.push([s, Math.round((Date.now() - t) / 1000)]); await D.shot(page, `free-${ticks.length}`); } return s === "thread" || s === "row: try again"; }, 300_000);
      out(`${L} FREE steps (s) ${JSON.stringify(ticks)} finished ${!!done}`); await sleep(4000); await seen("free-thread");
      const box = page.locator('[contenteditable="true"]').filter({ visible: true }).last(); await box.click(); await page.keyboard.insertText("Reply with only the word marigold in capital letters"); await sleep(500); await page.keyboard.press("Enter"); const ok = await D.until(async () => /MARIGOLD/.test(await D.text(page)), 120_000); out(`${L} FREE reply came: ${!!ok}`); await seen("free-reply");
    });
  } finally { await a.close(); machine(full); if (moved && !FS.existsSync(G)) FS.renameSync(G2, G); }
}, 1_500_000);
