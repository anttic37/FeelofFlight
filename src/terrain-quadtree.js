/**
 * Pure terrain ownership and seam topology. No Three.js, workers, or height code.
 *
 * A resident tile is not necessarily visible. The visible leaves are a complete,
 * non-overlapping partition of four fixed roots. A replacement is committed only
 * when all replacement meshes are ready and the new partition remains 2:1 balanced.
 * Keep every returned wantedKey resident/requested; in particular, visible tiles
 * and their ancestors must not be evicted by the renderer.
 *
 * Coordinates are world X/Z. North is negative Z. Each level halves tile size;
 * the fixed 96-quad grid consequently has 5 m cells at depth five.
 */
export const ROOT_SIZE = 15360;
export const MAX_DEPTH = 5;
export const GRID_RES = 96;
export const EDGE_N = 1;
export const EDGE_E = 2;
export const EDGE_S = 4;
export const EDGE_W = 8;
export const EDGE_NAMES = ['north', 'east', 'south', 'west'];
export const EDGE_BITS = [EDGE_N, EDGE_E, EDGE_S, EDGE_W];

export function tileKey(depth, ix, iz) { return `${depth}/${ix}/${iz}`; }

export function makeTile(depth, ix, iz) {
  if (!Number.isInteger(depth) || depth < 0 || depth > MAX_DEPTH ||
      !Number.isInteger(ix) || !Number.isInteger(iz)) throw new Error('Invalid terrain tile coordinates');
  const size = ROOT_SIZE / 2 ** depth;
  return { key: tileKey(depth, ix, iz), depth, ix, iz, size, x0: ix * size, z0: iz * size };
}

export function tileFromKey(key) {
  const parts = String(key).split('/');
  if (parts.length !== 3) throw new Error(`Invalid terrain tile key: ${key}`);
  return makeTile(...parts.map(Number));
}

export function childrenOf(tile) {
  if (tile.depth >= MAX_DEPTH) return [];
  const d = tile.depth + 1, x = tile.ix * 2, z = tile.iz * 2;
  return [makeTile(d, x, z), makeTile(d, x + 1, z),
    makeTile(d, x, z + 1), makeTile(d, x + 1, z + 1)];
}

export function parentOf(tile) {
  return tile.depth ? makeTile(tile.depth - 1, Math.floor(tile.ix / 2), Math.floor(tile.iz / 2)) : null;
}

export const ROOT_TILES = Object.freeze([
  makeTile(0, -1, -1), makeTile(0, 0, -1), makeTile(0, -1, 0), makeTile(0, 0, 0),
].map(Object.freeze));

export function distanceToTile(x, z, tile) {
  const dx = Math.max(tile.x0 - x, 0, x - tile.x0 - tile.size);
  const dz = Math.max(tile.z0 - z, 0, z - tile.z0 - tile.size);
  return Math.hypot(dx, dz);
}

function intervalOverlap(a0, a1, b0, b1) { return Math.min(a1, b1) > Math.max(a0, b0); }

// Corner-only contact is not an edge neighbor.
function sharedEdge(a, b) {
  if (intervalOverlap(a.x0, a.x0 + a.size, b.x0, b.x0 + b.size)) {
    if (a.z0 === b.z0 + b.size) return [0, 2];
    if (a.z0 + a.size === b.z0) return [2, 0];
  }
  if (intervalOverlap(a.z0, a.z0 + a.size, b.z0, b.z0 + b.size)) {
    if (a.x0 + a.size === b.x0) return [1, 3];
    if (a.x0 === b.x0 + b.size) return [3, 1];
  }
  return null;
}

/** Map keyed by leaf key, containing four neighbor arrays and a coarserMask. */
export function neighborEdges(leaves) {
  const list = Array.from(leaves), result = new Map();
  for (const tile of list) result.set(tile.key, { north: [], east: [], south: [], west: [], coarserMask: 0 });
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j], edges = sharedEdge(a, b);
    if (!edges) continue;
    const ea = result.get(a.key), eb = result.get(b.key);
    ea[EDGE_NAMES[edges[0]]].push(b);
    eb[EDGE_NAMES[edges[1]]].push(a);
    if (b.depth < a.depth) ea.coarserMask |= EDGE_BITS[edges[0]];
    if (a.depth < b.depth) eb.coarserMask |= EDGE_BITS[edges[1]];
  }
  for (const entry of result.values()) for (let e = 0; e < 4; e++) {
    entry[EDGE_NAMES[e]].sort((a, b) => e % 2 ? a.z0 - b.z0 : a.x0 - b.x0);
  }
  return result;
}

function firstUnbalanced(leaves) {
  const list = Array.from(leaves);
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (Math.abs(a.depth - b.depth) > 1 && sharedEdge(a, b)) return a.depth < b.depth ? a : b;
  }
  return null;
}

function internalKeys(leaves) {
  const result = new Set();
  for (const leaf of leaves) for (let p = parentOf(leaf); p; p = parentOf(p)) result.add(p.key);
  return result;
}

function addAncestors(set, tile) {
  for (let p = tile; p; p = parentOf(p)) set.add(p.key);
}

/**
 * Terrain leaf controller.
 *
 * update({x,z}, readyKeys, {allowChanges=true, canMerge?, canSplit?}) returns:
 *   visibleLeaves: tiles with stitchMask (one bit per coarser adjacent edge)
 *   wantedKeys: Set of visible/ancestor/frontier keys to keep or request
 *   wantedTiles: matching metadata, ordered coarse first then by focus distance
 *   splits/merges: committed {parent,children} atomic transitions
 *   pendingSplits/pendingMerges: frontier transitions, each with ready/balanced
 *   targetLeaves, neighbors, coverageReady, missingVisibleKeys, stats
 *
 * canMerge lets a renderer complete reverse morphing before committing a merge.
 * allowChanges=false holds ownership while existing morphs run, without stopping
 * requests. A branch changes by at most one level per update, so each split has
 * an unambiguous previously-visible parent for its morph source.
 *
 * No partial root scene is exposed: coverageReady is false until all roots are
 * resident. Build roots before dismissing the loading screen. Once initialized,
 * missingVisibleKeys indicates a renderer eviction error, not permission to draw
 * a partial partition.
 */
export function createTerrainHierarchy({
  maxLeaves = 88,
  splitDistances = [23000, 11500, 6500, 3200, 1500],
  hysteresis = 1.18,
  selectionStep = 120,
  terrainBounds = { minX: -8000, maxX: 8000, minZ: -8000, maxZ: 8000 },
} = {}) {
  if (!Number.isInteger(maxLeaves) || maxLeaves < ROOT_TILES.length) throw new Error('maxLeaves must fit the four roots');
  if (splitDistances.length !== MAX_DEPTH || splitDistances.some(n => !(n > 0 && Number.isFinite(n)))) {
    throw new Error('Provide one positive finite split distance per refinable depth');
  }
  if (!(hysteresis >= 1 && Number.isFinite(hysteresis))) throw new Error('Invalid hierarchy hysteresis');
  if (!(selectionStep > 0 && Number.isFinite(selectionStep))) throw new Error('Invalid hierarchy selection step');
  const bounds = { ...terrainBounds };
  if (![bounds.minX, bounds.maxX, bounds.minZ, bounds.maxZ].every(Number.isFinite) ||
      bounds.minX >= bounds.maxX || bounds.minZ >= bounds.maxZ) throw new Error('Invalid terrain bounds');
  let visible = new Map(), target = new Map(ROOT_TILES.map(t => [t.key, t]));
  let targetInternal = new Set(), previousInternal = new Set();
  let lastFocusKey = '', initialized = false, revision = 0, selectionRevision = 0;

  function canRefine(tile) {
    return tile.depth < MAX_DEPTH &&
      tile.x0 < bounds.maxX && tile.x0 + tile.size > bounds.minX &&
      tile.z0 < bounds.maxZ && tile.z0 + tile.size > bounds.minZ;
  }

  function splitIn(map, tile) {
    map.delete(tile.key);
    for (const child of childrenOf(tile)) map.set(child.key, child);
  }

  // Trial-refine a target leaf and the coarser neighbors it requires. A whole
  // trial is rejected if balancing would exceed either the budget or footprint.
  function balancedTrial(map, tile) {
    const trial = new Map(map);
    splitIn(trial, tile);
    while (trial.size <= maxLeaves) {
      const coarse = firstUnbalanced(trial.values());
      if (!coarse) return trial;
      if (!canRefine(coarse)) return null;
      splitIn(trial, coarse);
    }
    return null;
  }

  function selectTarget(x, z) {
    let next = new Map(ROOT_TILES.map(t => [t.key, t]));
    while (next.size + 3 <= maxLeaves) {
      const candidates = [];
      for (const tile of next.values()) {
        if (!canRefine(tile)) continue;
        const distance = distanceToTile(x, z, tile);
        const threshold = splitDistances[tile.depth] * (previousInternal.has(tile.key) ? hysteresis : 1);
        if (distance < threshold) candidates.push({ tile, score: distance / threshold });
      }
      candidates.sort((a, b) => a.score - b.score || a.tile.depth - b.tile.depth || a.tile.key.localeCompare(b.tile.key));
      let accepted = null;
      for (const c of candidates) {
        accepted = balancedTrial(next, c.tile);
        if (accepted) break;
      }
      if (!accepted) break;
      next = accepted;
    }
    target = next;
    targetInternal = internalKeys(target.values());
    previousInternal = new Set(targetInternal);
    selectionRevision++;
  }

  function balancedSplit(tile) {
    for (const other of visible.values()) {
      if (other.key !== tile.key && other.depth < tile.depth && sharedEdge(tile, other)) return false;
    }
    return true;
  }

  function balancedMerge(parent, children) {
    const childKeys = new Set(children.map(t => t.key));
    for (const other of visible.values()) {
      if (!childKeys.has(other.key) && other.depth > parent.depth + 1 && sharedEdge(parent, other)) return false;
    }
    return true;
  }

  function mergeFrontier() {
    const candidates = new Map();
    for (const tile of visible.values()) {
      const parent = parentOf(tile);
      if (!parent || targetInternal.has(parent.key) || candidates.has(parent.key)) continue;
      const children = childrenOf(parent);
      if (children.every(c => visible.has(c.key))) candidates.set(parent.key, { parent, children });
    }
    return Array.from(candidates.values()).sort((a, b) => b.parent.depth - a.parent.depth || a.parent.key.localeCompare(b.parent.key));
  }

  function update(focus, readyKeys, { allowChanges = true, canMerge = () => true, canSplit = () => true } = {}) {
    const x = Number(focus.x), z = Number(focus.z);
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error('Terrain focus must be finite');
    if (!readyKeys || typeof readyKeys.has !== 'function') throw new Error('readyKeys must support has(key)');
    const sx = Math.round(x / selectionStep) * selectionStep, sz = Math.round(z / selectionStep) * selectionStep;
    const focusKey = `${sx},${sz}`;
    if (focusKey !== lastFocusKey) { selectTarget(sx, sz); lastFocusKey = focusKey; }
    const splits = [], merges = [];
    if (!initialized && ROOT_TILES.every(t => readyKeys.has(t.key))) {
      visible = new Map(ROOT_TILES.map(t => [t.key, t]));
      initialized = true;
      revision++;
    }

    if (initialized && allowChanges) {
      const originalLeaves = Array.from(visible.values());
      // Coarsen first to release the visible-leaf budget before refining elsewhere.
      // Each candidate existed at the beginning of this call; no branch cascades.
      for (const transition of mergeFrontier()) {
        const { parent, children } = transition;
        if (!children.every(c => visible.has(c.key)) || !readyKeys.has(parent.key) ||
            !balancedMerge(parent, children) || !canMerge(transition)) continue;
        for (const child of children) visible.delete(child.key);
        visible.set(parent.key, parent);
        merges.push(transition);
      }
      originalLeaves.sort((a, b) => a.depth - b.depth || distanceToTile(x, z, a) - distanceToTile(x, z, b));
      for (const parent of originalLeaves) {
        if (!visible.has(parent.key) || !targetInternal.has(parent.key) || visible.size + 3 > maxLeaves) continue;
        const children = childrenOf(parent), transition = { parent, children };
        if (!children.length || !children.every(c => readyKeys.has(c.key)) ||
            !balancedSplit(parent) || !canSplit(transition)) continue;
        splitIn(visible, parent);
        splits.push(transition);
      }
      if (splits.length || merges.length) revision++;
    }

    const wantedKeys = new Set(ROOT_TILES.map(t => t.key));
    const pendingSplits = [], pendingMerges = [];
    for (const parent of visible.values()) {
      addAncestors(wantedKeys, parent);
      if (!targetInternal.has(parent.key)) continue;
      const children = childrenOf(parent);
      for (const child of children) wantedKeys.add(child.key);
      pendingSplits.push({ parent, children, ready: children.every(c => readyKeys.has(c.key)),
        balanced: balancedSplit(parent), withinBudget: visible.size + 3 <= maxLeaves });
    }
    for (const transition of mergeFrontier()) {
      wantedKeys.add(transition.parent.key);
      pendingMerges.push({ ...transition, ready: readyKeys.has(transition.parent.key),
        balanced: balancedMerge(transition.parent, transition.children) });
    }
    const neighbors = neighborEdges(visible.values());
    const visibleLeaves = Array.from(visible.values(), t => ({ ...t, stitchMask: neighbors.get(t.key).coarserMask }));
    const missingVisibleKeys = visibleLeaves.filter(t => !readyKeys.has(t.key)).map(t => t.key);
    const wantedTiles = Array.from(wantedKeys, tileFromKey).sort((a, b) =>
      a.depth - b.depth || distanceToTile(x, z, a) - distanceToTile(x, z, b));
    return {
      visibleLeaves, wantedKeys, wantedTiles, targetLeaves: Array.from(target.values()), neighbors,
      splits, merges, pendingSplits, pendingMerges, missingVisibleKeys,
      coverageReady: initialized && missingVisibleKeys.length === 0,
      stats: { revision, selectionRevision, visible: visible.size, target: target.size,
        wanted: wantedKeys.size, maxLeaves, initialized, splits: splits.length, merges: merges.length },
    };
  }

  return { update, roots: ROOT_TILES, get initialized() { return initialized; } };
}

/**
 * Index-only 2:1 stitching for an even-resolution regular grid, with no skirts.
 * A flagged edge references even boundary vertices only. Two-cell edge fans
 * preserve the fine interior; double-stitched corners use explicit 2x2 fans.
 * Simple vertex-collapse is intentionally not used: at double corners it can
 * leave an interior T-junction even when the projected area looks complete.
 *
 * Grid layout is (z * (res + 1) + x), matching tilebake/terrain-bake. Every
 * emitted triangle has positive world-Y winding and nonzero projected area.
 * Return values may be cached/shared by the caller for all 16 masks.
 */
export function buildStitchIndices(res = GRID_RES, mask = 0) {
  if (!Number.isInteger(res) || res < 4 || res % 2 || !Number.isInteger(mask) || mask < 0 || mask > 15) {
    throw new Error('Stitch grid requires even res >= 4 and mask 0..15');
  }
  const n = res + 1, out = [], id = (x, z) => z * n + x;
  function tri(a, b, c) {
    const ax = a % n, az = Math.floor(a / n), bx = b % n, bz = Math.floor(b / n), cx = c % n, cz = Math.floor(c / n);
    const areaY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    if (areaY === 0) throw new Error('Degenerate terrain stitch triangle');
    if (areaY > 0) out.push(a, b, c); else out.push(a, c, b);
  }
  const corners = [];
  if ((mask & (EDGE_N | EDGE_W)) === (EDGE_N | EDGE_W)) corners.push([0, 0]);
  if ((mask & (EDGE_N | EDGE_E)) === (EDGE_N | EDGE_E)) corners.push([res - 2, 0]);
  if ((mask & (EDGE_S | EDGE_W)) === (EDGE_S | EDGE_W)) corners.push([0, res - 2]);
  if ((mask & (EDGE_S | EDGE_E)) === (EDGE_S | EDGE_E)) corners.push([res - 2, res - 2]);
  const inCorner = (x, z) => corners.some(([cx, cz]) => x >= cx && x < cx + 2 && z >= cz && z < cz + 2);
  for (let z = 0; z < res; z++) for (let x = 0; x < res; x++) {
    if (inCorner(x, z) || ((mask & EDGE_N) && z === 0) || ((mask & EDGE_S) && z === res - 1) ||
        ((mask & EDGE_W) && x === 0) || ((mask & EDGE_E) && x === res - 1)) continue;
    const a = id(x, z), b = id(x + 1, z), c = id(x, z + 1), d = id(x + 1, z + 1);
    tri(a, c, b); tri(b, c, d);
  }
  function fanStrip(a, b, c, d, e) { tri(a, c, d); tri(a, d, b); tri(b, d, e); }
  for (let k = 0; k < res; k += 2) {
    if ((mask & EDGE_N) && !inCorner(k, 0)) fanStrip(id(k, 0), id(k + 2, 0), id(k, 1), id(k + 1, 1), id(k + 2, 1));
    if ((mask & EDGE_S) && !inCorner(k, res - 1)) fanStrip(id(k, res), id(k + 2, res), id(k, res - 1), id(k + 1, res - 1), id(k + 2, res - 1));
    if ((mask & EDGE_W) && !inCorner(0, k)) fanStrip(id(0, k), id(0, k + 2), id(1, k), id(1, k + 1), id(1, k + 2));
    if ((mask & EDGE_E) && !inCorner(res - 1, k)) fanStrip(id(res, k), id(res, k + 2), id(res - 1, k), id(res - 1, k + 1), id(res - 1, k + 2));
  }
  for (const [x, z] of corners) {
    const polygon = [[x, z], [x + 1, z], [x + 2, z], [x + 2, z + 1],
      [x + 2, z + 2], [x + 1, z + 2], [x, z + 2], [x, z + 1]].filter(([px, pz]) =>
      !(((mask & EDGE_N) && pz === 0 && px % 2) || ((mask & EDGE_S) && pz === res && px % 2) ||
        ((mask & EDGE_W) && px === 0 && pz % 2) || ((mask & EDGE_E) && px === res && pz % 2)));
    const center = id(x + 1, z + 1);
    for (let i = 0; i < polygon.length; i++) {
      tri(center, id(...polygon[i]), id(...polygon[(i + 1) % polygon.length]));
    }
  }
  return n * n > 65535 ? new Uint32Array(out) : new Uint16Array(out);
}
