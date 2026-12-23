// @ts-nocheck -- throwaway e2e proof
import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts";
const L = D.LABEL, doc = (css, body, js = "") => `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:8px;font:14px sans-serif;background:#e8f0ff;color:#123}${css}</style></head><body>${body}${js ? `<script>${js}</script>` : ""}</body></html>`;
const fit = (ms) => `const f=()=>{document.getElementById('b').style.height=innerHeight+'px'};addEventListener('resize',()=>${ms ? `setTimeout(f,${ms})` : "f()"});f()`;
const PAGES = {
  follows: [doc("#b{background:#9dc1ff;border-bottom:4px solid #234}", "<div id=b>Follows the frame</div>", fit(0)), 300],
  slow: [doc("#b{background:#ffd59d;border-bottom:4px solid #234}", "<div id=b>Follows the frame, 180 ms late</div>", fit(180)), 600],
  laterow: [doc("body{margin:0}h3{height:100px;margin:0}.r{height:100px;box-sizing:border-box;border-top:1px solid #89a}", "<h3>Rows</h3>", "let n=0;const add=(last)=>{const d=document.createElement('div');d.className='r';d.textContent='Row '+(++n);if(last)d.style.borderBottom='8px solid red';document.body.append(d)};const t=setInterval(()=>{add(false);if(n===8){clearInterval(t);setTimeout(()=>add(true),400)}},100)"), 100],
  details: [doc("p{height:300px;margin:0;background:#cfe}", "<details open><summary>More</summary><p>Inside</p></details>", "setTimeout(()=>document.querySelector('details').open=false,4000);setTimeout(()=>document.querySelector('details').open=true,6000)"), 80],
};
it("html_render frames on macOS", async () => {
  D.os(); const exe = await K.claudeExe(); D.build(L);
  // the real claude.exe calls html_render; the stand-in model only picks the call
  const api = await K.api({ plan: (said, results) => { const n = Object.keys(PAGES).find((x) => said.includes(`PUBLISH ${x}.`)); if (results.length) { out(`${L} tool answer ${JSON.stringify(results.at(-1)).slice(0, 240)}`); return null; } return n ? ["mcp__t3-code__html_render", { html: PAGES[n][0], title: n, height: PAGES[n][1] }] : null; } });
  const root = D.tmp("html"), home = P.join(root, "home"), proj = D.gitRepo(P.join(root, "acme"));
  const a = await D.launch(root, { providerInstances: K.claudeSettings(exe) }, { ...api.env(root), ENABLE_TOOL_SEARCH: "false" }), { page } = a; await a.onboarded(); D.addProject(home, proj); await K.size(a, 1440, 900); const ids = {};
  const h = (t, dlg = false) => page.evaluate(([t, dlg]) => { const f = [...document.querySelectorAll("iframe")].filter((x) => x.title === t && !!x.closest('[role="dialog"]') === dlg)[0]; return f ? Math.round(f.getBoundingClientRect().height) : null; }, [t, dlg]);
  const over = async (t, ms, step = 250, dlg = false) => { const s = []; const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await h(t, dlg); if (v !== null && s.at(-1) !== v) s.push(v); await sleep(step); } return s; };
  const saved = () => page.evaluate(() => localStorage.getItem("t3code:html-render-heights:v1")); const forget = () => page.evaluate(() => localStorage.removeItem("t3code:html-render-heights:v1"));
  const open = (id) => page.evaluate((x) => { location.hash = x; }, `#/${a.environmentId}/${id}`); const away = () => page.evaluate(() => { location.hash = "#/settings/general"; });
  try {
    for (const name of Object.keys(PAGES)) await D.part(page, `publish-${name}`, async () => { const n = api.reqs.length; ids[name] = await K.start(home, proj, `PUBLISH ${name}.`, "claudeAgent", "claude-haiku-5-5", "--title", `Page ${name}`); await D.until(() => api.reqs.slice(n).some((r) => r.n > 0), 60_000, "tool result"); await sleep(3000); });
    await a.go("#/settings/general");
    for (const name of ["follows", "slow", "laterow", "details"]) await D.part(page, name, async () => {
      await open(ids[name]); const s = await over(name, 9000, 100); out(`${L} ${name} heights over 9 s ${JSON.stringify(s.length > 40 ? [...s.slice(0, 20), "...", ...s.slice(-10)] : s)} last ${await h(name)}`); await D.shot(page, `${name}`);
    });
    await D.part(page, "last row", async () => { await open(ids.laterow); await sleep(4000); const f = page.frames().find((x) => x.parentFrame() && /attachment|asset/.test(x.url())); for (const x of page.frames()) { try { const q = await x.evaluate(() => { const r = [...document.querySelectorAll(".r")]; return r.length ? { rows: r.length, bottom: Math.round(r.at(-1).getBoundingClientRect().bottom), inner: innerHeight } : null; }); if (q) out(`${L} laterow in page ${JSON.stringify(q)}`); } catch {} } });
    await D.part(page, "reopen", async () => { for (const n of ["follows", "slow"]) { const got = []; for (let i = 0; i < 3; i++) { await away(); await sleep(1500); await open(ids[n]); await sleep(5000); got.push(await h(n)); } out(`${L} REOPEN ${n} after 5 s each time ${JSON.stringify(got)}`); await D.shot(page, `reopen-${n}`); } });
    await D.part(page, "leave in the pause", async () => { const got = []; for (const ms of [1500, 1700, 1900, 2100, 2300, 2500]) { await away(); await sleep(1200); await forget(); await page.reload(); await sleep(2500); await open(ids.slow); await D.until(() => h("slow"), 10_000, "slow frame"); await sleep(ms); const at = await h("slow"); await away(); await sleep(1500); const mem = await saved(); await open(ids.slow); await sleep(6000); got.push({ leftAfter: ms, at, saved: mem?.match(/,(\d+)\]/g) ?? null, reopened: await h("slow") }); } out(`${L} PAUSE ${JSON.stringify(got)}`); await D.shot(page, "pause-reopened"); });
    await D.part(page, "full screen", async () => { await open(ids.follows); await sleep(4000); await page.evaluate(() => document.querySelector('[aria-label="Open full screen"]').click()); await D.until(() => h("follows", true), 10_000, "dialog frame"); const s = await over("follows", 5000, 200, true); out(`${L} FULL SCREEN heights ${JSON.stringify(s)}`); await D.shot(page, "fullscreen"); await page.keyboard.press("Escape"); await sleep(800); if (await h("follows", true) !== null) { await page.locator('[role="dialog"] button').first().click({ timeout: 5000 }).catch(() => {}); await sleep(800); } out(`${L} full screen closed ${await h("follows", true) === null}`); });
    await D.part(page, "narrow", async () => { await a.go("#/settings/general"); await a.go(`#/${a.environmentId}/${ids.follows}`); await sleep(4000); const b = await h("follows"); await K.size(a, 800, 900); const s = await over("follows", 5000); out(`${L} NARROW before ${b}, then ${JSON.stringify(s)}`); await D.shot(page, "narrow"); });
  } finally { await a.close(); api.close(); }
}, 1_500_000);
