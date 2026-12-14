import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import { planSync, type Row, type Theme } from "./theme-sync";

function loadThemes(): Theme[] {
  const dir = mkdtempSync(join(tmpdir(), "ghostty-themes-"));
  const git = (...args: string[]) => execFileSync("git", args, {
    cwd: dir, encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
  });

  try {
    git("clone", "--quiet", "--no-tags", "--single-branch", "--branch", "master",
      "--filter=blob:none", "--no-checkout", "https://github.com/mbadolato/iTerm2-Color-Schemes.git", ".");
    const sha = git("rev-parse", "HEAD").trim();
    console.log("Upstream:", sha);
    git("sparse-checkout", "set", "--no-cone", "/ghostty/*");
    git("checkout", "--quiet", "--detach", sha);

    const history = git("-c", "core.quotePath=false", "log", "--format=@%ct",
      "--no-renames", "--name-only", sha, "--", "ghostty/");
    const dates = new Map<string, string>();
    let date = "";
    for (const line of history.split("\n")) {
      if (line.startsWith("@")) date = new Date(Number(line.slice(1)) * 1000).toISOString();
      if (line.startsWith("ghostty/") && !dates.has(line)) dates.set(line, date);
    }

    const files = git("ls-tree", "-z", `${sha}:ghostty`).split("\0").filter(Boolean);
    if (!files.length) throw new Error("Empty upstream theme directory");
    return files.map((entry) => {
      const title = entry.slice(entry.indexOf("\t") + 1);
      const path = `ghostty/${title}`;
      const date = dates.get(path);
      if (!entry.startsWith("100644 blob ") || !date) throw new Error(`Unexpected entry: ${title}`);
      return { title, date, raw: readFileSync(join(dir, path), "utf8") };
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function loadRows(db: SupabaseClient) {
  const rows: Row[] = [];
  while (true) {
    const { data, count } = await db.from("configs")
      .select("id,slug,title,is_seed,raw_config,upstream_added_at", { count: "exact" })
      .order("id").range(rows.length, rows.length + 499).throwOnError();
    rows.push(...data);
    if (rows.length === count && new Set(rows.map(r => r.id)).size === count) return rows;
    if (!data.length || count === null || rows.length >= count) throw new Error("Inconsistent config pages");
  }
}

async function main() {
  dotenv.config({ path: ".env.local", quiet: true });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase credentials");
  const db = createClient(url, key);
  const themes = loadThemes();
  const rows = await loadRows(db);
  const { inserts, updates } = planSync(themes, rows);
  console.log({
    upstream: themes.length, existing: rows.length, inserts: inserts.length,
    contentUpdates: updates.filter(u => "raw_config" in u.patch).length,
    totalUpdates: updates.length,
  });
  if (process.argv.includes("--dry-run")) return;

  for (let i = 0; i < inserts.length; i += 100) {
    await db.from("configs").insert(inserts.slice(i, i + 100)).throwOnError();
  }
  for (const { id, patch } of updates) {
    await db.from("configs").update(patch).eq("id", id).eq("is_seed", true)
      .select("id").single().throwOnError();
  }
  const remaining = planSync(themes, await loadRows(db));
  if (remaining.inserts.length || remaining.updates.length) throw new Error("Theme verification failed");
  console.log(`Verified all ${themes.length} upstream themes`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
