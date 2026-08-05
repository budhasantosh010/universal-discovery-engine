import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
const child = spawn(process.execPath, ["-e", "setInterval(()=>undefined,1000)"], {
  detached: false,
  windowsHide: true,
  stdio: "ignore",
});
await mkdir(resolve("outputs"), { recursive: true });
await writeFile(resolve("outputs", "c1i5-worker-child.pid"), String(child.pid), "utf8");
setInterval(() => undefined, 1000);
