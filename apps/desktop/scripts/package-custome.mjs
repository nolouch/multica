#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const packageScript = resolve(here, "package.mjs");
const builderConfig = resolve(here, "..", "electron-builder.custome.yml");

const result = spawnSync(
  process.execPath,
  [
    packageScript,
    ...process.argv.slice(2),
    "--config",
    builderConfig,
    "--publish",
    "never",
  ],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      VITE_DESKTOP_PRODUCT_NAME: "multica-custome",
      VITE_DESKTOP_APP_ID: "ai.multica.desktop.custome",
      VITE_DESKTOP_CUSTOM_BUILD: "true",
    },
  },
);

if (result.error) {
  console.error("[package:custome] failed to start packager:", result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
