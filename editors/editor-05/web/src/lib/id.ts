/** Short random name for a new item. */
export const newId = (prefix = ''): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return prefix + [...bytes].map((b) => (b % 36).toString(36)).join('');
};
