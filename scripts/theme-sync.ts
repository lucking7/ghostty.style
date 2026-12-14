import { parseGhosttyConfig, cleanRawConfig } from "../src/lib/config-parser";
import { generateSlug } from "../src/lib/slug-generator";
import { averageSaturation, contrastRatio } from "../src/lib/color-utils";

function autoTag(
  title: string,
  config: ReturnType<typeof parseGhosttyConfig>["config"]
): string[] {
  const tags: string[] = [];
  tags.push(config.isDark ? "dark" : "light");

  const lower = title.toLowerCase();
  if (lower.includes("minimal") || lower.includes("mono")) tags.push("minimal");
  if (lower.includes("retro") || lower.includes("c64") || lower.includes("cga"))
    tags.push("retro");
  if (
    lower.includes("neon") ||
    lower.includes("synth") ||
    lower.includes("cyber") ||
    lower.includes("laser") ||
    lower.includes("matrix")
  )
    tags.push("neon");
  if (
    lower.includes("pastel") ||
    lower.includes("catppuccin") ||
    lower.includes("fairy") ||
    lower.includes("rose pine") ||
    lower.includes("sakura") ||
    lower.includes("lavandula")
  )
    tags.push("pastel");
  if (
    lower.includes("warm") ||
    lower.includes("gruvbox") ||
    lower.includes("monokai") ||
    lower.includes("coffee") ||
    lower.includes("earth")
  )
    tags.push("warm");
  if (
    lower.includes("cool") ||
    lower.includes("nord") ||
    lower.includes("iceberg") ||
    lower.includes("frost") ||
    lower.includes("glacier")
  )
    tags.push("cool");

  const sat = averageSaturation(config.palette);
  if (sat > 0.6) tags.push("colorful");
  if (sat < 0.15) tags.push("minimal");

  const contrast = contrastRatio(config.background, config.foreground);
  if (contrast > 10) tags.push("high-contrast");

  return [...new Set(tags)].slice(0, 5);
}

const FEATURED_SLUGS = new Set([
  "catppuccin-mocha",
  "dracula",
  "nord",
  "tokyonight",
  "rose-pine",
  "gruvbox-dark",
  "one-half-dark",
  "kanagawa-wave",
  "everforest-dark-hard",
  "solarized-dark-higher-contrast",
]);

export type Theme = { title: string; raw: string; date: string };
export type Row = {
  id: string;
  slug: string;
  title: string;
  is_seed: boolean;
  raw_config: string;
  upstream_added_at: string | null;
};

function themeFields(title: string, raw: string) {
  const { config, errors } = parseGhosttyConfig(raw);
  if (!raw || errors.length > 3) throw new Error(`Invalid theme: ${title}`);

  return {
    raw_config: raw,
    background: config.background,
    foreground: config.foreground,
    cursor_color: config.cursorColor ?? null,
    cursor_text: config.cursorText ?? null,
    selection_bg: config.selectionBg ?? null,
    selection_fg: config.selectionFg ?? null,
    palette: config.palette,
    font_family: config.fontFamily ?? null,
    font_size: config.fontSize ?? null,
    cursor_style: config.cursorStyle || "block",
    bg_opacity: config.bgOpacity ?? 1,
    is_dark: config.isDark,
    tags: autoTag(title, config),
  };
}

function reserveSlug(title: string, used: Set<string>) {
  const base = generateSlug(title) || "theme";
  let slug = base;
  for (let n = 1; used.has(slug); n++) slug = `${base}-${n}`;
  used.add(slug);
  return slug;
}

export function planSync(themes: Theme[], rows: Row[]) {
  const used = new Set(rows.map((row) => row.slug));
  const seeds = new Map<string, Row>();
  for (const row of rows) {
    if (!row.is_seed) continue;
    if (seeds.has(row.title)) throw new Error(`Duplicate seed: ${row.title}`);
    seeds.set(row.title, row);
  }

  const seen = new Set<string>();
  const inserts = [];
  const updates = [];
  for (const theme of themes) {
    const title = theme.title.trim();
    if (!title || seen.has(title)) throw new Error(`Invalid or duplicate theme: ${title}`);
    seen.add(title);
    const raw = cleanRawConfig(theme.raw);
    const date = theme.date;
    if (!Number.isFinite(Date.parse(date))) throw new Error(`Invalid date: ${title}`);

    const row = seeds.get(title);
    if (row) {
      const changed = row.raw_config !== raw;
      if (!changed && Date.parse(row.upstream_added_at ?? "") === Date.parse(date)) continue;
      updates.push({
        id: row.id,
        patch: {
          upstream_added_at: date,
          ...(changed ? themeFields(title, raw) : {}),
        },
      });
      continue;
    }

    const slug = reserveSlug(title, used);
    inserts.push({
      title, slug, upstream_added_at: date,
      ...themeFields(title, raw),
      source_url: "https://github.com/mbadolato/iTerm2-Color-Schemes",
      author_name: "iTerm2-Color-Schemes",
      is_featured: FEATURED_SLUGS.has(slug),
      is_seed: true,
    });
  }
  return { inserts, updates };
}
