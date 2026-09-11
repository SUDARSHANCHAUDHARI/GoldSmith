import { describe, it, expect } from "vitest";
import { parsePortfolio } from "./manifest.js";

const mpath = "/repos/goldsmith.portfolio.yaml";

describe("parsePortfolio", () => {
  it("resolves config paths against the manifest dir and keeps names", () => {
    const apps = parsePortfolio(
      "apps:\n  - name: Water\n    config: ../Water/goldsmith.config.yaml\n",
      mpath,
    );
    expect(apps).toEqual([{ name: "Water", config: "/Water/goldsmith.config.yaml" }]);
  });
  it("derives the name from the config's parent dir when omitted", () => {
    const apps = parsePortfolio("apps:\n  - config: ./HydraTrack/goldsmith.config.yaml\n", mpath);
    expect(apps[0].name).toBe("HydraTrack");
  });
  it("rejects an empty apps list", () => {
    expect(() => parsePortfolio("apps: []\n", mpath)).toThrow(/apps/i);
  });
  it("rejects invalid YAML", () => {
    expect(() => parsePortfolio(":\n  bad", mpath)).toThrow();
  });
});
