/** CIV-5341: the one regex-escape: every character with a meaning in a pattern gets a backslash (a hyphen is left alone, as in a class-free pattern). */
export const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
