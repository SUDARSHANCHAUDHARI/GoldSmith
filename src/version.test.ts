import { describe, it, expect } from "vitest";
import { PACKAGE_VERSION, NODE_MIN } from "./version.js";

describe("version", () => {
  it("exposes the package version as a dotted string", () => {
    expect(PACKAGE_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });
  it("declares the node floor", () => {
    expect(NODE_MIN).toBe("20.12.0");
  });
});
