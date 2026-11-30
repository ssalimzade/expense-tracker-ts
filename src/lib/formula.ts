/**
 * A typed sum like "600-15.5+99" or "(1200+80)/2": + − × ÷, brackets and
 * decimals, nothing else. Returns null for anything that isn't one.
 * Parsed by hand — never `eval`.
 */
export function evaluate(input: string): number | null {
  const src = input.replace(/[£,\s]/g, "").replace(/[−–]/g, "-").replace(/×/g, "*").replace(/÷/g, "/");
  if (!src || !/^[0-9.+\-*/()]+$/.test(src)) return null;
  let i = 0;
  const peek = () => src[i];

  function number(): number | null {
    const m = /^\d*\.?\d+|^\d+\.?/.exec(src.slice(i));
    if (!m) return null;
    i += m[0].length;
    return Number(m[0]);
  }
  function factor(): number | null {
    if (peek() === "-") {
      i++;
      const v = factor();
      return v == null ? null : -v;
    }
    if (peek() === "+") {
      i++;
      return factor();
    }
    if (peek() === "(") {
      i++;
      const v = sum();
      if (v == null || peek() !== ")") return null;
      i++;
      return v;
    }
    return number();
  }
  function product(): number | null {
    let v = factor();
    while (v != null && (peek() === "*" || peek() === "/")) {
      const op = src[i++];
      const r = factor();
      if (r == null) return null;
      v = op === "*" ? v * r : v / r;
    }
    return v;
  }
  function sum(): number | null {
    let v = product();
    while (v != null && (peek() === "+" || peek() === "-")) {
      const op = src[i++];
      const r = product();
      if (r == null) return null;
      v = op === "+" ? v + r : v - r;
    }
    return v;
  }

  const v = sum();
  return v != null && i === src.length && Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
}

/** True when the text is a sum, not just one number ("600-15.5+99", not "684"). */
export const isSum = (input: string) => /\d\s*[+\-*/×÷−–]|[()]/.test(input.trim().replace(/^[−–-]/, ""));

/** "600-15.5+99" → "600 − 15.5 + 99", for showing. */
export const pretty = (input: string) =>
  input
    .replace(/\s+/g, "")
    .replace(/(?<=[\d)])([+\-*/×÷−–])/g, (_, op: string) => ` ${({ "-": "−", "–": "−", "*": "×", "/": "÷" } as Record<string, string>)[op] ?? op} `);
