const NAMED: { [character: string]: string } = {
  "\t": "\\t",
  "\n": "\\n",
  "\f": "\\f",
  "\r": "\\r",
};

/**
 * A schema's `pattern` as text to print. Characters that do not show, or that
 * would break a line, are written as escapes; a plain space stays as it is.
 * Both escapes match the same character in a JavaScript regular expression.
 */
export function patternText(pattern: string): string {
  return pattern.replace(/[^\S ]|\p{C}/gu, (character) => {
    if (NAMED[character]) return NAMED[character];
    const hex = character.codePointAt(0)!.toString(16);
    return hex.length > 4 ? `\\u{${hex}}` : `\\u${hex.padStart(4, "0")}`;
  });
}
