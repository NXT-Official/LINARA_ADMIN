import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { SAMPLE_CATALOG, FEATURES, LIMIT_LABEL } from "@/features/plans/plans.sample";
import { en as EN } from "@/lib/i18n/messages/en";

import {
  AI_FEATURE_LABEL,
  AUDIT_ACTION_LABEL,
  HELPER_STATUS_LABEL,
  PAYOUT_PROBLEM_LABEL,
  USER_KIND_LABEL,
} from "./labels";

/**
 * The customer-facing vocabulary (spec D51): plans Free / Pro / Premium (never
 * Normal), "member" (never helper or kasambahay), Main manager and Remote
 * manager (never primary manager or remote admin), "household" (never
 * family), "Quick requests" (never Quick Utos), "Extra member".
 *
 * Internal keys never change (`normal`, `helper`, `kasambahay`,
 * `remote_admin`, `primary_manager`, `quick_utos`, `extra_kasambahay`), so
 * only text a person reads is scanned: the label constants, the sample
 * catalogue, the English strings, and every string literal or piece of JSX
 * text in the source that has a space in it or starts with a capital.
 *
 * "Admin" is not banned here: in this console it is a staff role and the
 * console's own admin area, not a household role.
 */

type Rule = { name: string; re: RegExp };

const BANNED: Rule[] = [
  { name: "helper", re: /\bhelpers?\b/i },
  { name: "kasambahay", re: /\bkasambahays?\b/i },
  { name: "remote admin", re: /\bremote[ -]admins?\b/i },
  { name: "primary manager", re: /\bprimary[ -]managers?\b/i },
  { name: "quick utos", re: /\bquick[ -]utos\b|\butos\b/i },
  { name: "Normal", re: /\bNormal\b/ },
  { name: "family", re: /\bfamil(y|ies)\b/i },
];

/** The name of the law stays wherever it appears (RA 10361); `font-family` is CSS in the emails. */
function scrub(text: string): string {
  return text
    .replace(/Batas Kasambahay/g, "")
    .replace(/RA 10361/g, "")
    .replace(/font-family/g, "");
}

function offences(text: string, allowed: string[] = []): string[] {
  const clean = scrub(text);
  return BANNED.filter((r) => r.re.test(clean) && !allowed.includes(r.name)).map((r) => r.name);
}

describe("label constants use the product's words", () => {
  const sources: Record<string, Record<string, string>> = {
    USER_KIND_LABEL,
    HELPER_STATUS_LABEL,
    PAYOUT_PROBLEM_LABEL,
    AI_FEATURE_LABEL,
    AUDIT_ACTION_LABEL,
    LIMIT_LABEL: Object.fromEntries(
      Object.entries(LIMIT_LABEL).flatMap(([k, v]) => [
        [`${k}.one`, v.one],
        [`${k}.many`, v.many],
        [`${k}.field`, v.field],
      ]),
    ),
    FEATURES: Object.fromEntries(
      FEATURES.flatMap((f) => [
        [`${f.key}.name`, f.name],
        [`${f.key}.description`, f.description],
        [`${f.key}.everyPlan`, f.everyPlan ?? ""],
      ]),
    ),
    SAMPLE_CATALOG: Object.fromEntries([
      ...SAMPLE_CATALOG.plans.flatMap((p) => [
        [`plan.${p.id}.name`, p.content.name],
        [`plan.${p.id}.description`, p.content.description],
      ]),
      ...SAMPLE_CATALOG.addons.map((a) => [`addon.${a.id}.name`, a.name]),
      ...SAMPLE_CATALOG.switches.flatMap((s) => [
        [`switch.${s.key}.name`, s.name],
        [`switch.${s.key}.description`, s.description],
      ]),
    ]),
    EN,
  };

  it("scans real content, not an empty import", () => {
    expect(Object.keys(USER_KIND_LABEL)).toHaveLength(4);
    expect(SAMPLE_CATALOG.plans).toHaveLength(3);
    expect(Object.keys(EN).length).toBeGreaterThan(50);
  });

  it("shows the customer words for the roles, plans and the add-on", () => {
    expect(USER_KIND_LABEL.primary_manager).toBe("Main manager");
    expect(USER_KIND_LABEL.remote_admin).toBe("Remote manager");
    expect(USER_KIND_LABEL.helper).toBe("Member");
    expect(SAMPLE_CATALOG.plans.map((p) => p.content.name)).toEqual(["Free", "Pro", "Premium"]);
    expect(SAMPLE_CATALOG.addons.find((a) => a.id === "extra_kasambahay")?.name).toBe(
      "Extra member",
    );
    expect(AI_FEATURE_LABEL["route-utos"]).toBe("Quick requests");
  });

  it("keeps the internal keys unchanged", () => {
    expect(Object.keys(USER_KIND_LABEL).sort()).toEqual(
      ["co_manager", "helper", "primary_manager", "remote_admin"].sort(),
    );
    expect(SAMPLE_CATALOG.plans.map((p) => p.id)).toEqual(["free", "normal", "premium"]);
    expect(Object.keys(LIMIT_LABEL)).toContain("kasambahay");
    expect(FEATURES.map((f) => f.key)).toEqual(
      expect.arrayContaining(["quick_utos", "remote_admin"]),
    );
  });

  for (const [source, entries] of Object.entries(sources)) {
    it(`${source} has no old word`, () => {
      const bad = Object.entries(entries)
        .map(([key, text]) => ({ key, words: offences(text) }))
        .filter((x) => x.words.length > 0);
      expect(bad).toEqual([]);
    });
  }
});

/**
 * Legitimate uses of an old word in text a person reads, by file (relative to
 * src, forward slashes) and the exact literal. Each says why. Everything else
 * must be clean.
 */
const ALLOWED: { file: string; text: string; words: string[]; why: string }[] = [
  {
    file: "data/labels.ts",
    text: "Normal",
    words: ["Normal"],
    why: "ticket priority (low, normal, high), not a plan",
  },
  {
    file: "features/support/pages/tickets-page.tsx",
    text: "Normal",
    words: ["Normal"],
    why: "ticket priority, not a plan",
  },
];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

/** String literals and JSX text a person could read, without comments. */
function visibleText(source: string): string[] {
  const noComments = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
  const found: string[] = [];
  for (const m of noComments.matchAll(
    /"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g,
  )) {
    found.push(m[1] ?? m[2] ?? m[3] ?? "");
  }
  for (const m of noComments.matchAll(/>([^<>{}\n][^<>{}]*)</g)) found.push(m[1]);
  return found.map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
}

const SRC = path.resolve(import.meta.dirname, "..");
const FILES = walk(SRC).filter((f) => !/[\\/](lib[\\/]i18n[\\/]messages)[\\/](?!en\.ts)/.test(f));

describe("source text a person reads uses the product's words", () => {
  it("scans the whole source tree", () => {
    expect(FILES.length).toBeGreaterThan(100);
    expect(FILES.some((f) => f.endsWith("labels.ts"))).toBe(true);
  });

  it("has no old word in any string literal or JSX text", () => {
    const bad: string[] = [];
    for (const file of FILES) {
      const rel = path.relative(SRC, file).split(path.sep).join("/");
      for (const text of visibleText(readFileSync(file, "utf8"))) {
        // Lowercase one-word strings are keys (`"helper"`, `"remote_admin"`), not text.
        if (!/\s/.test(text) && !/^[A-Z]/.test(text)) continue;
        const allowed = ALLOWED.filter((a) => a.file === rel && a.text === text).flatMap(
          (a) => a.words,
        );
        const words = offences(text, allowed);
        if (words.length > 0) bad.push(`${rel}: "${text.slice(0, 80)}" (${words.join(", ")})`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("keeps every allow-list entry honest: the literal still exists where it says", () => {
    for (const a of ALLOWED) {
      const text = readFileSync(path.join(SRC, a.file), "utf8");
      expect(visibleText(text), `${a.file} (${a.why})`).toContain(a.text);
    }
  });

  it("would catch an old word (the scan can fail)", () => {
    expect(
      visibleText(`const x = "Primary manager"; <p>Ask the helper</p>`).flatMap((t) => offences(t)),
    ).toEqual(["primary manager", "helper"]);
    expect(offences("Under the Batas Kasambahay (RA 10361)")).toEqual([]);
    expect(offences("Quick Utos")).toEqual(["quick utos"]);
    expect(offences("Normal")).toEqual(["Normal"]);
  });
});
