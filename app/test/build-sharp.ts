import { spawnSync } from "node:child_process";

spawnSync("npm", ["explore", "sharp", "--", "npm", "run", "build"], { stdio: "inherit" });
