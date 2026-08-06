#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { loadProjectEnvironment } from "../config/index.js";
import {
  formatProviderDoctorResults,
  parseHiringDoctorTargets,
  parseProviderDoctorArguments,
  providerDoctorSucceeded,
  runProviderDoctor,
} from "../doctor/index.js";
import { safeErrorMessage } from "../http/index.js";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { writeJsonAtomically } from "./write-json-atomically.js";

export const DEFAULT_PROVIDER_HEALTH_REPORT_PATH = resolve(
  "outputs",
  "provider-health-report.v1.json",
);

export async function providerDoctorMain(args: string[]): Promise<number> {
  const environment = loadProjectEnvironment();
  const secrets = [
    environment["DISCOVERY_TAVILY_API_KEY"],
    environment["DISCOVERY_BRAVE_API_KEY"],
    environment["DISCOVERY_SMARTRECRUITERS_API_KEY"],
  ].filter((value): value is string => Boolean(value));
  try {
    const parsed = parseProviderDoctorArguments(args);
    const hiringTargets =
      parsed.hiringTargetsPath === undefined
        ? undefined
        : parseHiringDoctorTargets(
            JSON.parse(await readFile(resolve(parsed.hiringTargetsPath), "utf8")),
          );
    const report = await runProviderDoctor({
      args: parsed,
      environment,
      ...(hiringTargets === undefined ? {} : { dependencies: { hiringTargets } }),
    });
    await writeJsonAtomically(DEFAULT_PROVIDER_HEALTH_REPORT_PATH, report);
    console.log(formatProviderDoctorResults(report));
    console.log(`health_report=${DEFAULT_PROVIDER_HEALTH_REPORT_PATH}`);
    return providerDoctorSucceeded(report) ? 0 : 1;
  } catch (error) {
    console.error(safeErrorMessage(error, secrets));
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = await providerDoctorMain(process.argv.slice(2));
}
