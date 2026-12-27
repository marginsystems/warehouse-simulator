// Touch decides, never memory or screen size: a computer always gets the full files and picture.
export const phone=!!globalThis.matchMedia?.('(pointer: coarse)').matches;
