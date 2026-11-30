import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const execPath = process.env.npm_execpath;

let result;
if (execPath) {
  const isJsScript = /\.(?:c|m)?js$/i.test(execPath);
  result = isJsScript
    ? spawnSync(process.execPath, [execPath, ...args], { stdio: "inherit" })
    : spawnSync(execPath, args, { stdio: "inherit" });
} else {
  result = spawnSync("pnpm", args, { stdio: "inherit", shell: process.platform === "win32" });
}

process.exit(result.status ?? 1);
