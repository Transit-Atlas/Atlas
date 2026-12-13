/** The value after a command-line flag (`--out file` gives `file`), or undefined when the flag is missing or last. */
export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
