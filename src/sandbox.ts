// Sandbox subcommands: setup, build, init, doctor, shell, destroy
//
// These replace the justfile from sandbox with native TypeScript.
// Static files (Dockerfile, templates, config) live in sandbox/ at the package root.

import { execSync, spawnSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  copyFileSync,
  cpSync,
  renameSync,
} from "node:fs";
import { join, resolve, dirname } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { isInstalled } from "./launcher.js";

const IMAGE_NAME = "sandbox:latest";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/** Resolve the sandbox/ directory relative to the package root. */
export function sandboxDir(): string {
  // Works from both src/ (dev via tsx) and dist/ (built)
  return resolve(__dirname, "..", "sandbox");
}

function configDir(): string {
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "workmux");
}

function configPath(): string {
  return join(configDir(), "config.yaml");
}

function canExec(cmd: string): boolean {
  try {
    execSync(cmd, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function isGitRepo(dir: string): boolean {
  try {
    execSync("git rev-parse --is-inside-work-tree", { cwd: dir, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function copyIfMissing(src: string, dst: string): boolean {
  if (existsSync(dst)) {
    console.log(`  Skipping ${dst} (already exists)`);
    return false;
  }
  copyFileSync(src, dst);
  console.log(`  Created ${dst}`);
  return true;
}

function appendIfMissing(file: string, line: string): void {
  let content = "";
  try {
    content = readFileSync(file, "utf-8");
  } catch {
    // file doesn't exist yet
  }
  if (content.split("\n").includes(line)) {
    console.log(`  ${line} already in ${file}`);
    return;
  }
  writeFileSync(file, content + (content.endsWith("\n") ? "" : "\n") + line + "\n");
  console.log(`  Added ${line} to ${file}`);
}

async function prompt(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function detectDotfilesSymlinks(): string | null {
  const claudeDir = join(homedir(), ".claude");
  if (!existsSync(claudeDir)) return null;

  try {
    const output = execSync(
      `find "${claudeDir}" -maxdepth 1 -type l -exec readlink {} \\;`,
      { encoding: "utf-8" },
    ).trim();
    if (!output) return null;

    const targets = output.split("\n").sort();
    // Common parent of all symlink targets
    return dirname(targets[0]!);
  } catch {
    return null;
  }
}

function backupFile(path: string): string | null {
  if (!existsSync(path)) return null;
  const backup = `${path}.bak.${Math.floor(Date.now() / 1000)}`;
  cpSync(path, backup);
  return backup;
}

// ---------------------------------------------------------------------------
// Subcommands
// ---------------------------------------------------------------------------

export async function sandboxSetup(): Promise<void> {
  console.log("\n=== rvu sandbox setup ===\n");

  // Step 1: Prerequisites
  console.log("[1/4] Checking prerequisites...");
  if (!isInstalled("docker")) {
    console.error("  ✗ Docker not found — install Docker Desktop");
    process.exit(1);
  }
  console.log("  ✓ docker");

  if (!isInstalled("workmux")) {
    console.error("  ✗ workmux not found — see https://github.com/raine/workmux");
    process.exit(1);
  }
  console.log("  ✓ workmux");

  // Step 2: Dotfiles detection
  console.log("\n[2/4] Checking ~/.claude for symlinked config...");
  let extraMountPath: string | null = null;
  const detected = detectDotfilesSymlinks();
  if (detected) {
    console.log(`  Found symlinks in ~/.claude pointing to:\n    ${detected}\n`);
    const answer = await prompt("  Mount this directory read-only in the sandbox? [Y/n] ");
    if (answer.toLowerCase() !== "n") {
      extraMountPath = detected;
      console.log(`  ✓ Will mount ${detected} (read-only)`);
    } else {
      console.log("  Skipping — symlinked settings won't resolve inside the sandbox.");
    }
  } else {
    console.log("  No symlinks found — skipping");
  }

  // Step 3: Auth check
  console.log("\n[3/4] Checking authentication...");
  const hasAuth = !!process.env.CLAUDE_CODE_OAUTH_TOKEN || !!process.env.ANTHROPIC_API_KEY;
  if (hasAuth) {
    console.log(
      process.env.CLAUDE_CODE_OAUTH_TOKEN
        ? "  ✓ CLAUDE_CODE_OAUTH_TOKEN is set"
        : "  ✓ ANTHROPIC_API_KEY is set",
    );
  } else {
    console.log("  ✗ No auth token found in environment.\n");
    console.log("  The sandbox is headless — OAuth browser login won't work inside it.");
    console.log("  You need one of these env vars exported in your shell:\n");
    console.log("    Option A (Claude Max / subscription billing):");
    console.log("      1. Run: claude setup-token");
    console.log("      2. Add to your shell profile and restart your terminal:");
    console.log('         fish: set -gx CLAUDE_CODE_OAUTH_TOKEN "sk-ant-oat01-..."');
    console.log('         zsh:  export CLAUDE_CODE_OAUTH_TOKEN="sk-ant-oat01-..."\n');
    console.log("    Option B (API billing):");
    console.log('      fish: set -gx ANTHROPIC_API_KEY "sk-ant-..."');
    console.log('      zsh:  export ANTHROPIC_API_KEY="sk-ant-..."\n');
    console.log("  If you just added it, restart your terminal so it takes effect.\n");

    const answer = await prompt("  Continue without auth? You can set it later. [y/N] ");
    if (answer.toLowerCase() !== "y") {
      console.log("\n  Set your auth token, then re-run: rvu sandbox setup");
      process.exit(1);
    }
    console.log("  Continuing — set auth before running the sandbox.");
  }

  // Step 4: Build image + install config
  console.log("\n[4/4] Building image and installing config...");
  sandboxBuild();
  installConfig(extraMountPath);

  // Summary
  console.log("\n============================================");
  console.log("  rvu sandbox setup complete");
  console.log("============================================\n");
  console.log(`  Image:  ${IMAGE_NAME}`);
  console.log(`  Config: ${configPath()}`);
  if (extraMountPath) console.log(`  Mount:  ${extraMountPath} (read-only)`);
  console.log(`  Auth:   ${hasAuth ? "✓ configured" : "✗ set CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY"}`);
  console.log("\nNext steps:");
  console.log("  1. cd into a git repo");
  console.log("  2. Run: rvu sandbox init");
  console.log("  3. Set launcher: rvu launcher sandbox");
  console.log("  4. Browse sessions: rvu");
}

export function sandboxBuild(): void {
  const imageDir = resolve(sandboxDir(), "image");
  if (!existsSync(join(imageDir, "Dockerfile"))) {
    console.error(`Dockerfile not found at ${imageDir}`);
    process.exit(1);
  }

  if (!canExec("docker info")) {
    console.error("Docker is not running. Start Docker Desktop and retry.");
    process.exit(1);
  }

  console.log(`  Building ${IMAGE_NAME} from ${imageDir}...`);
  execSync(`docker build -t ${IMAGE_NAME} "${imageDir}"`, { stdio: "inherit" });
  console.log(`  ✓ Built ${IMAGE_NAME}`);
}

function installConfig(extraMountPath: string | null): void {
  const src = resolve(sandboxDir(), "config", "workmux.config.yaml");
  const dest = configPath();
  mkdirSync(configDir(), { recursive: true });

  // Back up existing
  const backup = backupFile(dest);
  if (backup) console.log(`  Backed up existing config to ${backup}`);

  // Read template
  let config = readFileSync(src, "utf-8");

  // Insert extra_mounts if dotfiles detected
  if (extraMountPath) {
    const mountBlock = [
      "",
      "  extra_mounts:",
      "    # Dotfiles mount — symlinks in ~/.claude resolve inside the container",
      `    - host_path: ${extraMountPath}`,
      `      guest_path: ${extraMountPath}`,
      "      writable: false",
      "",
    ].join("\n");
    config = config.replace("\n  env_passthrough:", mountBlock + "\n  env_passthrough:");
  }

  // Preserve non-sandbox keys from existing config
  if (backup) {
    try {
      const existing = readFileSync(backup, "utf-8");
      const prefixLines: string[] = [];
      for (const line of existing.split("\n")) {
        if (line.startsWith("sandbox:")) break;
        prefixLines.push(line);
      }
      const prefix = prefixLines.join("\n").trim();
      if (prefix) {
        config = prefix + "\n" + config;
      }
    } catch {
      // ignore
    }
  }

  writeFileSync(dest, config);
  console.log(`  ✓ Installed config to ${dest}`);
}

export async function sandboxInit(): Promise<void> {
  const cwd = process.cwd();

  if (!isGitRepo(cwd)) {
    console.log("  Warning: not inside a git repository.");
    const answer = await prompt(`  Initialize a git repo here (${cwd})? [Y/n] `);
    if (answer.toLowerCase() !== "n") {
      execSync("git init -q", { cwd });
      console.log("  ✓ Initialized git repo (you don't need to commit anything)");
    } else {
      console.log("  Skipping — workmux needs a git repo for worktrees.");
      process.exit(1);
    }
  }

  const root = execSync("git rev-parse --show-toplevel", { cwd, encoding: "utf-8" }).trim();

  // .workmux.yaml
  copyIfMissing(
    resolve(sandboxDir(), "template", ".workmux.yaml"),
    join(root, ".workmux.yaml"),
  );

  // .claude/settings.json
  mkdirSync(join(root, ".claude"), { recursive: true });
  copyIfMissing(
    resolve(sandboxDir(), "template", ".claude-settings.json"),
    join(root, ".claude", "settings.json"),
  );

  // .gitignore
  appendIfMissing(join(root, ".gitignore"), ".env.local");

  console.log("\nProject scaffolded. Use workmux or rvu with sandbox launcher to start.");
}

export function sandboxDoctor(): void {
  let failed = false;
  const pass = (msg: string) => console.log(`  ✓ ${msg}`);
  const fail = (msg: string) => {
    console.log(`  ✗ ${msg}`);
    failed = true;
  };

  console.log("Checking system...");

  isInstalled("workmux") ? pass("workmux on PATH") : fail("workmux not found");
  isInstalled("docker") ? pass("docker on PATH") : fail("docker not found");
  isInstalled("tmux") ? pass("tmux on PATH") : fail("tmux not found");
  canExec("docker info") ? pass("Docker running") : fail("Docker not running");
  canExec(`docker image inspect ${IMAGE_NAME}`)
    ? pass(`Image ${IMAGE_NAME} exists`)
    : fail(`Image not found — run: rvu sandbox build`);
  existsSync(configPath())
    ? pass(`Global workmux config at ${configPath()}`)
    : fail("Config missing — run: rvu sandbox setup");

  // Auth
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN) {
    pass("CLAUDE_CODE_OAUTH_TOKEN is set");
  } else if (process.env.ANTHROPIC_API_KEY) {
    pass("ANTHROPIC_API_KEY is set");
  } else {
    fail("No auth configured — set CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY");
  }

  console.log("");

  // Per-project checks
  const cwd = process.cwd();
  if (isGitRepo(cwd)) {
    const root = execSync("git rev-parse --show-toplevel", { cwd, encoding: "utf-8" }).trim();
    console.log(`Checking project at ${root}...`);

    existsSync(join(root, ".workmux.yaml"))
      ? pass(".workmux.yaml present")
      : fail("Missing — run: rvu sandbox init");
    existsSync(join(root, ".claude", "settings.json"))
      ? pass(".claude/settings.json present")
      : fail("Missing — run: rvu sandbox init");
  } else {
    console.log("(Not in a git repo — skipping per-project checks)");
  }

  console.log("");
  if (failed) {
    console.log("Some checks failed. See above.");
    process.exit(1);
  } else {
    console.log("All checks passed.");
  }
}

export function sandboxShell(): void {
  const cwd = process.cwd();

  if (!canExec("docker info")) {
    console.error("Docker is not running.");
    process.exit(1);
  }

  console.log(`Starting hardened sandbox shell at ${cwd}...`);
  spawnSync(
    "docker",
    [
      "run", "--rm", "-it",
      "--user", "1000:1000",
      "--cap-drop=ALL",
      "--security-opt=no-new-privileges",
      "--pids-limit=512",
      "--memory=6g",
      "--cpus=4",
      "--read-only",
      "--tmpfs=/tmp:rw,size=512m,mode=1777",
      "--tmpfs=/home/agent/.cache:rw,size=2g,mode=0755",
      "-v", `${cwd}:/workspace`,
      "-w", "/workspace",
      IMAGE_NAME,
      "zsh",
    ],
    { stdio: "inherit" },
  );
}

export function sandboxDestroy(): void {
  console.log(`Removing ${IMAGE_NAME}...`);

  if (canExec(`docker image inspect ${IMAGE_NAME}`)) {
    execSync(`docker rmi ${IMAGE_NAME}`, { stdio: "inherit" });
    console.log("  Removed from Docker");
  } else {
    console.log("  Image not found in Docker");
  }

  const cfg = configPath();
  const backup = backupFile(cfg);
  if (backup) {
    renameSync(cfg, backup);
    console.log(`  Backed up config to ${backup}`);
  }

  console.log("Done. Per-project files (.workmux.yaml, .claude/) not touched.");
}
