/** Shows enough of an address for its owner to recognise it, without revealing it to someone who was forwarded a link. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1 || at === email.length - 1) return "•••";
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  return `${local.length > 1 ? local.charAt(0) : ""}•••@${domain}`;
}
