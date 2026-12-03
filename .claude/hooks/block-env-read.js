#!/usr/bin/env node
// PreToolUse hook for the Bash and PowerShell tools.
// Blocks shell commands that name a .env file (".env", ".env.local", ".env.example", ...)
// or a glob that would match one (".e*", "*env*", ...).
//
// It only inspects the tool call that Claude Code passes on stdin. It never opens a file,
// writes no log and makes no network request. Exit code 2 blocks the call; the message on
// stderr goes back to Claude and deliberately does not repeat the command.
//
// This is a guard rail, not a sandbox: a command that builds the file name at run time
// (string concatenation, variables, encoded names) is not detected.

"use strict";

const ENV_NAME = /^\.env(\.[^\\/]*)?$/i;
const GLOB_CHARS = /[*?[]/;
// Globs so generic that blocking them would stop ordinary work.
const GENERIC_GLOBS = new Set(["*", "*.*", "**"]);
// Characters that end a word in Bash or PowerShell, plus "=" (--env-file=.env), "@" (curl -F @.env).
const SEPARATORS = /[\s'"`;|&()<>,=@{}]+/;

function globToRegExp(glob) {
  let source = "";
  for (const ch of glob) {
    if (ch === "*") source += ".*";
    else if (ch === "?") source += ".";
    else source += ch.replace(/[.+^${}()|\]\\]/g, "\\$&");
  }
  try {
    return new RegExp(`^${source}$`, "i");
  } catch {
    return null; // unbalanced "[" and the like: not a usable glob
  }
}

function namesEnvFile(word) {
  // "\.env" at the start of a word is a regex escape (grep '\.env'), not a path.
  if (word.startsWith("\\.")) return false;
  const base = word.split(/[\\/]/).pop();
  if (!base) return false;
  if (ENV_NAME.test(base)) return true;
  if (GLOB_CHARS.test(base) && !GENERIC_GLOBS.has(base)) {
    const re = globToRegExp(base);
    return re !== null && (re.test(".env") || re.test(".env.local"));
  }
  return false;
}

function block(reason) {
  process.stderr.write(`Blocked by .claude/hooks/block-env-read.js: ${reason}\n`);
  process.exit(2);
}

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (raw += chunk));
process.stdin.on("end", () => {
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    block("hook input could not be parsed, so the command was not checked.");
  }
  const command = input && input.tool_input && input.tool_input.command;
  if (typeof command !== "string" || command === "") process.exit(0);

  if (command.split(SEPARATORS).some(namesEnvFile)) {
    block(
      "the command refers to a .env file, which may hold credentials. " +
        "Use the application code or documented placeholders instead; ask the user if the file's content is really needed."
    );
  }
  process.exit(0);
});
