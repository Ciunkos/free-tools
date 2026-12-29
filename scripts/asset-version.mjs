// Preserve cache URLs on content-only rebuilds, including across UTC midnight.
export function assetVersion(hash, previous, date) {
  return /^\d{4}-\d{2}-\d{2}-[0-9a-f]{7}$/.test(previous) && previous.endsWith('-' + hash)
    ? previous : date + '-' + hash;
}
