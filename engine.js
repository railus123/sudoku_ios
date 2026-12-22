/* Генератор и решатель судоку (классика и киллер).
 * Перенос логики из sudoku.py на JavaScript. Работает и в браузере,
 * и в Web Worker (через importScripts), и в Node.js (для тестов).
 */
(function (root) {
  'use strict';

  const FULL_MASK = 0x1FF;

  const DIFFICULTIES = {
    easy: { label: 'Легко', holes: 40 },
    medium: { label: 'Среднее', holes: 50 },
    hard: { label: 'Сложно', holes: 56 },
  };

  const KILLER_CONFIG = {
    weights: [[2, 2], [3, 4], [4, 4], [5, 1]],
    givensPerBox: 4,
    budget: 15000,
    attempts: 6,
  };

  const ROW_OF = new Array(81);
  const COL_OF = new Array(81);
  const BOX_OF = new Array(81);
  for (let i = 0; i < 81; i += 1) {
    ROW_OF[i] = Math.floor(i / 9);
    COL_OF[i] = i % 9;
    BOX_OF[i] = Math.floor(i / 27) * 3 + Math.floor((i % 9) / 3);
  }

  // Соседи по строке, столбцу и блоку 3x3 (для подсветки и проверки конфликтов).
  const PEERS = [];
  for (let i = 0; i < 81; i += 1) {
    const list = [];
    for (let j = 0; j < 81; j += 1) {
      if (i === j) continue;
      if (ROW_OF[i] === ROW_OF[j] || COL_OF[i] === COL_OF[j] || BOX_OF[i] === BOX_OF[j]) {
        list.push(j);
      }
    }
    PEERS.push(list);
  }

  // Соседи по стороне клетки (для построения областей киллер-судоку).
  const NEIGHBORS = [];
  for (let i = 0; i < 81; i += 1) {
    const list = [];
    const r = ROW_OF[i];
    const c = COL_OF[i];
    if (r > 0) list.push(i - 9);
    if (r < 8) list.push(i + 9);
    if (c > 0) list.push(i - 1);
    if (c < 8) list.push(i + 1);
    NEIGHBORS.push(list);
  }

  const POPCOUNT = new Array(512).fill(0);
  for (let m = 1; m < 512; m += 1) POPCOUNT[m] = POPCOUNT[m >> 1] + (m & 1);

  function bitLength(bit) {
    // bit — степень двойки; для 1..256 возвращает 1..9.
    return 32 - Math.clz32(bit);
  }

  function randomInt(n) {
    return Math.floor(Math.random() * n);
  }

  function shuffle(array) {
    for (let i = array.length - 1; i > 0; i -= 1) {
      const j = randomInt(i + 1);
      const tmp = array[i];
      array[i] = array[j];
      array[j] = tmp;
    }
    return array;
  }

  // ---------- классическое судоку ----------

  function generateSolution() {
    const grid = new Array(81).fill(0);
    const rows = new Array(9).fill(0);
    const cols = new Array(9).fill(0);
    const boxes = new Array(9).fill(0);

    function fill(pos) {
      if (pos === 81) return true;
      const row = ROW_OF[pos];
      const col = COL_OF[pos];
      const box = BOX_OF[pos];
      const used = rows[row] | cols[col] | boxes[box];
      const digits = [];
      for (let d = 1; d <= 9; d += 1) {
        if (!(used & (1 << (d - 1)))) digits.push(d);
      }
      shuffle(digits);
      for (let k = 0; k < digits.length; k += 1) {
        const d = digits[k];
        const bit = 1 << (d - 1);
        grid[pos] = d;
        rows[row] |= bit;
        cols[col] |= bit;
        boxes[box] |= bit;
        if (fill(pos + 1)) return true;
        grid[pos] = 0;
        rows[row] &= ~bit;
        cols[col] &= ~bit;
        boxes[box] &= ~bit;
      }
      return false;
    }

    fill(0);
    return grid;
  }

  /** Сколько решений у поля (не больше limit). */
  function countSolutions(gridInput, limit) {
    const max = limit === undefined ? 2 : limit;
    const grid = gridInput.slice();
    const rows = new Array(9).fill(0);
    const cols = new Array(9).fill(0);
    const boxes = new Array(9).fill(0);
    const empties = [];

    for (let i = 0; i < 81; i += 1) {
      const value = grid[i];
      if (value) {
        const bit = 1 << (value - 1);
        const r = ROW_OF[i];
        const c = COL_OF[i];
        const b = BOX_OF[i];
        if ((rows[r] | cols[c] | boxes[b]) & bit) return 0;
        rows[r] |= bit;
        cols[c] |= bit;
        boxes[b] |= bit;
      } else {
        empties.push(i);
      }
    }

    let found = 0;

    function search() {
      if (found >= max) return;
      let best = -1;
      let bestMask = 0;
      let bestCount = 10;

      for (let e = 0; e < empties.length; e += 1) {
        const idx = empties[e];
        if (grid[idx]) continue;
        const r = ROW_OF[idx];
        const c = COL_OF[idx];
        const b = BOX_OF[idx];
        const mask = FULL_MASK & ~(rows[r] | cols[c] | boxes[b]);
        if (mask === 0) return;
        const count = POPCOUNT[mask];
        if (count < bestCount) {
          best = idx;
          bestMask = mask;
          bestCount = count;
          if (count === 1) break;
        }
      }

      if (best === -1) {
        found += 1;
        return;
      }

      const r = ROW_OF[best];
      const c = COL_OF[best];
      const b = BOX_OF[best];
      let mask = bestMask;
      while (mask) {
        const bit = mask & -mask;
        mask ^= bit;
        grid[best] = bitLength(bit);
        rows[r] |= bit;
        cols[c] |= bit;
        boxes[b] |= bit;
        search();
        grid[best] = 0;
        rows[r] &= ~bit;
        cols[c] &= ~bit;
        boxes[b] &= ~bit;
        if (found >= max) return;
      }
    }

    search();
    return found;
  }

  /** Возвращает { solution, puzzle, removed }: у задачи единственное решение. */
  function makePuzzle(holes) {
    const solution = generateSolution();
    const puzzle = solution.slice();
    const order = [];
    for (let i = 0; i < 81; i += 1) order.push(i);
    shuffle(order);
    let removed = 0;
    for (let k = 0; k < order.length; k += 1) {
      if (removed >= holes) break;
      const idx = order[k];
      const saved = puzzle[idx];
      puzzle[idx] = 0;
      if (countSolutions(puzzle, 2) === 1) {
        removed += 1;
      } else {
        puzzle[idx] = saved;
      }
    }
    return { solution, puzzle, removed };
  }

  function makeClassicPuzzle(difficulty) {
    const diff = DIFFICULTIES[difficulty] ? difficulty : 'medium';
    const result = makePuzzle(DIFFICULTIES[diff].holes);
    return {
      mode: 'classic',
      difficulty: diff,
      solution: result.solution,
      puzzle: result.puzzle,
      holes: result.removed,
    };
  }

  // ---------- судоку киллер ----------

  // MIN_SUM[mask][k] / MAX_SUM[mask][k] — минимальная/максимальная сумма k разных
  // цифр, доступных в битовой маске mask (999 / -1, если цифр меньше k).
  const MIN_SUM = [];
  const MAX_SUM = [];
  for (let mask = 0; mask < 512; mask += 1) {
    const digits = [];
    for (let d = 0; d < 9; d += 1) {
      if (mask & (1 << d)) digits.push(d + 1);
    }
    const minRow = new Array(10).fill(999);
    const maxRow = new Array(10).fill(-1);
    for (let k = 0; k <= digits.length && k <= 9; k += 1) {
      let lo = 0;
      let hi = 0;
      for (let t = 0; t < k; t += 1) {
        lo += digits[t];
        hi += digits[digits.length - 1 - t];
      }
      minRow[k] = lo;
      maxRow[k] = hi;
    }
    MIN_SUM.push(minRow);
    MAX_SUM.push(maxRow);
  }

  function normalizeCages(cages) {
    return cages.map((cage) => (Array.isArray(cage)
      ? { cells: cage[0].slice(), sum: cage[1] }
      : { cells: cage.cells.slice(), sum: cage.sum }));
  }

  /**
   * Число решений киллер-судоку (не больше limit).
   * cages — [{cells, sum}], givens — массив 81 (0 = пусто).
   * Возвращает { count, nodes }; count = -1, если превышен budget узлов.
   */
  function countKillerSolutions(cagesInput, limit, budget, givensInput) {
    const max = limit === undefined ? 2 : limit;
    const nodeBudget = budget === undefined ? null : budget;
    const cages = normalizeCages(cagesInput);
    const nc = cages.length;
    const cageOf = new Array(81).fill(0);
    const cageTarget = new Array(nc).fill(0);
    const cageUsed = new Array(nc).fill(0);
    const cageFilled = new Array(nc).fill(0);
    const cageLeft = new Array(nc).fill(0);

    for (let ci = 0; ci < nc; ci += 1) {
      cageTarget[ci] = cages[ci].sum;
      cageLeft[ci] = cages[ci].cells.length;
      for (let k = 0; k < cages[ci].cells.length; k += 1) {
        cageOf[cages[ci].cells[k]] = ci;
      }
    }

    const rows = new Array(9).fill(0);
    const cols = new Array(9).fill(0);
    const boxes = new Array(9).fill(0);
    const grid = new Array(81).fill(0);
    const empties = [];
    for (let i = 0; i < 81; i += 1) empties.push(i);

    if (givensInput) {
      for (let i = 0; i < 81; i += 1) {
        const value = givensInput[i] || 0;
        if (!value) continue;
        const c = cageOf[i];
        const bit = 1 << (value - 1);
        if ((rows[ROW_OF[i]] | cols[COL_OF[i]] | boxes[BOX_OF[i]] | cageUsed[c]) & bit) {
          return { count: 0, nodes: 0 };
        }
        rows[ROW_OF[i]] |= bit;
        cols[COL_OF[i]] |= bit;
        boxes[BOX_OF[i]] |= bit;
        cageUsed[c] |= bit;
        cageFilled[c] += value;
        cageLeft[c] -= 1;
        grid[i] = value;
        const at = empties.indexOf(i);
        if (at !== -1) empties.splice(at, 1);
      }
      for (let c = 0; c < nc; c += 1) {
        if (cageLeft[c] === 0 && cageFilled[c] !== cageTarget[c]) {
          return { count: 0, nodes: 0 };
        }
      }
    }

    let found = 0;
    let nodes = 0;
    const maskCache = new Map();

    function cageMask(c) {
      const k = cageLeft[c];
      const rem = cageTarget[c] - cageFilled[c];
      const usedC = cageUsed[c];
      const key = k + ',' + rem + ',' + usedC;
      const cached = maskCache.get(key);
      if (cached !== undefined) return cached;
      if (k === 0) {
        maskCache.set(key, 0);
        return 0;
      }
      if (k === 1) {
        const bit = (rem >= 1 && rem <= 9 && !(usedC & (1 << (rem - 1)))) ? (1 << (rem - 1)) : 0;
        maskCache.set(key, bit);
        return bit;
      }
      const kOther = k - 1;
      let result = 0;
      let m = FULL_MASK & ~usedC;
      while (m) {
        const bit = m & -m;
        m ^= bit;
        const rest = rem - bitLength(bit);
        const avail = FULL_MASK & ~(usedC | bit);
        if (MIN_SUM[avail][kOther] <= rest && rest <= MAX_SUM[avail][kOther]) {
          result |= bit;
        }
      }
      maskCache.set(key, result);
      return result;
    }

    function search() {
      nodes += 1;
      if (nodeBudget !== null && nodes > nodeBudget) {
        found = -1;
        return;
      }
      if (found >= max || found === -1) return;

      const allowed = new Array(nc).fill(null);
      let best = -1;
      let bestMask = 0;
      let bestCount = 10;

      for (let e = 0; e < empties.length; e += 1) {
        const i = empties[e];
        const c = cageOf[i];
        let am = allowed[c];
        if (am === null) {
          am = cageMask(c);
          allowed[c] = am;
          if (!am) return;
        }
        const mask = am & ~(rows[ROW_OF[i]] | cols[COL_OF[i]] | boxes[BOX_OF[i]]);
        if (!mask) return;
        const cnt = POPCOUNT[mask];
        if (cnt < bestCount) {
          best = i;
          bestMask = mask;
          bestCount = cnt;
          if (cnt === 1) break;
        }
      }

      if (best === -1) {
        found += 1;
        return;
      }

      const i = best;
      const c = cageOf[i];
      const r = ROW_OF[i];
      const col = COL_OF[i];
      const b = BOX_OF[i];
      grid[i] = 1;
      empties.splice(empties.indexOf(i), 1);
      let m = bestMask;
      while (m) {
        const bit = m & -m;
        m ^= bit;
        const value = bitLength(bit);
        rows[r] |= bit;
        cols[col] |= bit;
        boxes[b] |= bit;
        cageUsed[c] |= bit;
        cageFilled[c] += value;
        cageLeft[c] -= 1;
        search();
        rows[r] ^= bit;
        cols[col] ^= bit;
        boxes[b] ^= bit;
        cageUsed[c] ^= bit;
        cageFilled[c] -= value;
        cageLeft[c] += 1;
        if (found >= max || found === -1) break;
      }
      grid[i] = 0;
      empties.push(i);
    }

    search();
    return { count: found, nodes };
  }

  /** Случайное разбиение поля на связные области без повторов цифр. */
  function randomCages(solution, sizeWeights) {
    const sizes = [];
    for (let i = 0; i < sizeWeights.length; i += 1) {
      const size = sizeWeights[i][0];
      const weight = sizeWeights[i][1];
      for (let w = 0; w < weight; w += 1) sizes.push(size);
    }
    const cageOf = new Array(81).fill(-1);
    const cages = [];
    const order = [];
    for (let i = 0; i < 81; i += 1) order.push(i);
    shuffle(order);

    for (let oi = 0; oi < order.length; oi += 1) {
      const start = order[oi];
      if (cageOf[start] !== -1) continue;
      const target = sizes[randomInt(sizes.length)];
      const ci = cages.length;
      const cage = [start];
      cageOf[start] = ci;
      const digits = new Set([solution[start]]);
      const frontier = [];
      for (let k = 0; k < NEIGHBORS[start].length; k += 1) {
        const n = NEIGHBORS[start][k];
        if (cageOf[n] === -1 && !digits.has(solution[n])) frontier.push(n);
      }
      while (cage.length < target && frontier.length) {
        const pick = randomInt(frontier.length);
        const n = frontier[pick];
        frontier.splice(pick, 1);
        if (cageOf[n] !== -1 || digits.has(solution[n])) continue;
        cageOf[n] = ci;
        cage.push(n);
        digits.add(solution[n]);
        for (let k = 0; k < NEIGHBORS[n].length; k += 1) {
          const nb = NEIGHBORS[n][k];
          if (cageOf[nb] === -1 && !digits.has(solution[nb]) && frontier.indexOf(nb) === -1) {
            frontier.push(nb);
          }
        }
      }
      cages.push(cage);
    }
    return cages;
  }

  /** Открывает случайные цифры: не меньше perBox в каждом блоке 3x3. */
  function pickGivens(solution, perBox) {
    const givens = new Array(81).fill(0);
    for (let box = 0; box < 9; box += 1) {
      const br = Math.floor(box / 3);
      const bc = box % 3;
      const cells = [];
      for (let r = 0; r < 3; r += 1) {
        for (let c = 0; c < 3; c += 1) {
          cells.push((br * 3 + r) * 9 + (bc * 3 + c));
        }
      }
      shuffle(cells);
      for (let k = 0; k < perBox && k < cells.length; k += 1) {
        givens[cells[k]] = solution[cells[k]];
      }
    }
    return givens;
  }

  /**
   * Возвращает { solution, cages: [{cells, sum}], puzzle: массив 81 }.
   * puzzle — открытые цифры (остальные 0).
   */
  function makeKillerPuzzle() {
    const cfg = KILLER_CONFIG;
    let solution = null;
    let cages = null;
    let givens = null;

    for (let attempt = 0; attempt < cfg.attempts; attempt += 1) {
      solution = generateSolution();
      const raw = randomCages(solution, cfg.weights);
      cages = raw.map((cells) => {
        let sum = 0;
        for (let k = 0; k < cells.length; k += 1) sum += solution[cells[k]];
        return { cells, sum };
      });
      givens = pickGivens(solution, cfg.givensPerBox);
      const result = countKillerSolutions(cages, 2, cfg.budget, givens);
      if (result.count === 1) {
        return { mode: 'killer', difficulty: 'medium', solution, puzzle: givens, cages };
      }
    }

    // Если с первого раза доказать единственность не вышло — открываем ещё клетки.
    const hidden = [];
    for (let i = 0; i < 81; i += 1) if (!givens[i]) hidden.push(i);
    shuffle(hidden);
    while (hidden.length) {
      const idx = hidden.pop();
      givens[idx] = solution[idx];
      const result = countKillerSolutions(cages, 2, cfg.budget * 4, givens);
      if (result.count === 1) break;
    }
    return { mode: 'killer', difficulty: 'medium', solution, puzzle: givens, cages };
  }

  // ---------- проверки (используются в тестах и приложении) ----------

  /** Массив конфликтующих клеток: повторы в строке/столбце/блоке и в областях. */
  function findConflicts(board, cages) {
    const bad = new Set();
    for (let i = 0; i < 81; i += 1) {
      const value = board[i];
      if (!value) continue;
      const peers = PEERS[i];
      for (let k = 0; k < peers.length; k += 1) {
        const j = peers[k];
        if (board[j] === value) {
          bad.add(i);
          bad.add(j);
        }
      }
    }
    if (cages) {
      for (let ci = 0; ci < cages.length; ci += 1) {
        const seen = new Set();
        const cells = cages[ci].cells;
        for (let k = 0; k < cells.length; k += 1) {
          const value = board[cells[k]];
          if (!value) continue;
          if (seen.has(value)) bad.add(cells[k]);
          seen.add(value);
        }
      }
    }
    return bad;
  }

  function cageSumsOk(board, cages) {
    if (!cages) return true;
    for (let ci = 0; ci < cages.length; ci += 1) {
      let sum = 0;
      const cells = cages[ci].cells;
      for (let k = 0; k < cells.length; k += 1) sum += board[cells[k]];
      if (sum !== cages[ci].sum) return false;
    }
    return true;
  }

  function isSolved(board, cages) {
    for (let i = 0; i < 81; i += 1) if (!board[i]) return false;
    return findConflicts(board, cages).size === 0 && cageSumsOk(board, cages);
  }

  const Engine = {
    FULL_MASK,
    DIFFICULTIES,
    KILLER_CONFIG,
    ROW_OF,
    COL_OF,
    BOX_OF,
    PEERS,
    NEIGHBORS,
    generateSolution,
    countSolutions,
    makePuzzle,
    makeClassicPuzzle,
    countKillerSolutions,
    randomCages,
    pickGivens,
    makeKillerPuzzle,
    findConflicts,
    cageSumsOk,
    isSolved,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Engine;
  }
  root.SudokuEngine = Engine;
}(typeof globalThis !== 'undefined' ? globalThis : this));
