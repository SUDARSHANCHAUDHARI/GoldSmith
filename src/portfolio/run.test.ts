import { describe, it, expect } from "vitest";
import { runPortfolio } from "./run.js";
import type { PortfolioApp } from "./manifest.js";

const apps: PortfolioApp[] = [
  { name: "A", config: "/a.yaml" },
  { name: "B", config: "/b.yaml" },
  { name: "C", config: "/c.yaml" },
];

describe("runPortfolio", () => {
  it("runs every app and aggregates ok when all pass", async () => {
    const r = await runPortfolio(apps, async () => true);
    expect(r.ok).toBe(true);
    expect(r.results).toHaveLength(3);
  });
  it("continues past a throwing app and records the failure", async () => {
    const r = await runPortfolio(apps, async (a) => {
      if (a.name === "B") throw new Error("boom");
      return true;
    });
    expect(r.ok).toBe(false);
    expect(r.results.find((x) => x.name === "B")?.error).toMatch(/boom/);
    expect(r.results.filter((x) => x.ok)).toHaveLength(2);
  });
  it("marks an app failed when the runner returns false", async () => {
    const r = await runPortfolio(apps, async (a) => a.name !== "C");
    expect(r.results.find((x) => x.name === "C")?.ok).toBe(false);
    expect(r.ok).toBe(false);
  });
});
