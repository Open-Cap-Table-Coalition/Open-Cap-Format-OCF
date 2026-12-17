import { patternText } from "./PatternText";

const char = (code: number) => String.fromCodePoint(code);
const escape = (hex: string) => "\\" + "u" + hex;

describe("patternText", () => {
  it("leaves a pattern that already shows as it is", () => {
    for (const pattern of ["^[A-Z]{2}$", "^\\d+ \\S|é$"])
      expect(patternText(pattern)).toBe(pattern);
  });

  it("escapes line breaks, invisible spaces and control characters", () => {
    const codes = [0x0b, 0xa0, 0x2028, 0xfeff, 0xe0001];
    const pattern = `[^\t\n\f\r ${codes.map(char).join("")}]`;
    const text = patternText(pattern);
    expect(text).toBe(
      "[^\\t\\n\\f\\r " +
        ["000b", "00a0", "2028", "feff", "{e0001}"].map(escape).join("") +
        "]"
    );
    for (const character of ["\n", " ", "x", ...codes.map(char)])
      expect(new RegExp(text, "u").test(character)).toBe(
        new RegExp(pattern, "u").test(character)
      );
  });
});
