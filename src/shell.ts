/** Quote one arbitrary string as a literal POSIX shell word. */
export function shellQuote(value: string): string {
  if (value.includes('\0')) throw new Error('shell arguments cannot contain NUL bytes')
  return `'${value.replaceAll("'", "'\\''")}'`
}
