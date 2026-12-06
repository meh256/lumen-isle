// world/village/stock.js — what the Market Street shops sell and where it sits. Pure data (no imports):
// used by village/town.js (display tables + price tags) and by shops.js (the grabbable goods).
export const STOCK = {
  'shop-toys':    [{ id: 'ball', name: 'Bouncy Ball', price: 5, n: 2 }, { id: 'balloon', name: 'Balloon', price: 8, n: 2 }, { id: 'teddy', name: 'Teddy Bear', price: 15, n: 2 }],
  'shop-bakery':  [{ id: 'cookie', name: 'Cookie', price: 3, n: 3, edible: true }, { id: 'cupcake', name: 'Cupcake', price: 5, n: 2, edible: true }],
  'shop-sweets':  [{ id: 'lolly', name: 'Lollipop', price: 3, n: 2, edible: true }, { id: 'icecream', name: 'Ice Cream', price: 5, n: 3, edible: true }],
  'shop-flowers': [{ id: 'flower', name: 'Sunflower', price: 3, n: 2 }, { id: 'pot', name: 'Potted Tulip', price: 8, n: 2 }],
  'shop-books':   [{ id: 'book', name: 'Story Book', price: 5, n: 3 }, { id: 'lantern', name: 'Reading Lantern', price: 10, n: 1 }],
};
export const PRICES = [3, 5, 8, 10, 15];              // one price-tag cell per value in the sign atlas ('price3' …)
// The display table stands just inside each shop's front window. Shop-local metres (door side = +Z).
export const TABLE = { x: -1.15, z: 1.5, w: 2.0, d: 0.72, top: 0.78 };
// → [{ item, k, lx, lz }] one slot per copy, left to right along the table
export function slots(shopId) {
  const out = [], list = STOCK[shopId] || [];
  let total = 0; for (const it of list) total += it.n;
  const step = Math.min(0.34, (TABLE.w - 0.2) / Math.max(1, total)); let i = 0;
  for (const it of list) for (let k = 0; k < it.n; k++, i++) out.push({ item: it, k, lx: TABLE.x + (i - (total - 1) / 2) * step, lz: TABLE.z + 0.04 });
  return out;
}
