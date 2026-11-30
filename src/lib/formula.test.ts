import { describe, expect, it } from "vitest";
import { evaluate, isSum, pretty } from "./formula";

describe("evaluate", () => {
  it("works out sums", () => {
    expect(evaluate("600-15.5+99")).toBe(683.5);
    expect(evaluate("(1200+80)/2")).toBe(640);
    expect(evaluate("2*3+4")).toBe(10);
    expect(evaluate("-50+20")).toBe(-30);
    expect(evaluate("£1,200 − 200")).toBe(1000);
    expect(evaluate("684")).toBe(684);
  });

  it("rejects anything else", () => {
    expect(evaluate("")).toBeNull();
    expect(evaluate("600-")).toBeNull();
    expect(evaluate("(1+2")).toBeNull();
    expect(evaluate("alert(1)")).toBeNull();
    expect(evaluate("1/0")).toBeNull();
  });
});

describe("isSum / pretty", () => {
  it("tells a sum from a number", () => {
    expect(isSum("600-15.5+99")).toBe(true);
    expect(isSum("684")).toBe(false);
    expect(isSum("-684")).toBe(false);
  });
  it("spaces a sum out", () => {
    expect(pretty("600-15.5+99")).toBe("600 − 15.5 + 99");
    expect(pretty("-50*2")).toBe("-50 × 2");
  });
});
