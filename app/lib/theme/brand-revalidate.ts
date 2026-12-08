/**
 * The root loader reads the brand colors once per page load. It reloads them only after a form
 * submission (such as the owner saving settings), not on every navigation.
 */
export function shouldRevalidateBrand(args: { formMethod: string | undefined; defaultShouldRevalidate: boolean }): boolean {
  return args.formMethod !== undefined && args.defaultShouldRevalidate;
}
