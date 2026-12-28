/**
 * CIV-7670: the stretches that stand for no card row, by name; the row that covers one is read on the main stretch. agency::route::direction::day|stops.
 * Only every other bus of Yuma's 5 serves stop 509. With that file's stops in order, 509 alone became the row's stretch on both days it runs, and the row lost
 * its other stops' "until 5:37 PM" and 509's own "1 trip from 7–8 AM". Also in scripts/audit/codeExceptions.ts.
 */
const NO_ROW: ReadonlySet<string> = new Set(['ycat::5::0::Weekday|509', 'ycat::5::0::Saturday|509']);

/** Whether an agency's stretch (its direction key and stops) stands for no row. */
export const stretchWithNoRow = (slug: string | undefined) => (key: string, stops: readonly string[]): boolean =>
  NO_ROW.has(`${slug}::${key}|${stops.join(',')}`);
