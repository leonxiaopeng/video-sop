import fs from 'node:fs';
import path from 'node:path';

export const SEG_COLORS = ['#e05a3a', '#3a7ce0', '#d9a02b', '#3aa578', '#8a5ae0', '#d94a8a', '#4aa3b8', '#9a9a3a'];

/** "00:12.4" / "1:00.40" / "12.4" / 12.4 → 秒（浮点）；非法返回 NaN */
export function parseTime(v) {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string' || !v.trim()) return NaN;
  const s = v.trim();
  const parts = s.split(':');
  if (parts.length > 3) return NaN;
  let sec = 0;
  for (const p of parts) {
    const n = Number(p);
    if (!Number.isFinite(n)) return NaN;
    sec = sec * 60 + n;
  }
  return sec;
}

export function fmtTime(sec) {
  if (!Number.isFinite(sec)) return '—';
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
}

export function fmtDur(sec) {
  if (!Number.isFinite(sec)) return '—';
  return `${sec.toFixed(1)}s`;
}

export function loadJSON(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
}

export function exists(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** 屏幕可读字数：去掉空白与标点 */
export function readableChars(text) {
  return String(text ?? '').replace(/[\s，。、；：？！,.;:?!"'“”‘’（）()《》…—\-·]/g, '').length;
}

export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

export function csi(code, text) {
  if (!process.stdout.isTTY) return text;
  return `\x1b[${code}m${text}\x1b[0m`;
}
