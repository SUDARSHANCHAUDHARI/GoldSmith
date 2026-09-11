import { describe, it, expect } from "vitest";
import { scaffoldFiles, writeScaffold, type ScaffoldFile } from "./init.js";

describe("scaffoldFiles", () => {
  it("produces a config and a home flow", () => {
    const files = scaffoldFiles();
    const paths = files.map((f) => f.relPath);
    expect(paths).toContain("goldsmith.config.yaml");
    expect(paths.some((p) => p.endsWith("home.yaml"))).toBe(true);
  });
  it("substitutes the given app id into config and flow", () => {
    const files = scaffoldFiles({ appId: "com.acme.app" });
    for (const f of files) expect(f.content).toContain("com.acme.app");
  });
  it("uses the given android app path", () => {
    const files = scaffoldFiles({ androidAppPath: "/x/my.apk" });
    const cfg = files.find((f) => f.relPath === "goldsmith.config.yaml")!;
    expect(cfg.content).toContain("/x/my.apk");
  });
  it("falls back to placeholders when nothing is given", () => {
    const cfg = scaffoldFiles().find((f) => f.relPath === "goldsmith.config.yaml")!;
    expect(cfg.content).toContain("com.example.app");
  });
});

describe("writeScaffold", () => {
  const files: ScaffoldFile[] = [
    { relPath: "goldsmith.config.yaml", content: "a" },
    { relPath: ".maestro/flows/home.yaml", content: "b" },
  ];

  it("writes all files into fresh dir", () => {
    const writes: string[] = [];
    const res = writeScaffold("/proj", files, false, {
      exists: () => false,
      write: (p) => writes.push(p),
    });
    expect(res.written).toHaveLength(2);
    expect(res.skipped).toHaveLength(0);
    expect(writes).toHaveLength(2);
  });

  it("skips existing files unless force", () => {
    const writes: string[] = [];
    const res = writeScaffold("/proj", files, false, {
      exists: (p) => p.endsWith("goldsmith.config.yaml"),
      write: (p) => writes.push(p),
    });
    expect(res.skipped.some((p) => p.endsWith("goldsmith.config.yaml"))).toBe(true);
    expect(res.written.some((p) => p.endsWith("home.yaml"))).toBe(true);
    expect(writes).toHaveLength(1);
  });

  it("overwrites existing files with force", () => {
    const res = writeScaffold("/proj", files, true, { exists: () => true, write: () => {} });
    expect(res.written).toHaveLength(2);
    expect(res.skipped).toHaveLength(0);
  });
});
