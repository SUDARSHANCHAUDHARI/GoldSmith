import { describe, it, expect } from "vitest";
import { isDeniedPath, assertSafePath, SecretPathError, scanContent } from "./secret-guard.js";

describe("isDeniedPath", () => {
  it.each([
    "/app/release.keystore", "/app/app.jks", "/x/keystore.properties",
    "/x/signing.properties", "/x/local.properties", "/x/google-services.json",
    "/x/google-services-prod.json", "/x/.env", "/x/.env.production", "/x/server.pem",
    "/Users/me/.ssh/id_rsa", "/Users/me/.aws/credentials",
  ])("denies %s", (p) => expect(isDeniedPath(p)).toBe(true));

  it.each([
    "/x/app-release.apk", "/x/goldsmith.config.yaml", "/x/.env.example",
    "/x/bezel/pixel.png", "/x/flows/home.yaml",
  ])("allows %s", (p) => expect(isDeniedPath(p)).toBe(false));
});

describe("assertSafePath", () => {
  it("throws SecretPathError on a denied path", () => {
    expect(() => assertSafePath("/x/local.properties")).toThrow(SecretPathError);
  });
  it("is silent on a safe path", () => {
    expect(() => assertSafePath("/x/app-release.apk")).not.toThrow();
  });
});

describe("scanContent", () => {
  it("flags a PEM private key block", () => {
    const pem = "x\n-----BEGIN RSA PRIVATE " + "KEY-----\nabc";
    const f = scanContent(pem, "cfg");
    expect(f.length).toBeGreaterThan(0);
    expect(f[0].where).toBe("cfg");
  });
  it("flags an AWS access key id", () => {
    const key = "AKIA" + "IOSFODNN7EXAMPLE";
    expect(scanContent(`id=${key}`, "cfg").length).toBeGreaterThan(0);
  });
  it("passes clean content", () => {
    expect(scanContent("headline: Track your water", "cfg")).toEqual([]);
  });
});
