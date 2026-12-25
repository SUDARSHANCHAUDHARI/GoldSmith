import { describe, it, expect } from "vitest";
import { ConfigSchema } from "./schema.js";

const base = (over: Record<string, unknown> = {}) => ({
  devices: ["android-phone"],
  locales: ["en-US"],
  scenes: [{ kind: "screenshot", id: "home", flow: "home" }],
  ...over,
});

describe("ConfigSchema path-bearing fields", () => {
  it("accepts plain ids, locales and nested flow names", () => {
    const r = ConfigSchema.safeParse(
      base({
        locales: ["en-US", "zh-Hans", "pt_BR"],
        scenes: [
          { kind: "screenshot", id: "home.v2", flow: "onboarding/home" },
          { kind: "preview", id: "preview", segments: [{ id: "open", flow: "preview-01-open" }] },
        ],
      }),
    );
    expect(r.success).toBe(true);
  });

  it.each(["../../etc/x", "a/b", "a\\b", ".hidden", "..", "x..y", ""])(
    "rejects scene id %j",
    (id) => {
      const r = ConfigSchema.safeParse(base({ scenes: [{ kind: "screenshot", id, flow: "home" }] }));
      expect(r.success).toBe(false);
    },
  );

  it.each(["../en-US", "en/US", "e", "/tmp"])("rejects locale %j", (loc) => {
    expect(ConfigSchema.safeParse(base({ locales: [loc] })).success).toBe(false);
  });

  it.each(["../../evil", "/abs/flow", "a/../../b", "a\\b"])("rejects flow %j", (flow) => {
    const r = ConfigSchema.safeParse(base({ scenes: [{ kind: "screenshot", id: "home", flow }] }));
    expect(r.success).toBe(false);
  });

  it("rejects a traversing preview segment id", () => {
    const r = ConfigSchema.safeParse(
      base({
        scenes: [{ kind: "preview", id: "p", segments: [{ id: "../x", flow: "open" }] }],
      }),
    );
    expect(r.success).toBe(false);
  });
});
