import { describe, it, expect } from "vitest";
import { wrapLines } from "./wrap.js";

// Fake metric: every character is 10px wide.
const measure = (s: string) => s.length * 10;

describe("wrapLines", () => {
  it("keeps short text on one line", () => {
    expect(wrapLines("hello world", 1000, measure)).toEqual(["hello world"]);
  });
  it("wraps when a line would exceed maxWidth", () => {
    // "one two" = 7 chars = 70px fits in 80; adding " six" would exceed.
    expect(wrapLines("one two six", 80, measure)).toEqual(["one two", "six"]);
  });
  it("keeps an over-long single word on its own line", () => {
    expect(wrapLines("supercalifragilistic", 50, measure)).toEqual(["supercalifragilistic"]);
  });
  it("returns an empty array for blank text", () => {
    expect(wrapLines("   ", 100, measure)).toEqual([]);
  });
  it("collapses whitespace between words", () => {
    expect(wrapLines("a   b", 1000, measure)).toEqual(["a b"]);
  });
});
