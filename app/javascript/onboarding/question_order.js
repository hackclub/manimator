// The order the idea-step deals its proof questions in: shuffled, but spread by area so any four in a row come from
// different areas when they can. Each round it takes one from each of the four largest remaining area-piles, so a
// crowded area doesn't clump at the front. Pure (bar the initial shuffle), so it's unit-tested on its own.
export function spread(questions) {
  const piles = new Map(), order = []
  for (const q of [...questions].sort(() => Math.random() - .5)) piles.set(q.area, [...(piles.get(q.area) ?? []), q])
  while (piles.size) {
    for (const area of [...piles.keys()].sort((a, b) => piles.get(b).length - piles.get(a).length).slice(0, 4)) {
      order.push(piles.get(area).pop())
      if (!piles.get(area).length) piles.delete(area)
    }
  }
  return order
}
