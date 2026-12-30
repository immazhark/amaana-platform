// Measures the production container under a free-tier size. Usage: node measure.mjs CONTAINER BASE_URL LABEL
import { execFileSync } from "node:child_process";
const [container, base, label] = process.argv.slice(2);
const inside = cmd => execFileSync("docker", ["exec", container, "sh", "-c", cmd], { encoding: "utf8" }).trim();
const cpuUs = () => Number(inside("cat /sys/fs/cgroup/cpu.stat").match(/usage_usec (\d+)/)[1]);
const peakMb = () => Math.round(Number(inside("cat /sys/fs/cgroup/memory.peak")) / 1048576);
const hit = async path => {
  const start = performance.now();
  try {
    const r = await fetch(base + path, { redirect: "manual", headers: { accept: "text/html,image/avif,image/webp" } });
    await r.arrayBuffer();
    return { status: r.status, ms: performance.now() - start };
  } catch { return { status: 0, ms: performance.now() - start }; }
};
const n = Number(process.env.SAMPLES ?? 30);
const p = (xs, q) => Math.round([...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * q))]);
const report = { label, idlePeakMb: peakMb(), routes: [] };
for (const path of ["/", "/about", "/appeals", "/donate", "/our-work", "/admin/login", "/api/health/ready"]) {
  for (let i = 0; i < Math.min(10, n); i++) await hit(path); // warm the JIT: we want steady-state cost
  const before = cpuUs(), results = [];
  for (let i = 0; i < n; i++) results.push(await hit(path));
  report.routes.push({ path, status: [...new Set(results.map(r => r.status))].join(), cpuMsPerRequest: +((cpuUs() - before) / 1000 / n).toFixed(1), p50ms: p(results.map(r => r.ms), .5), p95ms: p(results.map(r => r.ms), .95) });
}
const images = ["eid", "medical", "origin", "qurbani", "taleem"].flatMap(n => [640, 1024, 1920].map(w => `/_next/image?url=%2Fhero%2F${n}.webp&w=${w}&q=75`));
const pages = ["/", "/about", "/appeals", "/donate", "/our-work"];
const queue = Array.from({ length: 200 }, (_, i) => pages[i % pages.length]).concat(images);
const total = queue.length, results = [], start = performance.now();
await Promise.all(Array.from({ length: 10 }, async () => { for (let path; (path = queue.pop());) results.push(await hit(path)); }));
const statuses = {};
for (const r of results) statuses[r.status] = (statuses[r.status] ?? 0) + 1;
report.burst = { concurrency: 10, total, seconds: +((performance.now() - start) / 1000).toFixed(1), p50ms: p(results.map(r => r.ms), .5), p95ms: p(results.map(r => r.ms), .95), statuses };
// Same work factor as src/lib/password.ts: two staff sign-ins at once.
report.twoPasswordHashesCpuMs = Math.round(Number(inside(`node -e "const c=require('crypto'),o={N:131072,r:8,p:1,maxmem:268435456};let n=2;for(let i=0;i<2;i++)c.scrypt('synthetic',Buffer.alloc(16),64,o,e=>{if(e)throw e;if(!--n)console.log(process.cpuUsage().user/1000)})"`)));
report.peakMb = peakMb();
report.oomKills = Number(inside("cat /sys/fs/cgroup/memory.events").match(/oom_kill (\d+)/)[1]);
console.log(JSON.stringify(report, null, 1));
if (report.oomKills || Object.keys(statuses).some(s => s === "0" || s >= "500") || report.routes.some(r => r.status !== "200")) process.exitCode = 1;
