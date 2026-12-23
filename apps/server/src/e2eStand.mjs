import http from "node:http"; import fs from "node:fs";
// stand-in for an OpenAI-compatible model. argv: <port file> <log file> <hold file>; a prompt with SILENT gets no byte while the hold file exists
const [, , portFile, log, hold] = process.argv; const M = "deepseek/deepseek-v4.1-flash";
const txt = (c) => (typeof c === "string" ? c : (c ?? []).map((p) => p.text ?? `[${p.type}]`).join("\n"));
http.createServer((q, r) => { let b = ""; q.on("data", (d) => (b += d)).on("end", async () => {
  if (q.method === "GET") { r.writeHead(200, { "content-type": "application/json" }); r.end(JSON.stringify({ object: "list", data: [{ id: M, object: "model" }] })); return; }
  let j = {}; try { j = JSON.parse(b); } catch {}
  const users = (j.messages ?? []).filter((m) => m.role === "user").map((m) => txt(m.content)); const last = users.at(-1) ?? "", main = (j.tools ?? []).length > 0;
  fs.appendFileSync(log, JSON.stringify({ t: Date.now(), url: q.url, main, asks: [...new Set(last.match(/ASK-[A-Z0-9]+/g) ?? [])], all: [...new Set(JSON.stringify(j.messages ?? []).match(/ASK-[A-Z0-9]+/g) ?? [])], cont: /[^.]{0,60}left off[^.]{0,40}/i.exec(last)?.[0], last: last.slice(0, 600), users: users.length, model: j.model }) + "\n");
  if (main && last.includes("SILENT") && fs.existsSync(hold)) return;
  if (main && last.includes("PARTIAL") && fs.existsSync(hold)) { r.writeHead(200, { "content-type": "text/event-stream" }); r.write(`data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: j.model, choices: [{ index: 0, delta: { role: "assistant", content: "Started the work. " }, finish_reason: null }] })}\n\n`); return; }
  const said = main ? `Answer to: ${(last.match(/ASK-[A-Z0-9]+/g) ?? ["none"])[0]}` : "Short title", base = { id: "c1", object: "chat.completion.chunk", created: 1, model: j.model };
  if (!j.stream) { r.writeHead(200, { "content-type": "application/json" }); r.end(JSON.stringify({ ...base, object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content: said }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })); return; }
  r.writeHead(200, { "content-type": "text/event-stream" }); const e = (o) => r.write(`data: ${JSON.stringify({ ...base, ...o })}\n\n`);
  e({ choices: [{ index: 0, delta: { role: "assistant", content: said }, finish_reason: null }] }); e({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }); r.end("data: [DONE]\n\n");
}); }).listen(0, "127.0.0.1", function () { fs.writeFileSync(portFile, String(this.address().port)); });
