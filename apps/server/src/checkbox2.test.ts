// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process";
import * as FS from "node:fs";
import * as OS from "node:os";
import * as P from "node:path";
import { BUILT_IN_THEMES } from "@t3tools/shared/themePalettes";
import { expect, it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts";
import * as D from "./e2eDesk.ts";
const measure = (page) => page.evaluate(() => {
  const c = document.createElement("canvas"); c.width = c.height = 1; const g = c.getContext("2d", { willReadFrequently: true });
  const paint = (cols) => { g.clearRect(0, 0, 1, 1); for (const x of cols) { g.fillStyle = x; g.fillRect(0, 0, 1, 1); } return [...g.getImageData(0, 0, 1, 1).data]; };
  const lum = (p) => { const [r, gr, b] = p.slice(0, 3).map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * gr + 0.0722 * b; };
  return [...document.querySelectorAll('[data-slot="checkbox"]')].filter((e) => e.getBoundingClientRect().width > 0).map((e) => { const s = getComputedStyle(e); const under = []; for (let p = e.parentElement; p; p = p.parentElement) under.unshift(getComputedStyle(p).backgroundColor); const bg = paint(under), edge = paint([...under, s.backgroundColor, s.borderTopColor]); const a = lum(bg), b = lum(edge); return { state: e.hasAttribute("data-checked") ? "checked" : e.hasAttribute("data-indeterminate") ? "mixed" : "unchecked", disabled: e.hasAttribute("data-disabled"), border: s.borderTopColor, opacity: s.opacity, ratio: +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2) }; });
});
const custom = { ...BUILT_IN_THEMES[0], id: "e2e-custom", label: "E2E custom", colors: { ...BUILT_IN_THEMES[0].colors, canvas: "#fdf6e3", surface: "#fdf6e3", text: "#586e75", input: "#eee8d5" }, variants: { dark: { ...BUILT_IN_THEMES[0].variants.dark, canvas: "#002b36", surface: "#002b36", text: "#93a1a1", input: "#073642" } } };
/** The packaged app, driven over its debugging port. */
async function packed(root, settings, extra, exe) {
  const home = P.join(root, "home"), ud = P.join(home, "userdata"); FS.mkdirSync(ud, { recursive: true }); FS.writeFileSync(P.join(ud, "settings.json"), JSON.stringify(settings));
  let log = ""; const c = CP.spawn(exe, ["--use-mock-keychain", "--remote-debugging-port=0"], { cwd: P.dirname(exe), detached: true, env: D.cleanEnv({ T3CODE_HOME: home, T3CODE_DESKTOP_USER_DATA_DIR: P.join(root, "ud"), T3CODE_DISABLE_AUTO_UPDATE: "true", ...extra }) }); c.stdout.on("data", (d) => (log += d)); c.stderr.on("data", (d) => (log += d));
  const ws = await D.until(() => /DevTools listening on (ws:\S+)/.exec(log)?.[1], 90_000); if (!ws) throw new Error(`no debugging port: ${log.slice(-1500)}`);
  const browser = await D.pw().chromium.connectOverCDP(ws), page = await D.until(() => browser.contexts()[0]?.pages().find((p) => !p.url().startsWith("devtools:")), 90_000, "window"); await page.waitForFunction(() => !!window.desktopBridge, undefined, { timeout: 90_000 });
  const rt = P.join(ud, "server-runtime.json"); await D.until(() => FS.existsSync(rt), 90_000, "server"); await sleep(1500); const { origin } = JSON.parse(FS.readFileSync(rt, "utf8")); const { environmentId } = await (await fetch(`${origin}/.well-known/t3/environment`)).json(); out(`packaged app ${await page.evaluate(() => navigator.userAgent)}`);
  return { page, home, environmentId, go: async (h) => { await page.evaluate((h) => { location.hash = h; }, h); await sleep(1500); }, close: async () => { await browser.close().catch(() => {}); try { process.kill(-c.pid, "SIGTERM"); } catch {} await sleep(2500); try { process.kill(-c.pid, "SIGKILL"); } catch {} } };
}
async function walk(label, exe) {
  const root = FS.mkdtempSync(P.join(OS.tmpdir(), `e2e-cb-${label}-`)), cc = P.join(root, "claude"); const res = { themes: {} };
  for (const n of ["acme-web", "local-drafts", "scratch-pad", "quick-scripts"]) { const dir = P.join(root, "work", n); FS.mkdirSync(dir, { recursive: true }); if (n === "acme-web") { CP.spawnSync("git", ["init", "-q"], { cwd: dir }); CP.spawnSync("git", ["remote", "add", "origin", "https://github.com/acme/acme-web.git"], { cwd: dir }); } const id = crypto.randomUUID(), pd = P.join(cc, "projects", dir.replace(/[^a-zA-Z0-9]/g, "-")); FS.mkdirSync(pd, { recursive: true }); const ts = new Date(Date.now() - 3600_000).toISOString(); FS.writeFileSync(P.join(pd, `${id}.jsonl`), [{ type: "user", uuid: crypto.randomUUID(), parentUuid: null, sessionId: id, cwd: dir, timestamp: ts, version: "2.1.219", message: { role: "user", content: `Work on ${n}` } }, { type: "assistant", uuid: crypto.randomUUID(), sessionId: id, cwd: dir, timestamp: ts, version: "2.1.219", message: { role: "assistant", model: "claude-opus-5-6", content: [{ type: "text", text: "Done." }] } }].map((x) => JSON.stringify(x)).join("\n") + "\n"); }
  const a = exe ? await packed(root, { providerInstances: D.acp() }, { CLAUDE_CONFIG_DIR: cc }, exe) : await D.launch(root, { providerInstances: D.acp() }, { CLAUDE_CONFIG_DIR: cc }); const { page } = a;
  try {
    const welcome = async () => { await a.go("#/settings/about"); await a.go(`#/welcome#projects:${a.environmentId}`); for (let i = 0; i < 40; i++) { if ((await measure(page)).length > 1) break; if (i === 12) { const f = page.getByRole("button", { name: /find my projects/i }); if (await f.count()) await f.first().click().catch(() => {}); } await sleep(500); } const o = page.getByRole("button", { name: /Other folders/ }); if ((await o.count()) && (await o.first().getAttribute("aria-expanded")) !== "true") await o.first().click().catch(() => {}); await sleep(600); };
    const themes = [["default", null], ["t3-chat", "t3-chat"], ["custom", "e2e-custom"]];
    for (const [name, id] of themes) for (const mode of ["dark", "light"]) {
      await page.evaluate(([id, mode, c]) => { localStorage.setItem("t3code:themes:v1", JSON.stringify([c])); if (id) localStorage.setItem("t3code:theme", id); else localStorage.setItem("t3code:theme", mode); localStorage.setItem("t3code:theme-follow-system", "false"); localStorage.setItem("t3code:theme-appearance-mode", mode); }, [id, mode, custom]);
      await page.reload(); await sleep(1500); await welcome();
      let m = await measure(page); if (!m.some((x) => x.state === "unchecked")) { const c = page.locator('[data-slot="checkbox"][data-checked]').last(); if (await c.count()) await c.click().catch(() => {}); await sleep(400); m = await measure(page); }
      const un = m.filter((x) => x.state !== "checked"); res.themes[`${name}-${mode}`] = Math.min(...un.map((x) => x.ratio));
      out(`${label} ${name} ${mode} id=${await page.evaluate(() => document.documentElement.dataset.themeId ?? "none")}: ${m.length} boxes, unchecked/mixed ${un.length}, lowest contrast ${res.themes[`${name}-${mode}`]}, border ${un[0]?.border}`);
      { const b = await page.locator('[data-slot="checkbox"]').last().boundingBox(); await page.mouse.move(5, 5); await sleep(300); await D.png(`px-${label}-${name}-${mode}`, await page.screenshot({ clip: { x: b.x - 6, y: b.y - 6, width: b.width + 12, height: b.height + 12 } })); if (name === "t3-chat") await D.png(`cb-${label}-${name}-${mode}`, await page.screenshot());
        out(`${label} ${name} ${mode} layers ${await page.evaluate(() => { const r = []; for (let p = [...document.querySelectorAll('[data-slot="checkbox"]')].at(-1).parentElement; p; p = p.parentElement) { const c = getComputedStyle(p); if (c.backgroundColor !== "rgba(0, 0, 0, 0)" || c.backgroundImage !== "none") r.push(`${p.tagName} ${c.backgroundColor} ${c.backgroundImage.slice(0, 40)}`); } return JSON.stringify(r); })}`); }
    }
    // toggling still works
    const last = page.locator('[data-slot="checkbox"]').last(); const st = []; for (let i = 0; i < 3; i++) { st.push(await last.getAttribute("aria-checked")); await last.click(); await sleep(250); } out(`${label} toggle ${st.join(" > ")}`); res.toggle = st;
    // invalid look on a real, unchecked box
    await page.evaluate(() => { const e = [...document.querySelectorAll('[data-slot="checkbox"]')].findLast((x) => x.hasAttribute("data-unchecked")); e?.setAttribute("aria-invalid", "true"); }); await sleep(300);
    res.invalid = (await page.evaluate(() => { const e = document.querySelector('[data-slot="checkbox"][aria-invalid="true"]'); return e && getComputedStyle(e).borderTopColor; })); out(`${label} invalid border ${res.invalid}`);
    // another place: the commit dialog's file list
    if (!exe) try {
      const proj = D.gitRepo(P.join(root, "shop"), { "a.txt": "1\n", "b.txt": "1\n" }); D.addProject(a.home, proj); await D.client(page, { threadDetailsItems: { gitActions: true } }); await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900)); await page.evaluate(() => { localStorage.setItem("t3code:theme", "dark"); localStorage.setItem("t3code:theme-appearance-mode", "dark"); }); await page.reload(); await sleep(3000); FS.writeFileSync(P.join(proj, "a.txt"), "2\n"); FS.writeFileSync(P.join(proj, "b.txt"), "2\n");
      const id = await D.thread(a.home, proj, "Hello", "Commit files"); await page.keyboard.press("Escape"); await a.go(`#/${a.environmentId}/${id}`); await sleep(5000);
      const opt = page.getByRole("button", { name: /git action options/i }).first(); if (await opt.count()) { await opt.click(); await sleep(600); await page.getByRole("menuitem", { name: /^Commit/ }).first().click({ timeout: 5000 }); } else await page.getByRole("button", { name: /^Commit/ }).first().click({ timeout: 5000 });
      const dlg = page.getByRole("dialog"); await dlg.getByRole("button", { name: "Edit", exact: true }).click({ timeout: 8000 }); await sleep(400); await dlg.getByRole("checkbox", { name: /Include b\.txt/ }).click(); await sleep(400);
      out(`${label} commit dialog ${JSON.stringify(await measure(page))}`); await D.png(`cb-${label}-commit`, await page.screenshot());
    } catch (e) { out(`${label} commit walk stopped: ${String(e.message).slice(0, 400)}`); await D.png(`cb-${label}-commit-error`, await page.screenshot()); }
  } finally { await a.close(); }
  return res;
}
it("checkbox borders in the macOS desktop app", async () => {
  D.os(); const L = D.LABEL; D.build(L); const r = await walk(L); out(`${L} ALL ${JSON.stringify(r)}`); return;
  const t = Date.now(), o = D.tmp("pack"); const b = CP.spawnSync(process.execPath, ["scripts/build-desktop-artifact.ts", "--platform", "mac", "--target", "dir", "--arch", "arm64", "--skip-build", "--keep-stage", "--output-dir", o], { cwd: D.repo, env: D.cleanEnv({ T3CODE_DESKTOP_UPDATE_REPOSITORY: "pingdotgg/t3code" }), encoding: "utf8", maxBuffer: 1 << 28, timeout: 900_000 });
  const app = CP.spawnSync("bash", ["-c", `find '${o}' "$TMPDIR" /tmp -maxdepth 8 -name 'T3 Code*.app' -type d -not -path '*/Frameworks/*' 2>/dev/null | head -1`], { encoding: "utf8" }).stdout.trim(); out(`pack exit ${b.status} ${Math.round((Date.now() - t) / 1000)} s ${P.basename(app)}`); if (!app) throw new Error(`${b.stdout.slice(-2000)} ${b.stderr.slice(-2000)}`);
  const own = P.join(D.tmp("app"), P.basename(app)); D.sh("ditto", [app, own]); const bin = P.join(own, "Contents/MacOS"), p = await walk("packaged", P.join(bin, FS.readdirSync(bin).find((x) => x.startsWith("T3 Code")))); out(`packaged ALL ${JSON.stringify(p)}`); expect(p.themes["default-dark"]).toBeGreaterThan(3); expect(p.themes["default-light"]).toBeGreaterThan(3);
}, 2_400_000);
