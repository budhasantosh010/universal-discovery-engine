#!/usr/bin/env node
import { loadProjectEnvironment } from "../config/index.js";
import {
  formatProviderDoctorResults,
  parseProviderDoctorArguments,
  providerDoctorSucceeded,
  runProviderDoctor,
} from "../doctor/index.js";
import { safeErrorMessage } from "../http/index.js";
import { pathToFileURL } from "node:url";

export async function providerDoctorMain(args: string[]): Promise<number> {
  const environment = loadProjectEnvironment();
  const secrets = [
    environment["DISCOVERY_TAVILY_API_KEY"],
    environment["DISCOVERY_BRAVE_API_KEY"],
  ].filter((value): value is string => Boolean(value));
  try {
    const parsed = parseProviderDoctorArguments(args);
    const results = await runProviderDoctor({ args: parsed, environment });
    console.log(formatProviderDoctorResults(results));
    return providerDoctorSucceeded(results, parsed) ? 0 : 1;
  } catch (error) {
    console.error(safeErrorMessage(error, secrets));
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = await providerDoctorMain(process.argv.slice(2));
}
