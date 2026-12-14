import { describe, expect, it } from "vitest";
import { planSync } from "../scripts/theme-sync";

const dark = "background = #1e1e2e\nforeground = #cdd6f4\npalette = 0=#45475a\n";
const light = "background = #fafafa\nforeground = #242424\npalette = 0=#232323\n";
const theme = { title: "Winter+", raw: dark, date: "2026-12-14T08:00:00Z" };
const seed = {
  id: "a92adcd8-cc9b-4b6d-acbb-7de994f4dc88",
  slug: "winter-plus",
  title: theme.title,
  is_seed: true,
  raw_config: dark,
  upstream_added_at: "2026-12-14T08:00:00+00:00",
};
const upload = {
  ...seed,
  id: "7ffa0cc4-9cae-4eef-8ccb-7000adac447a",
  is_seed: false,
  upstream_added_at: null,
};

describe("planSync", () => {
  it("matches existing rows and inserts missing themes beyond the first 1,000", () => {
    const themes = Array.from({ length: 1251 }, (_, i) => ({
      ...theme, title: `Winter ${i}`,
    }));
    const rows = themes.slice(0, 1001).map(({ title }, i) => ({
      ...seed, title, id: String(i), slug: `winter-${i}`,
    }));
    const { inserts, updates } = planSync(themes, rows);
    expect(updates).toEqual([]);
    expect(inserts).toHaveLength(250);
    expect(new Set(inserts.map((row) => row.title))).toEqual(
      new Set(themes.slice(1001).map((item) => item.title)),
    );
  });

  it("reserves both community slugs and slugs allocated earlier in the batch", () => {
    const { inserts, updates } = planSync([theme, { ...theme, title: "Winter Plus" }], [upload]);
    expect(updates).toEqual([]);
    expect(inserts).toHaveLength(2);
    expect(inserts.every((row) => row.is_seed)).toBe(true);
    expect(new Set([upload.slug, ...inserts.map((row) => row.slug)]).size).toBe(3);
  });

  it("refreshes only the seed's content and parsed fields even when the date is unchanged", () => {
    const { inserts, updates } = planSync(
      [{ ...theme, raw: `# Winter light\n${light}` }],
      [upload, { ...seed, slug: "winter-plus-1" }],
    );
    expect(inserts).toEqual([]);
    expect(updates).toHaveLength(1);
    expect(updates[0].id).toBe(seed.id);
    expect(updates[0].patch).toMatchObject({
      raw_config: light,
      background: "#fafafa",
      foreground: "#242424",
      is_dark: false,
    });
    for (const key of [
      "id", "slug", "title", "is_seed", "is_featured", "created_at",
      "vote_count", "view_count", "download_count",
    ]) {
      expect(updates[0].patch).not.toHaveProperty(key);
    }
  });

  it("ignores equivalent timestamp formats and preserves seeds removed upstream", () => {
    const removed = { ...seed, id: "removed", title: "Zenbones Light", slug: "zenbones-light" };
    expect(planSync([theme], [seed, removed])).toEqual({ inserts: [], updates: [] });
  });

  it("refreshes the upstream date when only the commit time changed", () => {
    const { updates } = planSync([theme], [{ ...seed, upstream_added_at: null }]);
    expect(updates).toEqual([{ id: seed.id, patch: { upstream_added_at: theme.date } }]);
  });

  it("rejects ambiguous seeded titles", () => {
    expect(() => planSync([theme], [seed, { ...seed, id: "other", slug: "other" }])).toThrow();
  });

  it("rejects duplicate upstream titles", () => {
    expect(() => planSync([theme, { ...theme, raw: light }], [])).toThrow();
  });
});
