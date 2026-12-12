#!/usr/bin/env node
// 扫描 work/input，登记素材索引；按段把素材链接（或复制）进 04_素材/<段>/。
// 用法：
//   node scripts/assets.mjs --project <根>            # 只扫描，预览（不写盘）
//   node scripts/assets.mjs --project <根> --apply     # 写索引 + 建链接
//   node scripts/assets.mjs --project <根> --apply --move-video D01   # 把未归段素材指定给某段
//   node scripts/assets.mjs --project <根> --apply --assign map.json  # 按 {来源路径:段ID} 批量归段

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { loadJSON, exists, parseArgs, csi } from './lib.mjs';

const KIND_DIR = { image: '图片', video: '视频', audio: '音频' };
const EXT_KIND = {
  '.jpg': 'image', '.jpeg': 'image', '.png': 'image', '.webp': 'image', '.gif': 'image', '.svg': 'image',
  '.mp4': 'video', '.mov': 'video', '.m4v': 'video', '.webm': 'video', '.mkv': 'video',
  '.wav': 'audio', '.mp3': 'audio', '.m4a': 'audio', '.aac': 'audio', '.flac': 'audio',
};
const SKIP_EXT = new Set(['.srt', '.ass', '.vtt', '.txt', '.md', '.json']);

function sha256(file) {
  const h = crypto.createHash('sha256');
  h.update(fs.readFileSync(file));
  return h.digest('hex');
}

function probe(file, kind) {
  if (kind === 'image') {
    try {
      const out = execFileSync('/usr/bin/sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file], { encoding: 'utf8' });
      const w = /pixelWidth:\s*(\d+)/.exec(out)?.[1];
      const h = /pixelHeight:\s*(\d+)/.exec(out)?.[1];
      if (w && h) return { size: `${w}x${h}`, duration: null };
    } catch {}
    return { size: '未测', duration: null };
  }
  try {
    const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries',
      'stream=codec_type,width,height,duration,sample_rate,channels:format=duration',
      '-of', 'json', file], { encoding: 'utf8' });
    const d = JSON.parse(out);
    const v = d.streams.find((s) => s.codec_type === 'video');
    const a = d.streams.find((s) => s.codec_type === 'audio');
    const dur = Number(v?.duration || a?.duration || d.format?.duration);
    if (kind === 'video') {
      const size = v ? `${v.width}x${v.height}` : '未测';
      return { size, duration: Number.isFinite(dur) ? Number(dur.toFixed(3)) : null, hasAudio: Boolean(a) };
    }
    if (kind === 'audio') {
      const size = a ? `${a.sample_rate}Hz/${a.channels}ch` : '未测';
      return { size, duration: Number.isFinite(dur) ? Number(dur.toFixed(3)) : null };
    }
  } catch {}
  return { size: '未测', duration: null };
}

function walk(dir, out = []) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of list) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.project) {
    console.error('用法：node scripts/assets.mjs --project <根> [--apply]');
    process.exit(2);
  }
  const root = path.resolve(args.project);
  const inputDir = path.join(root, 'work', 'input');
  const assetDir = path.join(root, '04_素材');
  const indexPath = path.join(assetDir, '索引.json');
  const apply = Boolean(args.apply);

  // 现有索引（可不存在）
  let index = { assets: [] };
  if (exists(indexPath)) {
    try { index = loadJSON(indexPath); } catch (e) { console.error(`索引解析失败：${e.message}`); process.exit(1); }
  }
  const byHash = new Map((index.assets || []).filter((a) => a.sha256).map((a) => [a.sha256, a]));
  let maxId = 0;
  for (const a of index.assets || []) {
    const m = /^M(\d+)$/.exec(a.id || '');
    if (m) maxId = Math.max(maxId, Number(m[1]));
  }

  // 可用段（若脚本已有 segments 则以其为准）
  const scriptPath = path.join(root, '03_视觉设计', '脚本.json');
  let segNames = [];
  if (exists(scriptPath)) {
    try {
      const sc = loadJSON(scriptPath);
      segNames = (sc.segments || []).map((s) => ({ id: s.id, dir: s.dir || `${s.id}_${s.name}` }));
    } catch {}
  }

  const files = walk(inputDir).filter((f) => {
    const e = path.extname(f).toLowerCase();
    return !SKIP_EXT.has(e) && EXT_KIND[e] && !path.basename(f).startsWith('.');
  });

  if (!files.length) {
    console.log(`No registrable assets under work/input/ (skipping ${[...SKIP_EXT].join(" ")}).`);
    process.exit(0);
  }

  // 可选：来源路径 → 段 ID 的映射文件。相对路径先按当前目录找，找不到再按项目根找。
  let assignMap = {};
  if (typeof args.assign === 'string') {
    const candidates = [path.resolve(args.assign), path.resolve(root, args.assign)];
    const found = candidates.find((p) => exists(p));
    if (!found) {
      console.error(`归段映射不存在：${args.assign}（也试过 ${candidates[1]}）`);
      process.exit(1);
    }
    try {
      assignMap = loadJSON(found);
    } catch (e) {
      console.error(`归段映射读取失败（${found}）：${e.message}`);
      process.exit(1);
    }
  }

  const plan = [];
  for (const file of files) {
    const rel = path.relative(root, file);
    const ext = path.extname(file).toLowerCase();
    const kind = EXT_KIND[ext];
    const hash = sha256(file);
    const prev = byHash.get(hash);
    const meta = probe(file, kind);
    const name = path.basename(file, path.extname(file));

    // 决定归段：音频默认公共；映射文件优先；其次 --seg 参数；否则公共
    const mapped = assignMap[rel];
    const forced = args['move-video'] || args['seg'];
    let want = '公共';
    if (kind !== 'audio') {
      if (mapped && (mapped === '公共' || segNames.some((s) => s.id === mapped))) want = mapped;
      else if (typeof forced === 'string' && (forced === '公共' || segNames.some((s) => s.id === forced))) want = forced;
    }

    if (prev) {
      // 已登记：哈希一致；若归段变了，挪文件 + 改索引（大纲定下段之后再归段就靠这里）
      if (prev.seg && prev.seg !== want && prev.file) {
        const segDir = want === '公共' ? '公共' : (segNames.find((s) => s.id === want)?.dir || want);
        const fileRel = `${segDir}/${KIND_DIR[kind] || KIND_DIR.image}/${prev.id}_${path.basename(prev.file).replace(/^M\d+_/, '')}`;
        plan.push({ action: 'move', id: prev.id, rel, kind, meta, from: prev.file, fileRel, seg: want, reason: `${prev.seg} → ${want}` });
      } else {
        plan.push({ action: 'skip', id: prev.id, rel, kind, meta, reason: '哈希与已有登记一致' });
      }
      continue;
    }

    const id = `M${String(++maxId).padStart(2, '0')}`;
    const segDir = want === '公共' ? '公共' : (segNames.find((s) => s.id === want)?.dir || want);
    const fileRel = `${segDir}/${KIND_DIR[kind]}/${id}_${name}${ext}`;
    plan.push({ action: 'add', id, rel, kind, meta, seg: want, fileRel, hash });
  }

  // 索引里有、但源文件已消失
  const inputRels = new Set(files.map((f) => path.relative(root, f)));
  const gone = (index.assets || []).filter((a) => a.source && !inputRels.has(a.source) && !exists(path.join(assetDir, a.file || '')));

  console.log(`work/input/ 共 ${files.length} 个可登记文件\n`);
  for (const p of plan) {
    if (p.action === 'skip') {
      console.log(`  ${csi(90, '=')} ${p.id}  ${p.rel}  （已登记，跳过）`);
    } else if (p.action === 'move') {
      console.log(`  ${csi(33, '→')} ${p.id}  ${p.rel}  （归段 ${p.reason}）`);
      console.log(`      → 04_素材/${p.fileRel}`);
    } else {
      console.log(`  ${csi(32, '+')} ${p.id}  ${p.rel}`);
      console.log(`      ${p.kind} · ${p.meta.size}${p.meta.duration ? ` · ${p.meta.duration}s` : ''} · 归段 ${p.seg} → 04_素材/${p.fileRel}`);
    }
  }
  if (gone.length) {
    console.log(csi(33, `\n! 索引中有 ${gone.length} 个素材的源文件已不在 work/input/，且目标文件也不存在：`));
    for (const a of gone) console.log(`  ${a.id}  ${a.source}`);
  }

  if (!apply) {
    console.log(csi(90, '\n未写盘。确认无误后加 --apply。'));
    return;
  }

  // 写盘
  const assets = [...(index.assets || [])];
  let moved = 0;
  for (const p of plan) {
    if (p.action === 'move') {
      const src = path.join(assetDir, p.from);
      const dest = path.join(assetDir, p.fileRel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (exists(src)) {
        try { fs.renameSync(src, dest); }
        catch { fs.copyFileSync(src, dest); fs.unlinkSync(src); }
        moved++;
      } else if (!exists(dest)) {
        try { fs.linkSync(path.join(root, p.rel), dest); }
        catch { fs.copyFileSync(path.join(root, p.rel), dest); }
      }
      const a = assets.find((x) => x.id === p.id);
      if (a) { a.file = p.fileRel; a.seg = p.seg; }
      continue;
    }
    if (p.action !== 'add') continue;
    const dest = path.join(assetDir, p.fileRel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (!exists(dest)) {
      try { fs.linkSync(path.join(root, p.rel), dest); }
      catch { fs.copyFileSync(path.join(root, p.rel), dest); }
    }
    assets.push({
      id: p.id, file: p.fileRel, kind: p.kind, size: p.meta.size,
      duration: p.meta.duration, seg: p.seg, status: '已有',
      source: p.rel, sha256: p.hash,
      note: p.meta.hasAudio ? '带音轨' : '',
    });
  }
  const out = { assets };
  fs.writeFileSync(indexPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
  const added = plan.filter((p) => p.action === 'add').length;
  console.log(csi(32, `\n✓ 已写 04_素材/索引.json（${assets.length} 条），新增 ${added} 个${moved ? `，移段 ${moved} 个` : ''}。`));
  console.log('  下一步：给新素材补 seg（归段）和 note，跑 scripts/validate.mjs。');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
