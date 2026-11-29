// world/village/colliders.js — tiny 2D (XZ) collision set: oriented boxes + circles. OWNER: village agent.
// resolve(pos, radius) pushes a circle at pos.{x,z} out of everything (mutates pos, returns true if it moved).
// No allocations in resolve()/hits().
export function createColliders() {
  const boxes = [], circles = [];

  function addBox(cx, cz, halfX, halfZ, yaw = 0, tag = '') {
    const b = { type: 'box', cx, cz, hx: halfX, hz: halfZ, c: Math.cos(yaw), s: Math.sin(yaw), br: Math.sqrt(halfX * halfX + halfZ * halfZ), yaw, tag };
    boxes.push(b); return b;
  }
  function addCircle(x, z, r, tag = '') { const c = { type: 'circle', x, z, r, tag }; circles.push(c); return c; }
  function remove(h) {
    const list = h?.type === 'box' ? boxes : circles, i = list.indexOf(h);
    if (i >= 0) list.splice(i, 1);
    return i >= 0;
  }

  function resolve(pos, radius = 0.3) {
    let moved = false;
    for (let pass = 0; pass < 2; pass++) {
      let any = false;
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i], dx = pos.x - b.cx, dz = pos.z - b.cz, reach = b.br + radius;
        if (dx * dx + dz * dz > reach * reach) continue;
        let lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
        const qx = lx < -b.hx ? -b.hx : lx > b.hx ? b.hx : lx, qz = lz < -b.hz ? -b.hz : lz > b.hz ? b.hz : lz;
        const ex = lx - qx, ez = lz - qz, d2 = ex * ex + ez * ez;
        if (d2 >= radius * radius) continue;
        if (d2 > 1e-10) { const d = Math.sqrt(d2), k = (radius - d) / d; lx += ex * k; lz += ez * k; }
        else {   // centre is inside the box: leave through the nearest face
          const px = b.hx - Math.abs(lx), pz = b.hz - Math.abs(lz);
          if (px < pz) lx = (lx < 0 ? -1 : 1) * (b.hx + radius); else lz = (lz < 0 ? -1 : 1) * (b.hz + radius);
        }
        pos.x = b.cx + lx * b.c + lz * b.s; pos.z = b.cz - lx * b.s + lz * b.c;
        any = true;
      }
      for (let i = 0; i < circles.length; i++) {
        const c = circles[i], dx = pos.x - c.x, dz = pos.z - c.z, rr = c.r + radius, d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr) continue;
        if (d2 > 1e-10) { const d = Math.sqrt(d2); pos.x = c.x + (dx / d) * rr; pos.z = c.z + (dz / d) * rr; }
        else pos.x = c.x + rr;
        any = true;
      }
      if (!any) break;
      moved = true;
    }
    return moved;
  }

  function hits(x, z, radius = 0) {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i], dx = x - b.cx, dz = z - b.cz, reach = b.br + radius;
      if (dx * dx + dz * dz > reach * reach) continue;
      const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
      const ex = Math.max(Math.abs(lx) - b.hx, 0), ez = Math.max(Math.abs(lz) - b.hz, 0);
      if (ex * ex + ez * ez < radius * radius || (ex === 0 && ez === 0)) return true;
    }
    for (let i = 0; i < circles.length; i++) {
      const c = circles[i], dx = x - c.x, dz = z - c.z, rr = c.r + radius;
      if (dx * dx + dz * dz < rr * rr) return true;
    }
    return false;
  }

  return { addBox, addCircle, remove, resolve, hits, boxes, circles };
}
