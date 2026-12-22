/* Web Worker: генерирует поле в фоне, чтобы интерфейс не подвисал. */
/* global importScripts, SudokuEngine */
importScripts('engine.js');

self.onmessage = function (event) {
  try {
    const data = event.data || {};
    const mode = data.mode === 'killer' ? 'killer' : 'classic';
    const difficulty = data.difficulty || 'medium';
    const result = mode === 'killer'
      ? SudokuEngine.makeKillerPuzzle()
      : SudokuEngine.makeClassicPuzzle(difficulty);
    self.postMessage({ ok: true, result });
  } catch (err) {
    self.postMessage({ ok: false, error: String(err && err.message ? err.message : err) });
  }
};
