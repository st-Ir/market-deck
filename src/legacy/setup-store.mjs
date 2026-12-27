export function mergeSetup(items, previous, next) {
  const current = items.find(item => item.id === next.id);
  if (JSON.stringify(current ?? null) !== JSON.stringify(previous)) {
    throw new Error('conflict');
  }
  return current ? items.map(item => item.id === next.id ? next : item) : [...items, next];
}
