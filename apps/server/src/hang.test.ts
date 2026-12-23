// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto"; import * as NodeServices from "@effect/platform-node/NodeServices"; import * as Effect from "effect/Effect"; import * as Layer from "effect/Layer";
import * as ServerConfig from "./config.ts"; import * as GitVcsDriver from "./vcs/GitVcsDriver.ts";
import { out, sleep, startServer } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts";
const L = K.LABEL; const one = (s) => String(s).trim().replace(/\s*\r?\n\s*/g, " | ").slice(0, 520);
const sh = (c, a) => { const r = CP.spawnSync(c, a, { encoding: "utf8", timeout: 60_000 }); if (r.status) throw new Error(`${c} ${a.join(" ")}: ${one(r.stdout + r.stderr)}`); return r.stdout; };
const status = (dir) => { const r = CP.spawnSync("git", ["-c", "safe.directory=*", "status", "--short"], { cwd: dir, encoding: "utf8", timeout: 30_000 }); return r.error ? `cannot open (${r.error.code})` : one(r.stdout + r.stderr) || "(clean)"; };
const sudo = (...a) => sh("sudo", ["-n", ...a]);
/** Ways a worktree's drive can go away and come back on a Mac. */
function drives(root) {
  const img = P.join(root, "img"), mnt = P.join(root, "mounted"), back = P.join(root, "behind"), nfs = P.join(root, "nfs"), smb = P.join(root, "smb"), share = P.join(root, "share"); for (const x of [img, mnt, back, nfs, smb, share]) FS.mkdirSync(x, { recursive: true });
  const disk = (vol, fs, at) => { const f = P.join(img, `${vol}.dmg`), up = () => sh("hdiutil", ["attach", f, "-nobrowse", "-owners", "on", ...(at ? ["-mountpoint", at] : [])]); return { at: at ?? `/Volumes/${vol}`, up, make: () => { sh("hdiutil", ["create", "-size", "200m", "-fs", fs, "-volname", vol, f]); up(); }, down: () => sh("hdiutil", ["detach", at ?? `/Volumes/${vol}`, "-force"]) }; };
  const nup = () => sudo("mount", "-t", "nfs", "-o", "vers=3,tcp,resvport,nolocks", `localhost:${back}`, nfs);
  let who = null; const tryAs = (u) => sh("mount_smbfs", ["-N", `//${u}@127.0.0.1/e2eshare`, smb]); const sup = () => { if (who) return tryAs(who); const bad = []; for (const u of ["e2eshare:Placeholder-123", "guest:"]) try { tryAs(u); who = u; out(`smb mounted as ${u.split(":")[0]}`); return; } catch (e) { bad.push(one(e.message).slice(-90)); } throw new Error(bad.join(" // ")); };
  return {
    "SMB share": { at: smb, up: sup, down: () => sh("umount", ["-f", smb]), make: () => { FS.chmodSync(share, 0o777); sudo("sysadminctl", "-addUser", "e2eshare", "-password", "Placeholder-123"); sudo("sh", "-c", "pwpolicy -u e2eshare -sethashtypes SMB-NT on; dscl . -passwd /Users/e2eshare Placeholder-123; sysadminctl -smbGuestAccess on; true"); sudo("sharing", "-a", share, "-S", "e2eshare", "-s", "001", "-g", "001"); sudo("sh", "-c", "launchctl enable system/com.apple.smbd; launchctl bootstrap system /System/Library/LaunchDaemons/com.apple.smbd.plist 2>/dev/null; launchctl kickstart system/com.apple.smbd; sleep 3"); sup(); } } };
}
it("worktrees on a drive that is away", async () => {
  D.os(); out(sh("git", ["--version"]).trim()); const root = K.tmp("dr"), proj = K.repo(P.join(root, "Proyécto uno")), all = drives(root), on = {}; const safe = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "safe.directory", GIT_CONFIG_VALUE_0: "*" }; Object.assign(process.env, safe);
  for (const [n, d] of Object.entries(all)) try { d.make(); await sleep(500); on[n] = d; } catch (e) { out(`${L} STOPPED ${n}: ${one(e.message)}`); }
  const home = P.join(root, "home"); FS.mkdirSync(P.join(home, "userdata"), { recursive: true }); FS.writeFileSync(P.join(home, "userdata", "settings.json"), JSON.stringify({ providerInstances: D.acp() }));
  const admin = (repo) => { const d = P.join(repo, ".git", "worktrees"); return FS.existsSync(d) ? FS.readdirSync(d).toSorted() : []; };
  const part = async (n, f) => { try { await f(); } catch (e) { out(`${L} STOPPED ${n}: ${String(e.stack ?? e).slice(0, 900)}`); } };
  let srv = await startServer(home, safe);
  try {
    // The driver itself, with real Git and real drives, for the cases a thread cannot reach one by one.
    const layer = GitVcsDriver.layer.pipe(Layer.provideMerge(ServerConfig.layerTest(proj, { prefix: "e2e-drv-" })), Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))); const drv = (f) => Effect.runPromise(Effect.scoped(Effect.flatMap(GitVcsDriver.GitVcsDriver, f)).pipe(Effect.provide(layer)));
    let r = 0; const fresh = (names, at) => { const repo = K.repo(P.join(root, `repo${++r}`)), w = {}; for (const n of names) { w[n] = P.join(at?.[n] ?? P.join(root, `trees${r}`), n, "checkout"); FS.mkdirSync(P.dirname(w[n]), { recursive: true }); K.git(repo, "worktree", "add", "-q", "-b", n, w[n]); } return { repo, w }; };
    const kept = (repo, w) => { const l = K.git(repo, "worktree", "list", "--porcelain").split(/\r?\n/); return Object.keys(w).filter((n) => l.includes(`branch refs/heads/${n}`)); }; const rm = (d) => FS.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    // The SMB server is frozen with the share still mounted, so every read on it waits.
    if (on["SMB share"]) await part("dead host", async () => { const { repo, w } = fresh(["dead", "gone"], { dead: on["SMB share"].at }); await sleep(1100); rm(w.gone); const left = () => FS.readdirSync(P.join(repo, ".git", "worktrees")); sudo("killall", "-STOP", "smbd"); await sleep(1500);
      const ls = CP.spawn("ls", [P.dirname(w.dead)], { stdio: "ignore" }); const answered = await Promise.race([new Promise((r) => ls.once("exit", (c) => r(`yes, exit ${c}`))), sleep(5000).then(() => "not in 5 s")]); out(`${L} the share answers: ${answered}`);
      try { for (const [n, x] of [["path and branch of the deleted one", { path: w.gone, branch: "gone" }], ["nothing named", {}]]) { const t = Date.now(); let e = ""; try { await drv((g) => g.pruneWorktrees({ cwd: repo, ...x })); } catch (y) { e = ` failed: ${String(y).slice(0, 120)}`; } out(`${L} share that never answers, ${n}: ${Date.now() - t} ms, registrations left ${JSON.stringify(left())}${e}`); } } finally { sudo("killall", "-CONT", "smbd"); await sleep(5000); } out(`${L} share answers again: ${status(w.dead)}`); });
  } finally { await srv.stop(); for (const d of Object.values(on)) try { d.down(); } catch {} }
}, 900_000);
