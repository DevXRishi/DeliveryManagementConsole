import { execFileSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const backendRoot = fileURLToPath(new URL("..", import.meta.url));
const targetDirectories = ["src", "scripts", "tests"];

function collectJsFiles(dirPath) {
  const entries = readdirSync(dirPath);
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry);
    const stats = statSync(fullPath);
    if (stats.isDirectory()) {
      files.push(...collectJsFiles(fullPath));
    } else if (entry.endsWith(".js") || entry.endsWith(".mjs")) {
      files.push(fullPath);
    }
  }

  return files;
}

const filesToCheck = targetDirectories
  .map((dir) => path.join(backendRoot, dir))
  .flatMap((dirPath) => collectJsFiles(dirPath))
  .sort();

for (const filePath of filesToCheck) {
  execFileSync(process.execPath, ["--check", filePath], {
    stdio: "inherit",
  });
}

console.log(`Syntax lint passed for ${filesToCheck.length} backend JS files.`);
