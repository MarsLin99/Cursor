export interface NavGrid {
  cell: number
  ox: number
  oz: number
  w: number
  h: number
  blocked: Uint8Array
}

export function decodeNav(nav: { cell: number; ox: number; oz: number; w: number; h: number; bits: string }): NavGrid {
  const bin = atob(nav.bits)
  const blocked = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) blocked[i] = bin.charCodeAt(i)
  return { cell: nav.cell, ox: nav.ox, oz: nav.oz, w: nav.w, h: nav.h, blocked }
}

export function makeOpenNav(w: number, h: number, cell = 2.6, ox = 0, oz = 0): NavGrid {
  return { cell, ox, oz, w, h, blocked: new Uint8Array(w * h) }
}

function idx(nav: NavGrid, i: number, j: number): number {
  return j * nav.w + i
}

export function inBounds(nav: NavGrid, i: number, j: number): boolean {
  return i >= 0 && j >= 0 && i < nav.w && j < nav.h
}

export function blockedCell(nav: NavGrid, i: number, j: number): boolean {
  if (!inBounds(nav, i, j)) return true
  return nav.blocked[idx(nav, i, j)] === 1
}

export function cellOf(nav: NavGrid, x: number, z: number): { i: number; j: number } {
  return { i: Math.floor((x - nav.ox) / nav.cell), j: Math.floor((z - nav.oz) / nav.cell) }
}

export function cellCenter(nav: NavGrid, i: number, j: number): { x: number; z: number } {
  return { x: nav.ox + (i + 0.5) * nav.cell, z: nav.oz + (j + 0.5) * nav.cell }
}

export function blockedAt(nav: NavGrid, x: number, z: number): boolean {
  const { i, j } = cellOf(nav, x, z)
  return blockedCell(nav, i, j)
}

export function circleBlocked(nav: NavGrid, x: number, z: number, r: number): boolean {
  if (blockedAt(nav, x, z)) return true
  if (r <= 0) return false
  return blockedAt(nav, x + r, z) || blockedAt(nav, x - r, z) || blockedAt(nav, x, z + r) || blockedAt(nav, x, z - r)
}

export function nearestFree(nav: NavGrid, x: number, z: number, maxCells = 8): { x: number; z: number } | null {
  const { i: i0, j: j0 } = cellOf(nav, x, z)
  if (!blockedCell(nav, i0, j0)) return cellCenter(nav, i0, j0)
  for (let r = 1; r <= maxCells; r++) {
    for (let dj = -r; dj <= r; dj++) {
      for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue
        if (!blockedCell(nav, i0 + di, j0 + dj)) return cellCenter(nav, i0 + di, j0 + dj)
      }
    }
  }
  return null
}

export function lineFree(nav: NavGrid, x0: number, z0: number, x1: number, z1: number, radius = 0): boolean {
  const dist = Math.hypot(x1 - x0, z1 - z0)
  const stepSize = radius > 0 ? Math.min(nav.cell * 0.3, radius * 0.9) : nav.cell * 0.45
  const steps = Math.max(1, Math.ceil(dist / Math.max(0.25, stepSize)))
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const x = x0 + (x1 - x0) * t
    const z = z0 + (z1 - z0) * t
    if (radius > 0 ? circleBlocked(nav, x, z, radius) : blockedAt(nav, x, z)) return false
  }
  return true
}

function heapPush(heap: number[], f: Float32Array, k: number) {
  heap.push(k)
  let i = heap.length - 1
  while (i > 0) {
    const p = (i - 1) >> 1
    if (f[heap[p]] <= f[heap[i]]) break
    const tmp = heap[p]
    heap[p] = heap[i]
    heap[i] = tmp
    i = p
  }
}

function heapPop(heap: number[], f: Float32Array): number {
  const top = heap[0]
  const last = heap.pop()
  if (heap.length > 0 && last !== undefined) {
    heap[0] = last
    let i = 0
    for (;;) {
      const l = i * 2 + 1
      const r = l + 1
      let s = i
      if (l < heap.length && f[heap[l]] < f[heap[s]]) s = l
      if (r < heap.length && f[heap[r]] < f[heap[s]]) s = r
      if (s === i) break
      const tmp = heap[s]
      heap[s] = heap[i]
      heap[i] = tmp
      i = s
    }
  }
  return top
}

function simplify(pts: { x: number; z: number }[]): { x: number; z: number }[] {
  if (pts.length <= 2) return pts
  const out = [pts[0]]
  for (let i = 1; i < pts.length - 1; i++) {
    const a = out[out.length - 1]
    const b = pts[i]
    const c = pts[i + 1]
    const cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x)
    if (Math.abs(cross) > 0.35) out.push(b)
  }
  out.push(pts[pts.length - 1])
  return out
}

function smoothPath(nav: NavGrid, pts: { x: number; z: number }[]): { x: number; z: number }[] {
  if (pts.length <= 2) return pts
  // String-pulling 視線拉直：消除網格階梯感，讓 NPC 以任意連續角度順暢直行與過彎
  const out: { x: number; z: number }[] = [pts[0]]
  let cur = 0
  while (cur < pts.length - 1) {
    let next = cur + 1
    for (let probe = pts.length - 1; probe > cur + 1; probe--) {
      if (lineFree(nav, pts[cur].x, pts[cur].z, pts[probe].x, pts[probe].z, 0.44)) {
        next = probe
        break
      }
    }
    out.push(pts[next])
    cur = next
  }
  return out
}

export function findPath(
  nav: NavGrid,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
): { x: number; z: number }[] | null {
  const start = nearestFree(nav, x0, z0, 7)
  const goal = nearestFree(nav, x1, z1, 9)
  if (!start || !goal) return null
  if (lineFree(nav, start.x, start.z, goal.x, goal.z, 0.42)) return [start, goal]
  const s = cellOf(nav, start.x, start.z)
  const g = cellOf(nav, goal.x, goal.z)
  if (s.i === g.i && s.j === g.j) return [goal]

  const size = nav.w * nav.h
  const gScore = new Float32Array(size)
  const fScore = new Float32Array(size)
  const came = new Int32Array(size)
  const closed = new Uint8Array(size)
  gScore.fill(1e15)
  fScore.fill(1e15)
  came.fill(-1)
  const sk = idx(nav, s.i, s.j)
  const gk = idx(nav, g.i, g.j)
  gScore[sk] = 0
  fScore[sk] = Math.hypot(g.i - s.i, g.j - s.j)
  const heap: number[] = []
  heapPush(heap, fScore, sk)

  const dirs: [number, number, number][] = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.414],
    [1, -1, 1.414],
    [-1, 1, 1.414],
    [-1, -1, 1.414],
  ]

  let guard = 0
  const limit = Math.min(size, 24000)
  while (heap.length && guard++ < limit) {
    const cur = heapPop(heap, fScore)
    if (closed[cur]) continue
    closed[cur] = 1
    if (cur === gk) {
      const pts: { x: number; z: number }[] = []
      let c = cur
      while (c !== -1) {
        const i = c % nav.w
        const j = (c - i) / nav.w
        pts.push(cellCenter(nav, i, j))
        c = came[c]
      }
      pts.reverse()
      return smoothPath(nav, simplify(pts))
    }
    const ci = cur % nav.w
    const cj = (cur - ci) / nav.w
    for (const [di, dj, cost] of dirs) {
      const ni = ci + di
      const nj = cj + dj
      if (blockedCell(nav, ni, nj)) continue
      if (di !== 0 && dj !== 0 && (blockedCell(nav, ci + di, cj) || blockedCell(nav, ci, cj + dj))) continue
      const nk = idx(nav, ni, nj)
      if (closed[nk]) continue
      const tentative = gScore[cur] + cost
      if (tentative < gScore[nk]) {
        came[nk] = cur
        gScore[nk] = tentative
        fScore[nk] = tentative + Math.hypot(g.i - ni, g.j - nj)
        heapPush(heap, fScore, nk)
      }
    }
  }
  return null
}

export function tryMove(
  nav: NavGrid,
  x: number,
  z: number,
  dx: number,
  dz: number,
  radius: number,
): { x: number; z: number } {
  if (!circleBlocked(nav, x + dx, z + dz, radius)) return { x: x + dx, z: z + dz }
  if (!circleBlocked(nav, x + dx, z, radius)) return { x: x + dx, z }
  if (!circleBlocked(nav, x, z + dz, radius)) return { x, z: z + dz }
  return { x, z }
}
