import { writeFile } from "node:fs/promises";
const args = process.argv.slice(2);
const path = args[args.indexOf("--response-file") + 1];
await writeFile(path, "x".repeat(4_194_305), "utf8");
