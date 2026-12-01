// The unread and draft numbers beside the suite's sidebars' rows (Home's app rows and menus, Mail's folders). Past a few
// hundred the exact figure says nothing more than "a lot", so it stops at `500+`, and the width it would have taken goes to
// the label beside it (an account's address, a folder's name).

/** Above this, a count reads `500+`. */
export const COUNT_CAP = 500;

/** `n` as a row shows it: the number up to {@link COUNT_CAP}, then `500+`. */
export function countLabel(n: number): string {
  return n > COUNT_CAP ? `${COUNT_CAP}+` : String(n);
}
