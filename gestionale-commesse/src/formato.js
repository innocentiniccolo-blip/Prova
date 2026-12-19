'use strict';
const fmtEuro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' });
const fmtNum = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2, useGrouping: 'always' });

/** € 1.234,56 (anche per numeri piccoli usa il separatore delle migliaia) */
function euro(n) {
  if (n == null || Number.isNaN(Number(n))) return '–';
  return fmtEuro.format(Math.round(Number(n) * 100) / 100).replace(/\u00a0/g, ' ');
}
function num(n) { return n == null ? '–' : fmtNum.format(Number(n)); }
/** '2026-03-05' -> '05/03/2026' */
function data(iso) {
  if (!iso) return '';
  const [a, m, g] = String(iso).slice(0, 10).split('-');
  return g ? `${g}/${m}/${a}` : iso;
}
const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
function mese(chiave) { const [a, m] = chiave.split('-'); return `${MESI[Number(m) - 1]} ${a}`; }
function perc(n) { return n == null || !Number.isFinite(n) ? '–' : `${fmtNum.format(Math.round(n * 10) / 10)}%`; }
/** Converte "1.234,56" o "1234.56" in numero; stringa vuota -> null */
function leggiNumero(s) {
  if (s == null) return null;
  let t = String(s).trim().replace(/[€\s]/g, '');
  if (t === '') return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
function oggi() { return new Date().toISOString().slice(0, 10); }
module.exports = { euro, num, data, mese, perc, leggiNumero, oggi, MESI };
