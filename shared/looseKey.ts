/** A name as lower-case letters and digits only, so spacing and punctuation don't count (CIV-5647: one copy for route and agency names). */
export const looseKey = (x: string): string => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
