// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts";
const L = D.LABEL, MODEL = "local/deepseek/deepseek-v4.1-flash";
it("Command Code prompt held after a restart on Windows", async () => {
  D.os(); const root = D.tmp("cc"), cc = P.join(root, "cc"), prof = P.join(root, "profile"), port = P.join(root, "port"), log = P.join(root, "model.log"), hold = P.join(root, "hold"); FS.mkdirSync(cc); FS.mkdirSync(P.join(prof, ".commandcode"), { recursive: true }); FS.writeFileSync(log, "");
  D.sh("npm", ["install", "--no-audit", "--no-fund", "--prefix", `"${cc}"`, "command-code@1.100.1"], { shell: true, env: D.cleanEnv() }); const entry = P.join(cc, "node_modules", "command-code", "dist", "index.mjs");
  const stand = CP.spawn(process.execPath, [P.join(import.meta.dirname, "e2eStand.mjs"), port, log, hold], { stdio: "inherit", env: D.cleanEnv() }); await D.until(() => FS.existsSync(port), 15_000, "stand-in");
  FS.writeFileSync(P.join(prof, ".commandcode", "providers.json"), JSON.stringify({ provider: { local: { baseURL: `http://127.0.0.1:${FS.readFileSync(port, "utf8")}/v1`, apiKey: false, models: { "deepseek/deepseek-v4.1-flash": { contextWindow: 128000 } } } } }));
  const env = { USERPROFILE: prof, CMD_LOCAL_ONLY: "1", COMMAND_CODE_API_KEY: "placeholder" }; out(`${L} command code ${D.sh(process.execPath, [entry, "--version"], { env: D.cleanEnv(env) }).trim()}`);
  const ctl = P.join(root, "ctl"), settings = { continueThreadsAfterServerUpdate: true, providerInstances: { ...D.acp(null, ctl), cc: { driver: "acpRegistry", displayName: "Command Code", enabled: true, config: { source: "local", commandPath: process.execPath, commandArgs: [entry, "acp", "--local-only"] } } } };
  const reqs = () => FS.readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.main).map((r) => r.asks.length ? r.asks.join("+") : `NO PROMPT, "${(r.cont ?? r.last.slice(-80)).trim()}", history has ${r.all.join("+")}`);
  const proj = D.gitRepo(P.join(root, "acme")), home = P.join(root, "home");
  D.build(L); let a = await D.launch(root, settings, env), page = a.page; await D.client(page, { followUpBehavior: "queue" }); await a.onboarded(); D.addProject(home, proj);
  const type = async (id, m) => { await open(id); const box = page.locator('[contenteditable="true"]').filter({ visible: true }).last(); await box.click(); await page.keyboard.insertText(m); await sleep(500); await page.keyboard.press("Enter"); await sleep(900); };
  const queue = () => page.locator('li[aria-label^="Queued message"]').evaluateAll((e) => e.map((x) => /ASK-[A-Z0-9]+/.exec(x.textContent)?.[0] ?? x.textContent.slice(0, 80))), open = (id) => a.go(`#/${a.environmentId}/${id}`);
  const again = async () => { FS.rmSync(hold, { force: true }); a = await D.launch(root, settings, env); page = a.page; }, waitReq = (x) => D.until(() => reqs().some((y) => y.split("+").includes(x)), 60_000, `request ${x}`);
  try {
    await D.part(page, "quit", async () => {
      const id = await D.thread(home, proj, "ASK-FIRST hello", "Quit case", "cc", MODEL); await waitReq("ASK-FIRST"); await sleep(3000); FS.writeFileSync(hold, "1"); await type(id, "ASK-LOST SILENT rename the button"); await waitReq("ASK-LOST"); await type(id, "ASK-A next"); await type(id, "ASK-B last"); await open(id); await sleep(1500); out(`${L} before quitting, queue ${JSON.stringify(await queue())}`); await D.shot(page, "before-quit");
      let n = reqs().length; await a.close(); await sleep(1500); await again(); await open(id); await sleep(20_000); out(`${L} QUIT after reopening the model got ${JSON.stringify(reqs().slice(n))}, queue ${JSON.stringify(await queue())}`); await D.shot(page, "after-quit");
      n = reqs().length; await type(id, "ASK-QUESTION did that run?"); await sleep(12_000); out(`${L} QUIT after a question the model got ${JSON.stringify(reqs().slice(n))}, queue ${JSON.stringify(await queue())}`); await D.shot(page, "after-question");
      n = reqs().length; const held = page.locator('li[aria-label^="Queued message"]').filter({ hasText: "ASK-LOST" }); if (await held.count()) { await held.first().hover(); await held.first().getByRole("button", { name: /Send now/ }).click(); await sleep(15_000); out(`${L} QUIT after Send now the model got ${JSON.stringify(reqs().slice(n))}, queue ${JSON.stringify(await queue())}`); await D.shot(page, "after-send-now"); } else out(`${L} QUIT nothing held to send`);
    });
    await D.part(page, "kill", async () => {
      const ids = {}; for (const [k, first] of [["silent", "ASK-K1"], ["partial", "ASK-P1"]]) { ids[k] = await D.thread(home, proj, `${first} hello`, `Kill ${k}`, "cc", MODEL); await waitReq(first); } await sleep(3000); FS.writeFileSync(hold, "1"); await type(ids.silent, "ASK-KLOST SILENT rename it"); await type(ids.partial, "ASK-PPART PARTIAL work"); await waitReq("ASK-KLOST"); await waitReq("ASK-PPART"); await sleep(4000);
      let n = reqs().length; const k = D.killTree(a); out(`${L} taskkill ${k.status}`); await sleep(2500); await again(); await sleep(20_000); await open(ids.silent); out(`${L} KILL after reopening the model got ${JSON.stringify(reqs().slice(n))}, silent thread queue ${JSON.stringify(await queue())}`); await D.shot(page, "after-kill"); await open(ids.partial); out(`${L} KILL thread with output, queue ${JSON.stringify(await queue())}`);
      n = reqs().length; await a.close(); await sleep(1500); await again(); await open(ids.silent); await sleep(12_000); out(`${L} KILL second restart, the model got ${JSON.stringify(reqs().slice(n))}, silent thread queue ${JSON.stringify(await queue())}`);
    });
    await D.part(page, "handoff", async () => {
      FS.rmSync(hold, { force: true }); const id = await D.thread(home, proj, "ASK-H1 remember the word marigold", "Switch case"); await open(id); await D.until(async () => /Step 1 of 1/.test(await D.text(page)), 30_000, "first reply"); await sleep(1500);
      const c = D.deskCli(home, ["thread", "configure", id, "--project", proj, "--provider", "cc", "--model", MODEL]); out(`${L} HANDOFF switch ${c.status} ${(c.stdout + c.stderr).trim().slice(0, 200)}`);
      FS.writeFileSync(hold, "1"); await type(id, "ASK-HLOST SILENT which word"); await D.until(() => reqs().some((x) => x.includes("ASK-HLOST")), 60_000, "switched request"); await sleep(2000);
      let n = reqs().length; const k = D.killTree(a); await sleep(2500); await again(); await open(id); await sleep(20_000); out(`${L} HANDOFF taskkill ${k.status}, after reopening the model got ${JSON.stringify(reqs().slice(n))}, queue ${JSON.stringify(await queue())}`); await D.shot(page, "handoff-held");
      n = reqs().length; const held = page.locator('li[aria-label^="Queued message"]').filter({ hasText: "ASK-HLOST" }); if (await held.count()) { await held.first().hover(); await held.first().getByRole("button", { name: /Send now/ }).click(); await sleep(12_000); const raw = FS.readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.main).slice(n); out(`${L} HANDOFF after Send now ${JSON.stringify(raw.map((r) => ({ asks: r.asks, all: r.all })))}, queue ${JSON.stringify(await queue())}`); await D.shot(page, "handoff-sent"); } else out(`${L} HANDOFF nothing held`);
    });
    out(`${L} all requests ${JSON.stringify(reqs())}`);
  } finally { await a.close(); stand.kill(); }
  out(`${L} migrations ${D.sh(process.execPath, ["-e", `const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(process.argv[1],{readOnly:true});console.log(JSON.stringify(d.prepare("select migration_id,name from effect_sql_migrations order by migration_id desc limit 2").all()))`, P.join(home, "userdata", "statev2.sqlite")]).trim()}`);
}, 1_500_000);
