/* Интерфейс и логика игры «Судоку» для мобильных устройств (PWA).
 * Генерация полей вынесена в worker.js (с запасным вариантом в основном потоке).
 */
(function () {
  'use strict';

  const Engine = window.SudokuEngine;
  const SAVE_KEY = 'sudoku-ios-save-v1';
  const SAVE_VERSION = 1;
  const MAX_LIVES = 3;
  const DIFFICULTIES = Engine.DIFFICULTIES;
  const LIFE_FORMS = ['жизнь', 'жизни', 'жизней'];

  const ICONS = {
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="m8 12.3 2.7 2.7 5.4-5.6"></path></svg>',
    cross: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="m9 9 6 6m0-6-6 6"></path></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.7-4.6L4 8"></path><path d="M4 4v4h4"></path><path d="M4 13a8 8 0 0 0 14.7 4.6L20 16"></path><path d="M20 20v-4h-4"></path></svg>',
    alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.2 2.9 19a1 1 0 0 0 .9 1.5h16.4a1 1 0 0 0 .9-1.5L12 3.2Z"></path><path d="M12 9.2v4.6"></path><path d="M12 17.2h.01"></path></svg>',
  };

  // ---------- DOM ----------

  const $ = (id) => document.getElementById(id);

  const welcomeScreen = $('welcomeScreen');
  const continueBtn = $('continueBtn');
  const continueMeta = $('continueMeta');
  const modeCards = Array.from(document.querySelectorAll('.mode-card'));
  const installBtn = $('installBtn');
  const iosInstallHint = $('iosInstallHint');

  const gameScreen = $('gameScreen');
  const backBtn = $('backBtn');
  const gameTitle = $('gameTitle');
  const gameMeta = $('gameMeta');
  const timerEl = $('timer');
  const livesEl = $('lives');
  const difficultyRow = $('difficultyRow');
  const segBtns = Array.from(document.querySelectorAll('.seg-btn'));
  const killerHint = $('killerHint');
  const boardEl = $('board');
  const cellsEl = $('cells');
  const cageDashed = $('cageDashed');
  const gridThin = $('gridThin');
  const gridThick = $('gridThick');
  const cageSelected = $('cageSelected');
  const numberPad = $('numberPad');
  const eraseKey = $('eraseKey');
  const newGameBtn = $('newGameBtn');
  const clearBtn = $('clearBtn');
  const statusEl = $('status');

  const loadingEl = $('loading');
  const loadingTitle = $('loadingTitle');
  const loadingText = $('loadingText');

  const modalRoot = $('modalRoot');
  const modalBackdrop = $('modalBackdrop');
  const modalCard = modalRoot.querySelector('.modal-card');
  const modalIcon = $('modalIcon');
  const modalTitle = $('modalTitle');
  const modalText = $('modalText');
  const modalActions = $('modalActions');

  // ---------- Состояние ----------

  let state = null;       // текущая партия на экране игры
  let savedIdle = null;   // сохранённая незавершённая партия, с которой можно продолжить
  let cellEls = [];
  let keyEls = new Map();
  let statusState = { text: '', tone: 'muted' };
  let modalState = null;
  let modalReturnFocus = null;
  let deferredInstallPrompt = null;
  let timerIntervalId = null;
  let lastBoardStateSerialized = 0;

  const ui = {
    screen: 'welcome',
    generating: false,
    generationSeq: 0,
    loading: false,
  };

  // ---------- Утилиты ----------

  function formatTime(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0');
  }

  function plural(n, forms) {
    const abs = Math.abs(n) % 100;
    if (abs >= 11 && abs <= 14) return forms[2];
    const last = abs % 10;
    if (last === 1) return forms[0];
    if (last >= 2 && last <= 4) return forms[1];
    return forms[2];
  }

  function modeLabel(mode) {
    return mode === 'killer' ? 'Судоку Киллер' : 'Судоку';
  }

  function describeSaved(saved, withDifficulty) {
    if (!saved) return '';
    const parts = [modeLabel(saved.mode)];
    if (saved.mode === 'classic' && withDifficulty !== false) {
      parts.push(DIFFICULTIES[saved.difficulty].label);
    }
    parts.push(formatTime(saved.elapsedMs));
    return parts.join(' · ');
  }

  function isCellArray(value) {
    if (!Array.isArray(value) || value.length !== 81) return false;
    for (let i = 0; i < 81; i += 1) {
      const v = value[i];
      if (!Number.isInteger(v) || v < 0 || v > 9) return false;
    }
    return true;
  }

  function buildCageOf(cages) {
    const cageOf = new Array(81).fill(0);
    for (let ci = 0; ci < cages.length; ci += 1) {
      const cells = cages[ci].cells;
      for (let k = 0; k < cells.length; k += 1) cageOf[cells[k]] = ci;
    }
    return cageOf;
  }

  function normalizeCages(raw) {
    if (!Array.isArray(raw) || raw.length === 0) return null;
    const result = [];
    for (let ci = 0; ci < raw.length; ci += 1) {
      const cage = raw[ci];
      if (!cage || !Array.isArray(cage.cells) || !Number.isInteger(cage.sum)) return null;
      result.push({ cells: cage.cells.slice(), sum: cage.sum });
    }
    return result;
  }

  function validateCages(cages) {
    if (!cages || !cages.length) return false;
    const seen = new Array(81).fill(false);
    for (let ci = 0; ci < cages.length; ci += 1) {
      const cage = cages[ci];
      if (!Array.isArray(cage.cells) || !cage.cells.length || cage.cells.length > 9) return false;
      if (!Number.isInteger(cage.sum) || cage.sum < 1 || cage.sum > 45) return false;
      for (let k = 0; k < cage.cells.length; k += 1) {
        const idx = cage.cells[k];
        if (!Number.isInteger(idx) || idx < 0 || idx > 80 || seen[idx]) return false;
        seen[idx] = true;
      }
    }
    for (let i = 0; i < 81; i += 1) if (!seen[i]) return false;
    return true;
  }

  // ---------- Построение поля ----------

  function buildBoard() {
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < 81; i += 1) {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'cell';
      cell.dataset.index = String(i);
      cell.setAttribute('role', 'gridcell');

      const sum = document.createElement('span');
      sum.className = 'cell-cage-sum';
      sum.hidden = true;
      sum.setAttribute('aria-hidden', 'true');

      const val = document.createElement('span');
      val.className = 'cell-value';

      cell.appendChild(sum);
      cell.appendChild(val);
      cell.addEventListener('click', () => onCellClick(i));
      cellEls.push(cell);
      fragment.appendChild(cell);
    }
    cellsEl.appendChild(fragment);

    // Тонкие и толстые линии сетки в координатах 0..9 (viewBox="0 0 9 9").
    const thin = [];
    const thick = [];
    for (let k = 1; k <= 8; k += 1) {
      const segment = 'M' + k + ' 0V9M0 ' + k + 'H9';
      if (k % 3 === 0) thick.push(segment);
      else thin.push(segment);
    }
    gridThin.setAttribute('d', thin.join(''));
    gridThick.setAttribute('d', thick.join(''));
  }

  function buildCagePath(cageOf, only) {
    let d = '';
    for (let i = 0; i < 81; i += 1) {
      if (only !== null && cageOf[i] !== only) continue;
      const r = Math.floor(i / 9);
      const c = i % 9;
      const here = cageOf[i];
      if (r > 0 && cageOf[i - 9] !== here) d += 'M' + c + ' ' + r + 'H' + (c + 1);
      if (r < 8 && cageOf[i + 9] !== here) d += 'M' + c + ' ' + (r + 1) + 'H' + (c + 1);
      if (c > 0 && cageOf[i - 1] !== here) d += 'M' + c + ' ' + r + 'V' + (r + 1);
      if (c < 8 && cageOf[i + 1] !== here) d += 'M' + (c + 1) + ' ' + r + 'V' + (r + 1);
    }
    return d;
  }

  // ---------- Таймер ----------

  function timerElapsedMs() {
    if (!state) return 0;
    return state.timerBaseMs + (state.activeSince !== null ? Math.max(0, Date.now() - state.activeSince) : 0);
  }

  function resumeTimer() {
    if (state && state.activeSince === null && !state.solved && !state.gameOver) {
      state.activeSince = Date.now();
    }
  }

  function pauseTimer() {
    if (state && state.activeSince !== null) {
      state.timerBaseMs += Math.max(0, Date.now() - state.activeSince);
      state.activeSince = null;
    }
  }

  function updateTimerDisplay(force) {
    const text = formatTime(timerElapsedMs());
    if (force || timerEl.textContent !== text) {
      timerEl.textContent = text;
      timerEl.setAttribute('aria-label', 'Время партии: ' + text);
    }
  }

  function startTimerLoop() {
    if (timerIntervalId !== null) return;
    timerIntervalId = window.setInterval(() => {
      if (ui.screen !== 'game' || !state || state.activeSince === null) return;
      updateTimerDisplay();
      if (state.solved || state.gameOver) return;
      const seconds = Math.floor(timerElapsedMs() / 1000);
      if (seconds > 0 && seconds % 5 === 0 && seconds !== lastBoardStateSerialized) {
        lastBoardStateSerialized = seconds;
        persistState(true);
      }
    }, 200);
  }

  // ---------- Сохранение ----------

  function parseSaved(raw) {
    let data;
    try {
      data = JSON.parse(raw);
    } catch (err) {
      return null;
    }
    if (!data || typeof data !== 'object' || data.v !== SAVE_VERSION) return null;

    const mode = data.mode === 'killer' ? 'killer' : data.mode === 'classic' ? 'classic' : null;
    if (!mode) return null;
    const difficulty = mode === 'killer' ? 'medium' : (DIFFICULTIES[data.difficulty] ? data.difficulty : null);
    if (!difficulty) return null;

    if (!isCellArray(data.puzzle) || !isCellArray(data.board) || !isCellArray(data.solution)) return null;
    for (let i = 0; i < 81; i += 1) {
      const given = data.puzzle[i];
      if (given && given !== data.solution[i]) return null;
      if (given && data.board[i] !== given) return null;
    }

    let cages = null;
    if (mode === 'killer') {
      cages = normalizeCages(data.cages);
      if (!cages || !validateCages(cages)) return null;
      if (data.cages.some((cage) => cage.cells.some((idx) => !Number.isInteger(idx) || idx < 0 || idx > 80))) return null;
    }

    const livesRaw = data.lives;
    const lives = Number.isInteger(livesRaw) ? Math.max(0, Math.min(MAX_LIVES, livesRaw)) : MAX_LIVES;
    const solved = Boolean(data.solved);
    const gameOver = Boolean(data.gameOver) || lives <= 0;
    const elapsedMs = (typeof data.elapsedMs === 'number' && Number.isFinite(data.elapsedMs) && data.elapsedMs >= 0)
      ? data.elapsedMs
      : 0;

    return {
      v: SAVE_VERSION,
      mode,
      difficulty,
      puzzle: data.puzzle.slice(),
      board: data.board.slice(),
      solution: data.solution.slice(),
      cages,
      solved,
      gameOver,
      lives: gameOver && lives > 0 ? 0 : lives,
      maxLives: MAX_LIVES,
      elapsedMs,
      active: Boolean(data.active),
      finished: solved || gameOver,
    };
  }

  function loadSaved() {
    let raw = null;
    try {
      raw = window.localStorage.getItem(SAVE_KEY);
    } catch (err) {
      return null;
    }
    if (!raw) return null;
    const parsed = parseSaved(raw);
    if (!parsed) {
      try {
        window.localStorage.removeItem(SAVE_KEY);
      } catch (err) {
        // Хранилище недоступно — просто играем без сохранения.
      }
      return null;
    }
    return parsed;
  }

  function persistState(active) {
    if (!state) return;
    const payload = {
      v: SAVE_VERSION,
      mode: state.mode,
      difficulty: state.difficulty,
      puzzle: state.puzzle,
      board: state.board,
      solution: state.solution,
      cages: state.cages,
      solved: state.solved,
      gameOver: state.gameOver,
      lives: state.lives,
      elapsedMs: Math.round(timerElapsedMs()),
      active: Boolean(active),
      savedAt: Date.now(),
    };
    try {
      window.localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
    } catch (err) {
      // Переполнение или приватный режим — не мешаем игре.
    }
  }

  function clearSaved() {
    try {
      window.localStorage.removeItem(SAVE_KEY);
    } catch (err) {
      // ignore
    }
  }

  function restoreState(saved) {
    const cages = saved.cages ? saved.cages.map((cage) => ({ cells: cage.cells.slice(), sum: cage.sum })) : null;
    state = {
      mode: saved.mode,
      difficulty: saved.difficulty,
      puzzle: saved.puzzle.slice(),
      board: saved.board.slice(),
      solution: saved.solution.slice(),
      cages,
      cageOf: cages ? buildCageOf(cages) : null,
      sumCells: cages ? cages.map((cage) => Math.min.apply(null, cage.cells)) : null,
      selected: null,
      solved: Boolean(saved.solved),
      gameOver: Boolean(saved.gameOver),
      lives: saved.lives,
      maxLives: MAX_LIVES,
      timerBaseMs: saved.elapsedMs,
      activeSince: null,
      lastTimerSaveSec: Math.floor(saved.elapsedMs / 1000),
    };
    lastBoardStateSerialized = Math.floor(saved.elapsedMs / 1000);
  }

  // ---------- Генерация поля ----------

  function nextPaint() {
    return new Promise((resolve) => {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => resolve());
      });
    });
  }

  function generateInWorker(mode, difficulty) {
    return new Promise((resolve, reject) => {
      let worker;
      try {
        worker = new Worker('worker.js');
      } catch (err) {
        reject(err);
        return;
      }

      let done = false;
      const finish = (callback, value) => {
        if (done) return;
        done = true;
        window.clearTimeout(timeoutId);
        worker.terminate();
        callback(value);
      };
      const timeoutId = window.setTimeout(() => {
        finish(reject, new Error('Генератор не ответил вовремя'));
      }, 25000);

      worker.onmessage = (event) => {
        const data = event.data;
        if (data && data.ok) finish(resolve, data.result);
        else finish(reject, new Error(data && data.error ? data.error : 'Ошибка генератора'));
      };
      worker.onerror = (event) => {
        finish(reject, new Error(event && event.message ? event.message : 'Ошибка Web Worker'));
      };
      worker.postMessage({ mode, difficulty });
    });
  }

  async function generatePuzzle(mode, difficulty) {
    try {
      const result = await generateInWorker(mode, difficulty);
      if (!result || !Array.isArray(result.solution) || !Array.isArray(result.puzzle) || result.puzzle.length !== 81) {
        throw new Error('Некорректный ответ генератора');
      }
      return result;
    } catch (err) {
      // Запасной путь: считаем в основном потоке (например, если worker не загрузился).
      console.warn('Web Worker недоступен, генерирую поле в основном потоке:', err);
      await new Promise((resolve) => window.setTimeout(resolve, 30));
      return mode === 'killer' ? Engine.makeKillerPuzzle() : Engine.makeClassicPuzzle(difficulty);
    }
  }

  function setLoading(visible, mode) {
    ui.loading = Boolean(visible);
    loadingEl.hidden = !visible;
    if (visible) {
      if (mode === 'killer') {
        loadingTitle.textContent = 'Составляю судоку киллер…';
        loadingText.textContent = 'Подбираю области и проверяю единственность решения';
      } else {
        loadingTitle.textContent = 'Генерирую новое поле…';
        loadingText.textContent = 'Проверяю, что решение единственное';
      }
    }
  }

  function applyGeneratedGame(data, mode, difficulty) {
    const puzzle = data.puzzle.map(Number);
    const solution = data.solution.map(Number);
    if (puzzle.length !== 81 || solution.length !== 81) throw new Error('Поле неверного размера');
    if (!isCellArray(puzzle) || !isCellArray(solution)) throw new Error('Некорректные значения поля');

    let cages = null;
    if (mode === 'killer') {
      cages = normalizeCages(data.cages);
      if (!cages || !validateCages(cages)) throw new Error('Некорректные области киллер-судоку');
    }

    state = {
      mode,
      difficulty: mode === 'killer' ? 'medium' : difficulty,
      puzzle,
      board: puzzle.slice(),
      solution,
      cages,
      cageOf: cages ? buildCageOf(cages) : null,
      sumCells: cages ? cages.map((cage) => Math.min.apply(null, cage.cells)) : null,
      selected: null,
      solved: false,
      gameOver: false,
      lives: MAX_LIVES,
      maxLives: MAX_LIVES,
      timerBaseMs: 0,
      // Если генерация закончилась, пока вкладка была скрыта, таймер
      // запустится только при возврате на экран (см. onVisibilityChange).
      activeSince: document.visibilityState === 'hidden' ? null : Date.now(),
      lastTimerSaveSec: 0,
    };
    savedIdle = null;
    lastBoardStateSerialized = 0;
    ui.screen = 'game';
    welcomeScreen.hidden = true;
    gameScreen.hidden = false;

    setStatus('Выбери клетку и впиши цифру', 'info');
    renderGame();
    updateTimerDisplay(true);
    window.scrollTo(0, 0);
  }

  async function startNewGame(mode, difficulty) {
    if (ui.generating) return;
    const safeMode = mode === 'killer' ? 'killer' : 'classic';
    const safeDifficulty = safeMode === 'killer'
      ? 'medium'
      : (DIFFICULTIES[difficulty] ? difficulty : 'medium');

    const seq = (ui.generationSeq += 1);
    ui.generating = true;
    if (ui.screen === 'game' && state) pauseTimer();
    setLoading(true, safeMode);

    try {
      await nextPaint();
      const data = await generatePuzzle(safeMode, safeDifficulty);
      if (seq !== ui.generationSeq) return;
      applyGeneratedGame(data, safeMode, safeDifficulty);
      ui.generating = false;
      setLoading(false);
      persistState(true);
    } catch (err) {
      console.error('Не удалось сгенерировать поле:', err);
      if (seq !== ui.generationSeq) return;
      ui.generating = false;
      setLoading(false);

      const errorInfo = {
        tone: 'danger',
        icon: ICONS.alert,
        title: 'Не удалось создать поле',
        dismissible: true,
      };
      if (ui.screen === 'game' && state) {
        if (state.solved || state.gameOver) {
          openModal(Object.assign({}, errorInfo, {
            text: 'Попробуй ещё раз или вернись к режимам.',
            actions: [
              { label: 'Попробовать снова', kind: 'primary', onClick: () => startNewGame(safeMode, safeDifficulty) },
              { label: 'К режимам', kind: 'secondary', onClick: goWelcome },
            ],
          }));
        } else {
          resumeTimer();
          openModal(Object.assign({}, errorInfo, {
            text: 'Попробуй нажать «Новая игра» ещё раз.',
            actions: [{ label: 'Понятно', kind: 'primary' }],
          }));
        }
      } else {
        openModal(Object.assign({}, errorInfo, {
          text: 'Попробуй ещё раз.',
          actions: [{ label: 'Понятно', kind: 'primary' }],
        }));
      }
    }
  }

  // ---------- Переходы между экранами ----------

  function showGameScreen() {
    ui.screen = 'game';
    welcomeScreen.hidden = true;
    gameScreen.hidden = false;
    lastBoardStateSerialized = Math.floor(timerElapsedMs() / 1000);
    setStatus('', 'muted');
    renderGame();
    updateTimerDisplay(true);
    window.scrollTo(0, 0);
  }

  function refreshWelcome() {
    if (savedIdle && !savedIdle.finished) {
      continueBtn.hidden = false;
      continueMeta.textContent = describeSaved(savedIdle, savedIdle.mode === 'classic');
    } else {
      continueBtn.hidden = true;
      continueMeta.textContent = '';
    }
    refreshInstallUI();
  }

  function goWelcome() {
    if (ui.generating) return;

    if (ui.screen === 'game' && state) {
      pauseTimer();
      if (!state.solved && !state.gameOver) {
        persistState(false);
        savedIdle = loadSaved();
        if (savedIdle && savedIdle.finished) savedIdle = null;
      } else {
        clearSaved();
        savedIdle = null;
      }
    }

    state = null;
    ui.screen = 'welcome';
    gameScreen.hidden = true;
    welcomeScreen.hidden = false;
    refreshWelcome();
    window.scrollTo(0, 0);
  }

  function continueSavedGame() {
    if (ui.generating) return;
    if (!savedIdle) savedIdle = loadSaved();
    if (!savedIdle || savedIdle.finished) {
      savedIdle = null;
      refreshWelcome();
      return;
    }
    restoreState(savedIdle);
    savedIdle = null;
    showGameScreen();
    resumeTimer();
    updateTimerDisplay(true);
    persistState(true);
  }

  // ---------- Модальные окна ----------

  function openModal(options) {
    modalState = options || {};
    const tone = modalState.tone || 'info';
    modalTitle.textContent = modalState.title || '';
    modalText.textContent = modalState.text || '';
    modalIcon.className = 'modal-icon ' + tone;
    modalIcon.innerHTML = modalState.icon || '';
    modalActions.innerHTML = '';

    (modalState.actions || []).forEach((action) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn ' + (
        action.kind === 'danger' ? 'btn-danger' : action.kind === 'secondary' ? 'btn-secondary' : 'btn-primary'
      );
      button.textContent = action.label;
      if (action.id) button.id = action.id;
      button.addEventListener('click', () => {
        const callback = action.onClick;
        closeModal();
        if (callback) callback();
      });
      modalActions.appendChild(button);
    });

    const active = document.activeElement;
    modalReturnFocus = active && typeof active.focus === 'function' ? active : null;
    modalRoot.hidden = false;
    document.body.classList.add('modal-open');

    window.requestAnimationFrame(() => {
      if (modalRoot.hidden) return;
      const first = modalActions.querySelector('button');
      if (first) {
        try {
          first.focus({ preventScroll: true });
        } catch (err) {
          first.focus();
        }
      }
    });
  }

  function closeModal() {
    if (modalRoot.hidden) return;
    modalRoot.hidden = true;
    document.body.classList.remove('modal-open');
    const restore = modalReturnFocus;
    modalState = null;
    modalReturnFocus = null;
    if (restore && document.contains(restore) && typeof restore.focus === 'function') {
      const hiddenParent = restore.closest('[hidden]');
      if (!hiddenParent) {
        try {
          restore.focus({ preventScroll: true });
        } catch (err) {
          // ignore
        }
      }
    }
  }

  function trapModalFocus(event) {
    const focusable = Array.from(modalActions.querySelectorAll('button:not([disabled])'));
    if (!focusable.length) {
      event.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || !modalActions.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !modalActions.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  function modalIsDismissible() {
    return !modalState || modalState.dismissible !== false;
  }

  // ---------- Отображение игры ----------

  function setStatus(text, tone) {
    statusState = { text: text || '', tone: tone || 'muted' };
    statusEl.textContent = statusState.text;
    statusEl.className = 'status' + (statusState.text ? ' ' + statusState.tone : '');
  }

  function renderLives() {
    let html = '';
    for (let k = 0; k < state.maxLives; k += 1) {
      html += '<svg class="heart' + (k < state.lives ? '' : ' empty') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#i-heart"></use></svg>';
    }
    livesEl.innerHTML = html;
    livesEl.setAttribute('aria-label', 'Жизни: ' + state.lives + ' из ' + state.maxLives);
  }

  function cageSumState(cage) {
    let filled = 0;
    let sum = 0;
    for (let k = 0; k < cage.cells.length; k += 1) {
      const value = state.board[cage.cells[k]];
      if (value) {
        filled += 1;
        sum += value;
      }
    }
    if (filled === cage.cells.length) return sum === cage.sum ? 'ok' : 'bad';
    if (sum > cage.sum) return 'bad';
    return 'normal';
  }

  function cellAriaLabel(index, value, given, isWrong, isConflict, killer) {
    const row = Math.floor(index / 9) + 1;
    const col = (index % 9) + 1;
    let label = 'Строка ' + row + ', столбец ' + col + ': ';
    if (!value) label += 'пусто';
    else if (given) label += value + ', открытая цифра';
    else label += value + ', введено';
    if (isWrong) label += ', ошибка';
    else if (isConflict) label += ', конфликт';
    if (killer) {
      const ci = state.cageOf[index];
      if (state.sumCells[ci] === index) label += ', область с суммой ' + state.cages[ci].sum;
    }
    return label;
  }

  function renderGame(options) {
    if (!state) return;
    const opts = options || {};
    const killer = state.mode === 'killer';
    const board = state.board;
    const conflicts = Engine.findConflicts(board, state.cages);
    const selected = state.selected;
    const selectedValue = selected !== null && !killer ? board[selected] : 0;
    const selectedCage = selected !== null && killer && state.cageOf ? state.cageOf[selected] : null;
    const peers = selected !== null && !killer ? new Set(Engine.PEERS[selected]) : null;

    boardEl.classList.toggle('killer', killer);
    boardEl.classList.toggle('solved', Boolean(state.solved));

    gameTitle.textContent = killer ? 'Судоку Киллер' : 'Судоку';
    gameMeta.textContent = killer ? 'Средняя сложность' : DIFFICULTIES[state.difficulty].label;
    document.title = killer ? 'Судоку Киллер' : 'Судоку · ' + DIFFICULTIES[state.difficulty].label;

    difficultyRow.hidden = killer;
    killerHint.hidden = !killer;
    segBtns.forEach((button) => {
      const active = !killer && button.dataset.difficulty === state.difficulty;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    renderLives();

    for (let i = 0; i < 81; i += 1) {
      const cell = cellEls[i];
      const value = board[i];
      const given = state.puzzle[i] !== 0;
      const isSelected = selected === i;
      const isPeer = peers ? peers.has(i) : false;
      const isSame = Boolean(selectedValue) && value === selectedValue;
      const isCageMate = Boolean(killer && selectedCage !== null && state.cageOf[i] === selectedCage);
      const isWrong = value !== 0 && !given && value !== state.solution[i];
      const isConflict = conflicts.has(i);

      let className = 'cell';
      if (given) className += ' given';
      if (isPeer) className += ' peer';
      if (isSame) className += ' same';
      if (isCageMate) className += ' cage-mate';
      if (isSelected) className += ' selected';
      if (isWrong) className += ' wrong';
      if (isConflict) className += ' conflict';
      cell.className = className;
      if (opts.shake === i) cell.classList.add('shake');

      const sumEl = cell.firstElementChild;
      const valueEl = cell.lastElementChild;

      const newText = value ? String(value) : '';
      if (valueEl.textContent !== newText) valueEl.textContent = newText;
      valueEl.className = 'cell-value' + (opts.pop === i ? ' pop' : '');

      if (killer) {
        const ci = state.cageOf[i];
        if (state.sumCells[ci] === i) {
          sumEl.hidden = false;
          const sumText = String(state.cages[ci].sum);
          if (sumEl.textContent !== sumText) sumEl.textContent = sumText;
          const sumState = cageSumState(state.cages[ci]);
          sumEl.className = 'cell-cage-sum' + (sumState === 'ok' ? ' ok' : sumState === 'bad' ? ' bad' : '');
        } else {
          sumEl.hidden = true;
          sumEl.textContent = '';
          sumEl.className = 'cell-cage-sum';
        }
      } else if (!sumEl.hidden) {
        sumEl.hidden = true;
        sumEl.textContent = '';
        sumEl.className = 'cell-cage-sum';
      }

      cell.setAttribute('aria-label', cellAriaLabel(i, value, given, isWrong, isConflict, killer));
      cell.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    }

    if (killer) {
      cageDashed.setAttribute('d', buildCagePath(state.cageOf, null));
      cageSelected.setAttribute(
        'd',
        selectedCage !== null && !state.gameOver ? buildCagePath(state.cageOf, selectedCage) : ''
      );
    } else {
      cageDashed.setAttribute('d', '');
      cageSelected.setAttribute('d', '');
    }

    keyEls.forEach((button, digit) => {
      button.classList.toggle('active', Boolean(selectedValue) && selectedValue === digit);
    });

    updateTimerDisplay();
  }

  // ---------- Игровые действия ----------

  function hasPlayerDigits() {
    if (!state) return false;
    for (let i = 0; i < 81; i += 1) {
      if (state.board[i] && !state.puzzle[i]) return true;
    }
    return false;
  }

  function selectCell(index) {
    if (ui.generating || !state || ui.screen !== 'game' || state.solved || state.gameOver) return;
    if (statusState.tone === 'info') setStatus('', 'muted');
    state.selected = index;
    renderGame();
  }

  function onCellClick(index) {
    selectCell(index);
  }

  function moveSelection(key) {
    if (ui.generating || !state || ui.screen !== 'game' || state.solved || state.gameOver) return;
    if (state.selected === null) {
      selectCell(0);
      return;
    }
    let row = Math.floor(state.selected / 9);
    let col = state.selected % 9;
    if (key === 'ArrowLeft') col = (col + 8) % 9;
    else if (key === 'ArrowRight') col = (col + 1) % 9;
    else if (key === 'ArrowUp') row = (row + 8) % 9;
    else if (key === 'ArrowDown') row = (row + 1) % 9;
    if (statusState.tone === 'info') setStatus('', 'muted');
    state.selected = row * 9 + col;
    renderGame();
  }

  function showWinModal() {
    const time = formatTime(timerElapsedMs());
    const mode = state.mode;
    const difficulty = state.difficulty;
    openModal({
      tone: 'win',
      icon: ICONS.check,
      dismissible: false,
      title: 'Готово!',
      text: mode === 'killer' ? 'Судоку Киллер решён за ' + time + '.' : 'Судоку решён за ' + time + '.',
      actions: [
        { label: 'Новая игра', kind: 'primary', onClick: () => startNewGame(mode, difficulty) },
        { label: 'К режимам', kind: 'secondary', onClick: goWelcome },
      ],
    });
  }

  function showGameOverModal() {
    const mode = state.mode;
    const difficulty = state.difficulty;
    openModal({
      tone: 'danger',
      icon: ICONS.cross,
      dismissible: false,
      title: 'Ты допустил 3 ошибки.',
      text: 'Попробуй снова! Для тебя будет сгенерировано новое поле.',
      actions: [
        { label: 'Начать заново', kind: 'primary', onClick: () => startNewGame(mode, difficulty) },
        { label: 'К режимам', kind: 'secondary', onClick: goWelcome },
      ],
    });
  }

  function enterDigit(digit) {
    if (ui.generating || !state || ui.screen !== 'game' || state.solved || state.gameOver) return;
    const idx = state.selected;
    if (idx === null) {
      setStatus('Сначала выбери клетку', 'info');
      return;
    }
    if (state.puzzle[idx]) {
      setStatus('Эта цифра — часть условия', 'info');
      return;
    }
    // Повторное нажатие той же цифры ничего не меняет и не отнимает жизнь.
    if (state.board[idx] === digit) return;

    state.board[idx] = digit;

    if (digit !== state.solution[idx]) {
      state.lives = Math.max(0, state.lives - 1);
      setStatus(
        'Ошибка! Осталось ' + state.lives + ' ' + plural(state.lives, LIFE_FORMS),
        'error'
      );
      if (state.lives <= 0) {
        state.gameOver = true;
        pauseTimer();
        renderGame({ shake: idx });
        persistState(true);
        showGameOverModal();
        return;
      }
      renderGame({ shake: idx });
      persistState(true);
      return;
    }

    if (Engine.isSolved(state.board, state.cages)) {
      state.solved = true;
      pauseTimer();
      setStatus('', 'muted');
      renderGame({ pop: idx });
      persistState(true);
      showWinModal();
      return;
    }

    const conflicts = Engine.findConflicts(state.board, state.cages);
    if (conflicts.size > 0) {
      setStatus('Есть совпадения в строке, столбце или блоке', 'warning');
    } else if (state.board.every((value) => value !== 0) && !Engine.cageSumsOk(state.board, state.cages)) {
      setStatus('Суммы в некоторых областях не сходятся', 'warning');
    } else {
      setStatus('', 'muted');
    }

    renderGame({ pop: idx });
    persistState(true);
  }

  function eraseSelected() {
    if (ui.generating || !state || ui.screen !== 'game' || state.solved || state.gameOver) return;
    const idx = state.selected;
    if (idx === null) {
      setStatus('Сначала выбери клетку', 'info');
      return;
    }
    if (state.puzzle[idx]) {
      setStatus('Эта цифра — часть условия', 'info');
      return;
    }
    if (!state.board[idx]) {
      setStatus('Клетка уже пуста', 'info');
      return;
    }
    state.board[idx] = 0;
    setStatus('', 'muted');
    renderGame();
    persistState(true);
  }

  function clearPlayerDigits() {
    if (!state || state.solved || state.gameOver) return;
    state.board = state.puzzle.slice();
    state.selected = null;
    setStatus('Цифры очищены — поле вернулось к исходному виду', 'info');
    renderGame();
    persistState(true);
  }

  function requestNewGame() {
    if (!state || ui.generating || ui.screen !== 'game' || state.solved || state.gameOver) return;
    const mode = state.mode;
    const difficulty = state.difficulty;
    if (!hasPlayerDigits()) {
      startNewGame(mode, difficulty);
      return;
    }
    openModal({
      tone: 'info',
      icon: ICONS.refresh,
      title: 'Начать новую игру?',
      text: 'Текущая партия будет потеряна.',
      dismissible: true,
      actions: [
        { label: 'Начать новую', kind: 'primary', onClick: () => startNewGame(mode, difficulty) },
        { label: 'Отмена', kind: 'secondary' },
      ],
    });
  }

  function requestClear() {
    if (!state || ui.generating || ui.screen !== 'game' || state.solved || state.gameOver) return;
    if (!hasPlayerDigits()) {
      setStatus('Стирать нечего — на поле только исходные цифры', 'info');
      return;
    }
    openModal({
      tone: 'info',
      icon: ICONS.refresh,
      title: 'Стереть введённые цифры?',
      text: 'На поле останутся только исходные цифры. Время и жизни не изменятся.',
      dismissible: true,
      actions: [
        { label: 'Стереть', kind: 'danger', onClick: clearPlayerDigits },
        { label: 'Отмена', kind: 'secondary' },
      ],
    });
  }

  function requestDifficulty(difficulty) {
    if (!state || ui.generating || ui.screen !== 'game' || state.mode !== 'classic' || state.solved || state.gameOver) return;
    if (!DIFFICULTIES[difficulty] || difficulty === state.difficulty) return;
    if (!hasPlayerDigits()) {
      startNewGame('classic', difficulty);
      return;
    }
    const label = DIFFICULTIES[difficulty].label;
    openModal({
      tone: 'info',
      icon: ICONS.refresh,
      title: 'Сменить сложность?',
      text: 'Начнётся новая партия: «' + label + '». Текущая партия будет потеряна.',
      dismissible: true,
      actions: [
        { label: 'Начать новую', kind: 'primary', onClick: () => startNewGame('classic', difficulty) },
        { label: 'Отмена', kind: 'secondary' },
      ],
    });
  }

  function onModeCardClick(mode) {
    if (ui.generating) return;
    if (mode !== 'classic' && mode !== 'killer') return;
    if (savedIdle && !savedIdle.finished) {
      openModal({
        tone: 'info',
        icon: ICONS.refresh,
        title: 'Начать новую игру?',
        text: 'Сохранённая партия («' + describeSaved(savedIdle, true) + '») будет потеряна.',
        dismissible: true,
        actions: [
          { label: 'Начать новую', kind: 'primary', onClick: () => startNewGame(mode, 'medium') },
          { label: 'Отмена', kind: 'secondary' },
        ],
      });
      return;
    }
    startNewGame(mode, 'medium');
  }

  // ---------- Клавиатура ----------

  function onKeyDown(event) {
    if (modalState) {
      if (event.key === 'Escape' && modalIsDismissible()) {
        event.preventDefault();
        closeModal();
      } else if (event.key === 'Tab') {
        trapModalFocus(event);
      }
      return;
    }
    if (ui.loading || ui.generating || ui.screen !== 'game' || !state) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (event.key.length === 1 && event.key >= '1' && event.key <= '9') {
      event.preventDefault();
      enterDigit(Number(event.key));
    } else if (event.key === 'Backspace' || event.key === 'Delete' || event.key === '0') {
      event.preventDefault();
      eraseSelected();
    } else if (event.key === 'Escape') {
      if (state.selected !== null && !state.solved && !state.gameOver) {
        if (statusState.tone === 'info') setStatus('', 'muted');
        state.selected = null;
        renderGame();
      }
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      moveSelection(event.key);
    }
  }

  // ---------- Видимость / жизненный цикл ----------

  function onVisibilityChange() {
    if (document.visibilityState === 'hidden') {
      if (ui.screen === 'game' && state) {
        pauseTimer();
        if (!ui.loading) persistState(true);
      }
    } else if (ui.screen === 'game' && state && !state.solved && !state.gameOver && !ui.loading) {
      resumeTimer();
      updateTimerDisplay(true);
    }
  }

  function onPageHide() {
    if (ui.screen === 'game' && state) {
      pauseTimer();
      if (!ui.loading) persistState(true);
    }
  }

  function onPageShow(event) {
    if (event.persisted && ui.screen === 'game' && state && !state.solved && !state.gameOver && !ui.loading) {
      resumeTimer();
      updateTimerDisplay(true);
    }
  }

  // ---------- PWA: установка и офлайн ----------

  function isStandalone() {
    try {
      return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    } catch (err) {
      return false;
    }
  }

  function isIOSDevice() {
    const ua = window.navigator.userAgent || '';
    const iPadOS = window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1;
    return /iPad|iPhone|iPod/.test(ua) || iPadOS;
  }

  function refreshInstallUI() {
    const standalone = isStandalone();
    const canPrompt = Boolean(deferredInstallPrompt) && !standalone;
    installBtn.hidden = !canPrompt;
    iosInstallHint.hidden = !(isIOSDevice() && !standalone);
  }

  async function installApp() {
    if (!deferredInstallPrompt) return;
    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    try {
      promptEvent.prompt();
      await promptEvent.userChoice;
    } catch (err) {
      console.warn('Не удалось показать установку приложения:', err);
    }
    refreshInstallUI();
  }

  function setupPwa() {
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      refreshInstallUI();
    });
    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      refreshInstallUI();
    });
    try {
      const media = window.matchMedia('(display-mode: standalone)');
      if (media.addEventListener) media.addEventListener('change', refreshInstallUI);
      else if (media.addListener) media.addListener(refreshInstallUI);
    } catch (err) {
      // ignore
    }
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('Service Worker не зарегистрирован:', err);
      });
    });
  }

  // ---------- Плашка хостинга в правом нижнем углу ----------

  // Бесплатный хостинг ship.page добавляет поверх страницы свою плашку
  // «Hosted on ship.page» (фиксированный элемент в правом нижнем углу).
  // Если такой чужой элемент есть, ставим на <html> класс has-bottom-overlay:
  // CSS оставит под плашку место, чтобы она не перекрывала кнопки и статус.
  // На своём хостинге, локально и после закрытия плашки класс снимается.
  function detectBottomOverlay() {
    let found = false;
    if (window.innerWidth <= 1023) {
      const isOurs = (el) => !el
        || el === document.body
        || el === document.documentElement
        || Boolean(el.closest('#app, #loading, #modalRoot'));
      for (let y = window.innerHeight - 10; y >= window.innerHeight - 116 && !found; y -= 12) {
        for (let x = window.innerWidth - 10; x >= window.innerWidth - 246; x -= 28) {
          if (x < 0 || y < 0) continue;
          const el = document.elementFromPoint(x, y);
          if (el && !isOurs(el)) {
            found = true;
            break;
          }
        }
      }
    }
    document.documentElement.classList.toggle('has-bottom-overlay', found);
  }

  function watchBottomOverlay() {
    let timer = null;
    const schedule = (delay) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(detectBottomOverlay, delay);
    };
    detectBottomOverlay();
    window.addEventListener('load', () => schedule(0));
    window.addEventListener('resize', () => schedule(80));
    window.addEventListener('orientationchange', () => schedule(200));
    // Плашку можно закрыть крестиком (клик внутри её shadow DOM тоже
    // всплывает до document) — после этого пересчитываем отступы.
    document.addEventListener('click', () => schedule(180), true);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') schedule(80);
    });
  }

  // ---------- События ----------

  function bindEvents() {
    modeCards.forEach((card) => {
      card.addEventListener('click', () => onModeCardClick(card.dataset.mode));
    });
    continueBtn.addEventListener('click', continueSavedGame);
    installBtn.addEventListener('click', installApp);

    backBtn.addEventListener('click', goWelcome);
    newGameBtn.addEventListener('click', requestNewGame);
    clearBtn.addEventListener('click', requestClear);

    numberPad.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.digit) enterDigit(Number(button.dataset.digit));
      else if (button.id === 'eraseKey') eraseSelected();
    });

    difficultyRow.addEventListener('click', (event) => {
      const button = event.target.closest('.seg-btn');
      if (!button) return;
      requestDifficulty(button.dataset.difficulty);
    });

    modalBackdrop.addEventListener('click', () => {
      if (modalIsDismissible()) closeModal();
    });

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
  }

  // ---------- Запуск ----------

  function init() {
    buildBoard();
    keyEls = new Map();
    numberPad.querySelectorAll('.key[data-digit]').forEach((button) => {
      keyEls.set(Number(button.dataset.digit), button);
    });
    bindEvents();
    setupPwa();
    watchBottomOverlay();
    startTimerLoop();

    const saved = loadSaved();
    if (saved && !saved.finished) {
      if (saved.active) {
        restoreState(saved);
        savedIdle = null;
        showGameScreen();
        resumeTimer();
        updateTimerDisplay(true);
      } else {
        state = null;
        savedIdle = saved;
        ui.screen = 'welcome';
        welcomeScreen.hidden = false;
        gameScreen.hidden = true;
        refreshWelcome();
      }
    } else {
      if (saved && saved.finished) clearSaved();
      state = null;
      savedIdle = null;
      ui.screen = 'welcome';
      welcomeScreen.hidden = false;
      gameScreen.hidden = true;
      refreshWelcome();
    }

    registerServiceWorker();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}());
