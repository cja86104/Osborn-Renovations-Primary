/** Up to two capital initials (first and last word) for an account circle; "?" when there is no name. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter((w) => w !== "");
  const first = words[0];
  if (first === undefined) return "?";
  const last = words.length > 1 ? words[words.length - 1] : undefined;
  const letter = (word: string) => (Array.from(word)[0] ?? "").toLocaleUpperCase("en-US");
  return `${letter(first)}${last === undefined ? "" : letter(last)}`;
}
