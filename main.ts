// Nonogram solver: exact line solving by dynamic programming, worklist
// propagation to a fixed point, probing (each unknown cell tried both
// ways; a value that contradicts is ruled out, cells both trials agree
// on are kept), then depth-first search over single-cell guesses with
// probing at every node.
//
// Deterministic by construction: no clock, no randomness, no environment
// reads. The search is cut off by counted work only (line-solve cost
// units), never by wall time, so two executions write byte-identical output.
//
// Budgeting: every line solve adds its length to a per-puzzle work
// counter. A puzzle whose counter passes its limit is answered with its
// best partial grid (unknown cells written empty), so the run always
// finishes inside the wall budget with every instance answered in format.
//
// Usage: node /bot/main.ts  (reads /input/<id>/puzzle.txt, writes
// /output/<id>/solution.txt; MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR
// override the directories for local runs, as the kit's starter does.)
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

function countUnknown(grid) {
  let n = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) n++;
  return n;
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

function parsePuzzle(text) {
  const lines = text.split('\n');
  const first = lines[0].trim().split(/\s+/).map(Number);
  const width = first[0];
  const height = first[1];
  const clue = (line) => {
    const t = (line ?? '0').trim();
    if (t === '' || t === '0') return [];
    return t.split(/\s+/).map(Number);
  };
  const rows = [];
  const cols = [];
  for (let r = 0; r < height; r++) rows.push(clue(lines[1 + r]));
  for (let c = 0; c < width; c++) cols.push(clue(lines[1 + height + c]));
  return { width, height, rows, cols };
}

// ---------------------------------------------------------------------------
// Line solver (own implementation) with reusable scratch.
// A line is `cells` (UNKNOWN/FILLED/EMPTY) of length n with a clue
// (block lengths). solveLine returns null on contradiction, else fills
// `out` with FILLED where every completion fills the cell, EMPTY where
// every completion leaves it empty, UNKNOWN otherwise.
//
// Forward DP F[i][j]: the first j blocks fit inside the first i cells.
// Backward DP B[i][j]: blocks j..k-1 fit inside cells [i..n).
// A block fits only where every cell may be filled; a gap only where the
// cell may be empty. Prefix sums make each fit test O(1).
// ---------------------------------------------------------------------------

class LineWork {
  constructor(maxN, maxK) {
    this.maxN = maxN;
    this.pe = new Int32Array(maxN + 1);
    this.pf = new Int32Array(maxN + 1);
    this.F = new Uint8Array((maxN + 1) * (maxK + 1));
    this.B = new Uint8Array((maxN + 1) * (maxK + 1));
    this.canEmpty = new Uint8Array(maxN);
    this.canFill = new Uint8Array(maxN);
    this.fillMark = new Int32Array(maxN + 1);
    this.lineCells = new Int8Array(maxN);
    this.lineOut = new Int8Array(maxN);
  }

  // Fill F and B for (cells, clue). Returns false when no completion exists.
  computeDP(cells, clue) {
    const n = cells.length;
    const k = clue.length;
    const { pe, pf, F, B } = this;
    for (let i = 0; i < n; i++) {
      pe[i + 1] = pe[i] + (cells[i] !== FILLED ? 1 : 0);
      pf[i + 1] = pf[i] + (cells[i] !== EMPTY ? 1 : 0);
    }
    const W = k + 1;
    F.fill(0);
    B.fill(0);
    F[0] = 1;
    for (let i = 1; i <= n; i++) F[i * W] = cells[i - 1] !== FILLED && F[(i - 1) * W] ? 1 : 0;
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= k; j++) {
        const L = clue[j - 1];
        let v = 0;
        if (cells[i - 1] !== FILLED && F[(i - 1) * W + j]) v = 1;
        else if (i >= L && pf[i] - pf[i - L] === L) {
          if (j === 1) v = pe[i - L] - pe[0] === i - L ? 1 : 0;
          else if (i - L - 1 >= 0 && cells[i - L - 1] !== FILLED && F[(i - L - 1) * W + j - 1]) v = 1;
        }
        F[i * W + j] = v;
      }
    }
    if (!F[n * W + k]) return false;
    B[n * W + k] = 1;
    for (let i = n - 1; i >= 0; i--) B[i * W + k] = cells[i] !== FILLED && B[(i + 1) * W + k] ? 1 : 0;
    for (let i = n - 1; i >= 0; i--) {
      for (let j = k - 1; j >= 0; j--) {
        const L = clue[j];
        let v = 0;
        if (cells[i] !== FILLED && B[(i + 1) * W + j]) v = 1;
        else if (i + L <= n && pf[i + L] - pf[i] === L) {
          if (j === k - 1) v = pe[n] - pe[i + L] === n - (i + L) ? 1 : 0;
          else if (i + L < n && cells[i + L] !== FILLED && B[(i + L + 1) * W + j + 1]) v = 1;
        }
        B[i * W + j] = v;
      }
    }
    return true;
  }

  // Deduce forced cells into `out` (same length as cells). Null on contradiction.
  solveLine(cells, clue, out) {
    const n = cells.length;
    const k = clue.length;
    if (!this.computeDP(cells, clue)) return null;
    const { pe, pf, F, B, canEmpty, canFill, fillMark } = this;
    const W = k + 1;
    canEmpty.fill(0, 0, n);
    canFill.fill(0, 0, n);
    fillMark.fill(0, 0, n + 1);
    for (let p = 0; p < n; p++) {
      if (cells[p] === FILLED) continue; // a known-filled cell can never be empty
      for (let j = 0; j <= k; j++) {
        if (F[p * W + j] && B[(p + 1) * W + j]) { canEmpty[p] = 1; break; }
      }
    }
    for (let j = 0; j < k; j++) {
      const L = clue[j];
      for (let s = 0; s + L <= n; s++) {
        // The first j blocks must end before the gap cell s-1: for j > 0
        // that is F[s-1][j], not F[s][j] (which would let block j-1 end
        // at s-1, adjacent to this block).
        const left = j === 0
          ? F[s * W] === 1
          : s >= 1 && cells[s - 1] !== FILLED && F[(s - 1) * W + j] === 1;
        if (!left) continue;
        if (pf[s + L] - pf[s] !== L) continue;
        let ok;
        if (j === k - 1) ok = pe[n] - pe[s + L] === n - (s + L);
        else ok = s + L < n && cells[s + L] !== FILLED && B[(s + L + 1) * W + j + 1] === 1;
        if (!ok) continue;
        fillMark[s]++;
        fillMark[s + L]--;
      }
    }
    let run = 0;
    for (let p = 0; p < n; p++) {
      run += fillMark[p];
      canFill[p] = run > 0 ? 1 : 0;
    }
    for (let p = 0; p < n; p++) {
      if (canFill[p] && canEmpty[p]) out[p] = UNKNOWN;
      else if (canFill[p]) out[p] = FILLED;
      else if (canEmpty[p]) out[p] = EMPTY;
      else return null;
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// Whole-grid solver: worklist propagation, probing, DFS.
// Statuses: 'solved' | 'stuck' | 'contradiction' | 'overwork' (work limit).
// ---------------------------------------------------------------------------

class Solver {
  constructor(puzzle, workLimit) {
    this.w = puzzle.width;
    this.h = puzzle.height;
    this.rows = puzzle.rows;
    this.cols = puzzle.cols;
    this.workLimit = workLimit;
    this.work = 0;
    this.nodes = 0;
    this.overworked = false;
    this.probingWorks = true;
    this.lastProbeFixed = 0;
    let maxK = 0;
    for (const c of [...puzzle.rows, ...puzzle.cols]) if (c.length > maxK) maxK = c.length;
    this.lw = new LineWork(Math.max(this.w, this.h), maxK);
    // Reused propagate scratch (propagate is never re-entrant).
    this.queue = new Int32Array(this.w + this.h + this.w * this.h + 16);
    this.inQueue = new Uint8Array(this.w + this.h);
  }

  lineCells(grid, line, out) {
    const { w, h } = this;
    if (line < h) {
      const base = line * w;
      for (let i = 0; i < w; i++) out[i] = grid[base + i];
      return w;
    }
    const c = line - h;
    for (let i = 0; i < h; i++) out[i] = grid[i * w + c];
    return h;
  }

  // Whether a fully-known line's cells match its clue.
  lineMatches(cells, n, clue) {
    let b = 0;
    let run = 0;
    for (let i = 0; i < n; i++) {
      if (cells[i] === FILLED) run++;
      else if (run > 0) {
        if (b >= clue.length || clue[b] !== run) return false;
        b++;
        run = 0;
      }
    }
    if (run > 0) {
      if (b >= clue.length || clue[b] !== run) return false;
      b++;
    }
    return b === clue.length;
  }

  // Propagate `grid` to a fixed point, starting from `seeds` (line ids;
  // null seeds every line). Lines with no unknown cell are verified
  // against their clue instead of solved.
  propagate(grid, seeds) {
    const { w, h } = this;
    const total = w + h;
    const queue = this.queue;
    const inQueue = this.inQueue;
    inQueue.fill(0);
    let qh = 0;
    let qt = 0;
    const push = (line) => {
      if (!inQueue[line]) { queue[qt++] = line; inQueue[line] = 1; }
    };
    if (seeds === null) {
      for (let i = 0; i < total; i++) push(i);
    } else {
      for (const s of seeds) push(s);
    }
    let unknown = 0;
    for (let i = 0; i < w * h; i++) if (grid[i] === UNKNOWN) unknown++;
    while (qh < qt) {
      const line = queue[qh++];
      inQueue[line] = 0;
      const isRow = line < h;
      const clue = isRow ? this.rows[line] : this.cols[line - h];
      const n = this.lineCells(grid, line, this.lw.lineCells);
      let lineUnknown = 0;
      for (let i = 0; i < n; i++) if (this.lw.lineCells[i] === UNKNOWN) lineUnknown++;
      if (lineUnknown === 0) {
        if (!this.lineMatches(this.lw.lineCells, n, clue)) return 'contradiction';
        continue;
      }
      this.work += n;
      if (this.work > this.workLimit) { this.overworked = true; return 'overwork'; }
      const deduced = this.lw.solveLine(this.lw.lineCells.subarray(0, n), clue, this.lw.lineOut);
      if (deduced === null) return 'contradiction';
      for (let i = 0; i < n; i++) {
        const v = deduced[i];
        if (v === UNKNOWN) continue;
        const idx = isRow ? line * w + i : i * w + (line - h);
        if (grid[idx] === UNKNOWN) {
          grid[idx] = v;
          unknown--;
          push(isRow ? h + i : i);
        } else if (grid[idx] !== v) {
          return 'contradiction';
        }
      }
    }
    return unknown === 0 ? 'solved' : 'stuck';
  }

  // One trial: `grid` copied, `cell` set to `value`, propagated from the
  // cell's row and column. Returns { grid, status }.
  trial(grid, cell, value) {
    const { w, h } = this;
    const g = grid.slice();
    g[cell] = value;
    const y = Math.floor(cell / w);
    const x = cell % w;
    const status = this.propagate(g, [y, h + x]);
    return { grid: g, status };
  }

  // Probing: line solving, then each unknown cell tried filled and
  // empty; a value that contradicts is ruled out (the other trial's
  // whole grid is adopted), cells both trials agree on are kept, until
  // a full pass moves nothing. Records how many cells it fixed, so the
  // search can stop probing when probing proves unproductive.
  probe(grid) {
    const { w, h } = this;
    const unknownBefore = countUnknown(grid);
    let status = this.propagate(grid, null);
    if (status !== 'stuck') {
      this.lastProbeFixed = unknownBefore - countUnknown(grid);
      return status;
    }
    for (let moved = true; moved;) {
      moved = false;
      for (let cell = 0; cell < grid.length; cell++) {
        if (grid[cell] !== UNKNOWN) continue;
        // Leave a fifth of the puzzle's work budget for branching:
        // probing alone must not consume the whole allowance. (A
        // productive probe on a mid-size puzzle needs about half the
        // budget, so the cap sits well above that.)
        if (this.work > this.workLimit * 0.8) {
          this.lastProbeFixed = unknownBefore - countUnknown(grid);
          return 'stuck';
        }
        const a = this.trial(grid, cell, FILLED);
        if (a.status === 'overwork') return 'overwork';
        if (a.status === 'solved') { grid.set(a.grid); return 'solved'; }
        const b = this.trial(grid, cell, EMPTY);
        if (b.status === 'overwork') return 'overwork';
        if (b.status === 'solved') { grid.set(b.grid); return 'solved'; }
        if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
        if (a.status === 'contradiction') { grid.set(b.grid); moved = true; continue; }
        if (b.status === 'contradiction') { grid.set(a.grid); moved = true; continue; }
        // Both stuck: keep the cells the two trials agree on.
        let changed = false;
        const seedSet = new Set();
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i];
            changed = true;
            seedSet.add(Math.floor(i / w));
            seedSet.add(h + (i % w));
          }
        }
        if (changed) {
          moved = true;
          status = this.propagate(grid, [...seedSet]);
          if (status === 'overwork') { this.lastProbeFixed = unknownBefore - countUnknown(grid); return 'overwork'; }
          if (status !== 'stuck') { this.lastProbeFixed = unknownBefore - countUnknown(grid); return status; }
        }
      }
    }
    this.lastProbeFixed = unknownBefore - countUnknown(grid);
    return 'stuck';
  }

  // The unknown cell to branch on: the first unknown cell of the line
  // with the fewest unknown cells (rows first, then columns).
  branchCell(grid) {
    const { w, h } = this;
    let best = -1;
    let bestCount = Infinity;
    for (let y = 0; y < h; y++) {
      let n = 0;
      let first = -1;
      for (let x = 0; x < w; x++) {
        if (grid[y * w + x] === UNKNOWN) { n++; if (first < 0) first = y * w + x; }
      }
      if (n > 0 && n < bestCount) { bestCount = n; best = first; }
    }
    for (let x = 0; x < w; x++) {
      let n = 0;
      let first = -1;
      for (let y = 0; y < h; y++) {
        if (grid[y * w + x] === UNKNOWN) { n++; if (first < 0) first = y * w + x; }
      }
      if (n > 0 && n < bestCount) { bestCount = n; best = first; }
    }
    return best;
  }

  // Depth-first search. Returns a solved grid, or null when the work
  // limit is hit (caller answers with the partial grid). Probing runs
  // at the root and at deeper nodes only while it keeps proving
  // productive: a probe that fixes almost nothing (a huge, loose
  // puzzle) is not repeated down the tree.
  search(grid, depth = 0) {
    let status;
    if (depth === 0 || this.probingWorks) {
      status = this.probe(grid);
      if (status === 'stuck') {
        this.probingWorks = this.lastProbeFixed >= Math.max(8, Math.floor(countUnknown(grid) / 20));
      }
    } else {
      status = this.propagate(grid, null);
    }
    if (status === 'solved') return grid;
    if (status === 'contradiction' || status === 'overwork') return null;
    this.nodes++;
    const cell = this.branchCell(grid);
    if (cell < 0) return grid;
    // Filled first: planted densities are above one half, so a filled
    // guess is the likelier one; the order is fixed, hence deterministic.
    for (const value of [FILLED, EMPTY]) {
      const trial = grid.slice();
      trial[cell] = value;
      const found = this.search(trial, depth + 1);
      if (found !== null) return found;
      if (this.overworked) return null;
    }
    return null;
  }
}

// Work budget per puzzle, in line-solve cost units (sum of line lengths
// solved). Scales with grid area so large puzzles get proportionally
// more search, and leaves the whole set far inside the 60 s wall.
function workLimitFor(w, h) {
  // 3000 units per cell, capped: the big tier has never solved within
  // 6M here, so a larger budget only burns wall time there, while the
  // mid tier (which does solve) keeps its full allowance.
  return Math.min(3000 * w * h, 6000000);
}

function solvePuzzle(puzzle) {
  const grid = new Int8Array(puzzle.width * puzzle.height);
  const solver = new Solver(puzzle, workLimitFor(puzzle.width, puzzle.height));
  const solved = solver.search(grid);
  if (process.env.MAKEFUN_DEBUG) {
    console.error(`solved=${solved !== null} work=${solver.work} nodes=${solver.nodes} ${puzzle.width}x${puzzle.height}`);
  }
  const out = solved ?? grid;
  const lines = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) {
      row += out[y * puzzle.width + x] === FILLED ? '#' : '.';
    }
    lines.push(row);
  }
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Main: one run answers every instance under /input.
// ---------------------------------------------------------------------------

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

for (const id of readdirSync(INPUT).sort()) {
  const puzzle = parsePuzzle(readFileSync(join(INPUT, id, 'puzzle.txt'), 'utf8'));
  const text = solvePuzzle(puzzle);
  mkdirSync(join(OUTPUT, id), { recursive: true });
  writeFileSync(join(OUTPUT, id, 'solution.txt'), text);
}
