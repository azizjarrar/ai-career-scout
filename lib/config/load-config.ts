// Loads and validates config/profile.json and config/settings.json from disk.
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  profileSchema,
  settingsSchema,
  type AppSettings,
  type UserProfile,
} from "../types/schemas";
import { getEnv } from "./env";

function readConfigFile(fileName: "profile.json" | "settings.json"): unknown {
  const fullPath = path.join(process.cwd(), "config", fileName);
  const raw = readFileSync(fullPath, "utf8");
  return JSON.parse(raw);
}

export function loadUserProfile(): UserProfile {
  const raw = readConfigFile("profile.json");
  return profileSchema.parse(raw);
}

export function loadAppSettings(): AppSettings {
  const raw = readConfigFile("settings.json");
  const settings = settingsSchema.parse(raw);
  const env = getEnv();
  // Safety: if either .env DRY_RUN or settings.json dryRun is true, stay in dry-run mode.
  return {
    ...settings,
    dryRun: env.DRY_RUN || settings.dryRun,
  };
}

export function resolveCvAbsolutePath(settings: AppSettings): string {
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), settings.cvFilePath);
}
