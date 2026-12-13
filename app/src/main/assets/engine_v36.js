/**
 * DualWing v3.6 Complete On-Device Quantitative Engine (Pure JavaScript)
 * 100% standalone — runs offline inside Android APK WebView or any browser with zero server/PC needed.
 * Exact parity with Python engine_v36.py + parser.py + reviewer.py.
 */
(function (root) {
  'use strict';

  const AH_MAP_BASE = {
    '平手': 0.0, '平手/半球': -0.25, '半球': -0.5, '半球/一球': -0.75,
    '一球': -1.0, '一球/球半': -1.25, '一球半': -1.5, '球半': -1.5,
    '球半/两球': -1.75, '两球': -2.0, '两球/两球半': -2.25, '两球半': -2.5,
    '两球半/三球': -2.75, '三球': -3.0, '三球/三球半': -3.25, '三球半': -3.5,
    '三球半/四球': -3.75, '四球': -4.0, '四球/四球半': -4.25, '四球半': -4.5,
  };
  const MAINSTREAM_LEAGUES = new Set(['英超', '西甲', '意甲', '德甲', '法甲', '荷甲']);
  const BK_BASELINES = {
    '澳门': [1.0149, 0.9575, 1.0273],
    '威廉希尔': [0.9921, 1.0268, 0.9972],
    '10BET': [0.9802, 1.0562, 0.9892],
    '立博': [0.9940, 1.0124, 1.0204],
    'Bet365': [1.0035, 1.0033, 0.9880],
    '伟德': [1.0053, 0.9975, 0.9899],
  };
  const BK_CORE = ['澳门', '威廉希尔', '10BET', '立博', 'Bet365', '伟德'];
  const BK_7 = ['澳门', '威廉希尔', '立博', 'Bet365', '伟德', '10BET', '竞彩官方'];

  const FACT = [1];
  for (let i = 1; i <= 12; i++) FACT[i] = FACT[i - 1] * i;

  const mean = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
  const stdPop = (arr) => {
    if (arr.length < 2) return 0;
    const m = mean(arr);
    return Math.sqrt(arr.reduce((s, x) => s + (x - m) ** 2, 0) / arr.length);
  };
  const roundN = (v, n) => {
    const p = 10 ** n;
    return Math.round(v * p) / p;
  };

  function parseAhLine(s) {
    s = (s || '').trim();
    if (!s || s === '—') return null;
    if (/^[+-]?\d+(\.\d+)?$/.test(s)) return parseFloat(s);
    if (s.startsWith('受让')) {
      const base = s.slice(2).trim();
      if (base in AH_MAP_BASE) return -AH_MAP_BASE[base];
    } else if (s.startsWith('受')) {
      const base = s.slice(1).trim();
      if (base in AH_MAP_BASE) return -AH_MAP_BASE[base];
    }
    if (s in AH_MAP_BASE) return AH_MAP_BASE[s];
    return 0.0;
  }

  function formatAhForSide(line, side) {
    const val = side === 0 ? line : -line;
    if (Math.abs(val) < 1e-6) return '0';
    return (val > 0 ? '+' : '') + String(roundN(val, 2));
  }

  function parseScoreText(sc) {
    const m = /^\s*(\d+)\s*[:\-]\s*(\d+)\s*$/.exec(sc || '');
    return m ? [parseInt(m[1], 10), parseInt(m[2], 10)] : null;
  }

  function parseV95Text(text, datasetTag = 'local') {
    const reHead = /^###\s+(\d+)\.\s+([^\n]+)$/gm;
    const headers = [];
    let m;
    while ((m = reHead.exec(text)) !== null) {
      headers.push({ id: parseInt(m[1], 10), line: m[2].trim(), start: m.index + m[0].length, idx: m.index });
    }
    const matches = [];
    for (let i = 0; i < headers.length; i++) {
      const h = headers[i];
      const end = i + 1 < headers.length ? headers[i + 1].idx : text.length;
      const body = text.slice(h.start, end);
      const parts = h.line.split('|').map(x => x.trim());
      if (parts.length < 3) continue;
      const ko = parts[0], lg = parts[1], teams = parts[2].split(/\s+vs\s+|\s+VS\s+/);
      if (teams.length < 2) continue;
      const home = teams[0].trim(), away = teams[1].trim();
      const sc = parts[3] || '未开赛';
      const parsedSc = parseScoreText(sc);

      let rankH = null, rankA = null;
      const mRank = /排名：(\d+|—)\s*vs\s*(\d+|—)/.exec(body);
      if (mRank) {
        rankH = /^\d+$/.test(mRank[1]) ? parseInt(mRank[1], 10) : null;
        rankA = /^\d+$/.test(mRank[2]) ? parseInt(mRank[2], 10) : null;
      }
      const jc = body.includes('竞彩：是');
      const bd = body.includes('北单：是');

      const ahTicks = [];
      const mAh = /\*\*Bet365 亚盘（赛前\s*\d+\s*笔）\*\*\s*\n+([\s\S]*?)(?=\n\*\*|$)/.exec(body);
      if (mAh) {
        const reRow = /^\|\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s*\|\s*([^|]+)\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|/gm;
        let r;
        while ((r = reRow.exec(mAh[1])) !== null) {
          ahTicks.push({ t: r[1], s: r[2].trim(), line: parseAhLine(r[2].trim()), h: parseFloat(r[3]), a: parseFloat(r[4]) });
        }
      }

      const ouTicks = [];
      const mOu = /\*\*Bet365 大小球（赛前\s*\d+\s*笔）\*\*\s*\n+([\s\S]*?)(?=\n\*\*|$)/.exec(body);
      if (mOu) {
        const reRow = /^\|\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|/gm;
        let r;
        while ((r = reRow.exec(mOu[1])) !== null) {
          ouTicks.push({ t: r[1], line: parseFloat(r[2]), o: parseFloat(r[3]), u: parseFloat(r[4]) });
        }
      }

      const euTicks = [];
      const mEu = /\*\*Bet365 欧赔（赛前\s*\d+\s*笔）\*\*\s*\n+([\s\S]*?)(?=\n\*\*|$)/.exec(body);
      if (mEu) {
        const reRow = /^\|\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d./]+)\s*\|\s*([\d.]+)%\s*\|/gm;
        let r;
        while ((r = reRow.exec(mEu[1])) !== null) {
          euTicks.push({
            t: r[1],
            odds: [parseFloat(r[2]), parseFloat(r[3]), parseFloat(r[4])],
            kelly: r[5].split('/').map(Number),
            ret: parseFloat(r[6]),
          });
        }
      }

      const books = {};
      const mBk = /\*\*图中公司：初始 \/ 最终赔率与凯利[^\n]*\*\*\s*\n+([\s\S]*?)(?=\n\*\*|$)/.exec(body);
      if (mBk) {
        const reRow = /^\|\s*([^|\n]+?)\s*\|\s*([^|\n]+?)\s*\|\s*([^|\n]+?)\s*\|\s*([^|\n]+?)\s*\|\s*([^|\n]+?)\s*\|\s*([^|\n]+?)\s*\|\s*([^|\n]+?)\s*\|\s*([^|\n]+?)\s*\|/gm;
        let r;
        while ((r = reRow.exec(mBk[1])) !== null) {
          const bname = r[1].trim();
          if (bname === '公司' || bname.includes('---') || r[2].trim() === '—' || r[5].trim() === '—') continue;
          const io = r[2].trim().split('/').map(Number);
          const ik = r[3].trim().split('/').map(Number);
          const ir = parseFloat(r[4].replace('%', ''));
          const fo = r[5].trim().split('/').map(Number);
          const fk = r[6].trim().split('/').map(Number);
          const fr = parseFloat(r[7].replace('%', ''));
          if (io.length === 3 && fo.length === 3 && !io.some(isNaN) && !fo.some(isNaN)) {
            books[bname] = { io, ik, ir, fo, fk, fr };
          }
        }
      }

      let pGoals = [0, 0, 0, 0, 0, 0, 0, 0];
      const mPg = /总进球：([^\n]+)/.exec(body);
      if (mPg) {
        const vals = [...mPg[1].matchAll(/(?:\d+\+?球)\s*([\d.]+)%/g)].map(x => parseFloat(x[1]));
        if (vals.length === 8) pGoals = vals;
      }

      const scoreProbs = {};
      const mPois = /\*\*泊松分布\*\*\s*\n+([\s\S]*?)(?=\n\*\*|$)/.exec(body);
      if (mPois) {
        for (const sp of mPois[1].matchAll(/(\d+:\d+|胜其他|平其他|负其他)\s+([\d.]+)%/g)) {
          scoreProbs[sp[1]] = parseFloat(sp[2]);
        }
      }

      let dispCur = [2.0, 3.0, 3.0];
      const mDc = /当前（n=(\d+)）：胜\s*([\d.]+)%\s*\/\s*平\s*([\d.]+)%\s*\/\s*负\s*([\d.]+)%/.exec(body);
      if (mDc) dispCur = [parseFloat(mDc[2]), parseFloat(mDc[3]), parseFloat(mDc[4])];

      if (!ahTicks.length || !ouTicks.length) continue;
      matches.push({
        dataset: datasetTag, id: h.id, uid: `${datasetTag}#${h.id}`,
        ko, lg, isMain: MAINSTREAM_LEAGUES.has(lg), home, away, sc,
        completed: parsedSc !== null, gh: parsedSc ? parsedSc[0] : null, ga: parsedSc ? parsedSc[1] : null,
        rankH, rankA, jc, bd, ahTicks, ouTicks, euTicks, books, pGoals, scoreProbs, dispCur,
      });
    }
    return matches;
  }

  function parseSportteryJson(obj, dateStr) {
    const val = (obj && obj.value) || {};
    const list = val.matchInfoList || [];
    const out = [];
    let mid = 1;
    for (const grp of list) {
      for (const item of (grp.subMatchList || [])) {
        const home = item.homeTeamAbbName || item.homeTeamAllName || '';
        const away = item.awayTeamAbbName || item.awayTeamAllName || '';
        const lg = item.leagueAbbName || '未知联赛';
        const ko = `${item.matchDate || dateStr} ${(item.matchTime || '00:00').slice(0, 5)}`;
        const had = item.had || {};
        const oh = parseFloat(had.h || 0), od = parseFloat(had.d || 0), oa = parseFloat(had.a || 0);
        if (!(oh > 1 && od > 1 && oa > 1)) continue;
        const inv = [1 / oh, 1 / od, 1 / oa];
        const sInv = inv[0] + inv[1] + inv[2];
        const ret = roundN(100 / sInv, 2);
        const pH = inv[0] / sInv, pA = inv[2] / sInv;
        const estLine = Math.max(-2.5, Math.min(2.5, Math.round(((pA - pH) * 2.5) * 4) / 4));
        const bk = { io: [oh, od, oa], ik: [ret / 100, ret / 100, ret / 100], ir: ret, fo: [oh, od, oa], fk: [ret / 100, ret / 100, ret / 100], fr: ret };
        out.push({
          dataset: dateStr, id: mid, uid: `${dateStr}#${mid}`, ko, lg,
          isMain: MAINSTREAM_LEAGUES.has(lg), home, away, sc: '未开赛',
          completed: false, gh: null, ga: null, rankH: null, rankA: null, jc: true, bd: false,
          ahTicks: [{ t: ko, s: String(estLine), line: estLine, h: 1.90, a: 1.90 }],
          ouTicks: [{ t: ko, line: 2.5, o: 1.90, u: 1.90 }],
          euTicks: [{ t: ko, odds: [oh, od, oa], kelly: [ret / 100, ret / 100, ret / 100], ret }],
          books: { '竞彩官方': bk, '百家平均': bk },
          pGoals: [0, 0, 0, 0, 0, 0, 0, 0], scoreProbs: {}, dispCur: [2.0, 3.0, 3.0],
        });
        mid++;
      }
    }
    return out;
  }

  function parseInputPayload(rawText, filename = 'upload.md', datasetTag = 'local') {
    const s = (rawText || '').trim();
    if (filename.toLowerCase().endsWith('.json') || s.startsWith('{') || s.startsWith('[')) {
      const obj = JSON.parse(s);
      if (Array.isArray(obj)) return obj;
      if (obj && obj.value && obj.value.matchInfoList) return parseSportteryJson(obj, datasetTag);
      if (obj && Array.isArray(obj.matches)) return obj.matches;
    }
    return parseV95Text(rawText, datasetTag);
  }

  function poisVec(lam, n = 12) {
    lam = Math.max(0.05, Math.min(6.5, lam));
    const e = Math.exp(-lam);
    const out = new Array(n);
    for (let k = 0; k < n; k++) out[k] = e * (lam ** k) / FACT[k];
    return out;
  }

  function nelderMead2D(fn, x0, y0, maxIter = 160, tol = 1e-7) {
    let sp = [[x0, y0], [x0 + 0.15, y0], [x0, y0 + 0.15]];
    let vals = sp.map(p => fn(p[0], p[1]));
    for (let it = 0; it < maxIter; it++) {
      const ord = [0, 1, 2].sort((a, b) => vals[a] - vals[b]);
      sp = ord.map(i => sp[i]);
      vals = ord.map(i => vals[i]);
      if (vals[2] - vals[0] < tol) break;
      const cx = 0.5 * (sp[0][0] + sp[1][0]), cy = 0.5 * (sp[0][1] + sp[1][1]);
      const rx = cx + (cx - sp[2][0]), ry = cy + (cy - sp[2][1]);
      const fr = fn(rx, ry);
      if (vals[0] <= fr && fr < vals[1]) { sp[2] = [rx, ry]; vals[2] = fr; }
      else if (fr < vals[0]) {
        const ex = cx + 2 * (rx - cx), ey = cy + 2 * (ry - cy);
        const fe = fn(ex, ey);
        if (fe < fr) { sp[2] = [ex, ey]; vals[2] = fe; }
        else { sp[2] = [rx, ry]; vals[2] = fr; }
      } else {
        const kx = cx + 0.5 * (sp[2][0] - cx), ky = cy + 0.5 * (sp[2][1] - cy);
        const fk = fn(kx, ky);
        if (fk < vals[2]) { sp[2] = [kx, ky]; vals[2] = fk; }
        else {
          for (let i = 1; i <= 2; i++) {
            sp[i] = [sp[0][0] + 0.5 * (sp[i][0] - sp[0][0]), sp[0][1] + 0.5 * (sp[i][1] - sp[0][1])];
            vals[i] = fn(sp[i][0], sp[i][1]);
          }
        }
      }
    }
    return sp[0];
  }

  function ahOuImpliedLambdas(ahLine, ahFH, ahFA, ouLine, ouFO, ouFU) {
    const pAhT = (1 / ahFH) / ((1 / ahFH) + (1 / ahFA));
    const pOuT = (1 / ouFO) / ((1 / ouFO) + (1 / ouFU));
    const tot0 = Math.max(1.2, ouLine + 0.8 * (pOuT - 0.5));
    const diff0 = -ahLine + 0.8 * (pAhT - 0.5);
    const lh0 = Math.max(0.25, 0.5 * (tot0 + diff0));
    const la0 = Math.max(0.25, 0.5 * (tot0 - diff0));

    const wAhH = [], wAhA = [], wOuO = [], wOuU = [];
    for (let h = 0; h < 12; h++) {
      wAhH[h] = []; wAhA[h] = []; wOuO[h] = []; wOuU[h] = [];
      for (let a = 0; a < 12; a++) {
        const dah = (h - a) + ahLine;
        wAhH[h][a] = dah >= 0.5 ? 1 : (Math.abs(dah - 0.25) < 1e-6 ? 0.5 : 0);
        wAhA[h][a] = dah <= -0.5 ? 1 : (Math.abs(dah + 0.25) < 1e-6 ? 0.5 : 0);
        const dou = (h + a) - ouLine;
        wOuO[h][a] = dou >= 0.5 ? 1 : (Math.abs(dou - 0.25) < 1e-6 ? 0.5 : 0);
        wOuU[h][a] = dou <= -0.5 ? 1 : (Math.abs(dou + 0.25) < 1e-6 ? 0.5 : 0);
      }
    }

    const [lhM, laM] = nelderMead2D((lh, la) => {
      if (lh < 0.12 || la < 0.12 || lh > 5.5 || la > 5.5) return 100.0;
      const ph = poisVec(lh, 12), pa = poisVec(la, 12);
      let ahH = 0, ahA = 0, ouO = 0, ouU = 0;
      for (let h = 0; h < 12; h++) {
        for (let a = 0; a < 12; a++) {
          const p = ph[h] * pa[a];
          if (wAhH[h][a]) ahH += p * wAhH[h][a];
          if (wAhA[h][a]) ahA += p * wAhA[h][a];
          if (wOuO[h][a]) ouO += p * wOuO[h][a];
          if (wOuU[h][a]) ouU += p * wOuU[h][a];
        }
      }
      const pAh = ahH / Math.max(1e-9, ahH + ahA);
      const pOu = ouO / Math.max(1e-9, ouO + ouU);
      return (pAh - pAhT) ** 2 + (pOu - pOuT) ** 2;
    }, lh0, la0);

    const ph = poisVec(lhM, 12), pa = poisVec(laM, 12);
    let skH = 0, skD = 0, skA = 0;
    for (let h = 0; h < 12; h++) {
      for (let a = 0; a < 12; a++) {
        const p = ph[h] * pa[a];
        if (h > a) skH += p; else if (h === a) skD += p; else skA += p;
      }
    }
    const s = Math.max(1e-9, skH + skD + skA);
    return [lhM, laM, [skH / s * 100, skD / s * 100, skA / s * 100]];
  }

  function settleAh(gh, ga, hcap, oddH, oddA) {
    const diff = (gh - ga) + hcap;
    if (diff >= 0.5) return [oddH - 1, -1, 1];
    if (Math.abs(diff - 0.25) < 1e-6) return [0.5 * (oddH - 1), -0.5, 0.5];
    if (Math.abs(diff) < 1e-6) return [0, 0, 0];
    if (Math.abs(diff + 0.25) < 1e-6) return [-0.5, 0.5 * (oddA - 1), -0.5];
    return [-1, oddA - 1, -1];
  }

  function settleOu(tot, line, oddO, oddU) {
    const diff = tot - line;
    if (diff >= 0.5) return [oddO - 1, -1, 1];
    if (Math.abs(diff - 0.25) < 1e-6) return [0.5 * (oddO - 1), -0.5, 0.5];
    if (Math.abs(diff) < 1e-6) return [0, 0, 0];
    if (Math.abs(diff + 0.25) < 1e-6) return [-0.5, 0.5 * (oddU - 1), -0.5];
    return [-1, oddU - 1, -1];
  }

  function calcPoissonOu(probs, line) {
    let pO = 0, pU = 0;
    const base = Math.floor(line);
    const frac = Math.round((line - base) * 100);
    for (let k = 0; k < Math.min(8, probs.length); k++) {
      const pk = probs[k];
      if (frac === 0) { if (k < base) pU += pk; else if (k > base) pO += pk; }
      else if (frac === 50) { if (k <= base) pU += pk; else pO += pk; }
      else if (frac === 25) { if (k < base) pU += pk; else if (k === base) pU += 0.5 * pk; else pO += pk; }
      else if (frac === 75) { if (k <= base) pU += pk; else if (k === base + 1) pO += 0.5 * pk; else pO += pk; }
    }
    return (pO + pU) > 0 ? (pO / (pO + pU)) * 100 : 50;
  }

  function compute36Matrix(V, w1x2, o1x2, hcap, oddH, oddA, shH, ouLine, oddO, oddU, wo) {
    const shA = 1 - shH;
    const mat = {};
    for (let h = 0; h < 6; h++) {
      for (let a = 0; a < 6; a++) {
        const idx = h > a ? 0 : (h === a ? 1 : 2);
        const p1 = V[0] * (1 - w1x2[idx] * o1x2[idx]);
        const dah = (h - a) + hcap;
        let mh = 0, ma = 0;
        if (dah >= 0.5) { mh = oddH; }
        else if (Math.abs(dah - 0.25) < 1e-6) { mh = 0.5 * oddH + 0.5; ma = 0.5; }
        else if (Math.abs(dah) < 1e-6) { mh = 1; ma = 1; }
        else if (Math.abs(dah + 0.25) < 1e-6) { mh = 0.5; ma = 0.5 * oddA + 0.5; }
        else { ma = oddA; }
        const pah = V[1] * (1 - (shH * mh + shA * ma));

        const dou = (h + a) - ouLine;
        let mo = 0, mu = 0;
        if (dou >= 0.5) { mo = oddO; }
        else if (Math.abs(dou - 0.25) < 1e-6) { mo = 0.5 * oddO + 0.5; mu = 0.5; }
        else if (Math.abs(dou) < 1e-6) { mo = 1; mu = 1; }
        else if (Math.abs(dou + 0.25) < 1e-6) { mo = 0.5; mu = 0.5 * oddU + 0.5; }
        else { mu = oddU; }
        const pou = V[2] * (1 - (wo * mo + (1 - wo) * mu));
        mat[`${h}:${a}`] = roundN(p1 + pah + pou, 2);
      }
    }
    return mat;
  }

  function predictGrandV2(m) {
    let muTot = m.oufLine + 0.85 * (m.mktO / 100 - 0.5);
    const isDrop = (m.oufLine < m.ouILine - 1e-6) || (m.ouPumpDrop && m.ouFU <= 1.93);
    const isFakeO = (m.oufLine > m.ouILine + 1e-6) && (m.ouFO >= 1.95);
    const isPosTrap = (m.ouDiv >= 10) && (m.d1Sig !== 'GREEN' || m.ouFO >= 1.90);
    const isNegLow = (m.ouDiv <= -10) && (m.ouFO >= 1.90);
    const isTrueO = (m.ahRetreated && m.oufLine >= m.ouILine - 1e-6 && m.ouFO <= 1.92) ||
                    (m.isMain && m.oufLine >= m.ouILine - 1e-6 && m.ouFO >= 1.84 && m.ouFO <= 1.92);
    if (isDrop) muTot -= 0.42;
    if (isFakeO) muTot -= 0.35;
    if (isPosTrap) muTot -= 0.30; else if (isNegLow) muTot -= 0.25;
    if (isTrueO) muTot += 0.32;
    if (m.oufLine >= 3.75 && m.oufLine >= m.ouILine - 1e-6 && m.ouFO <= 1.96) muTot += 0.28;
    muTot = Math.max(1.35, Math.min(5.40, muTot));

    const uTail = (m.sFav < 1.50 || m.sFav >= 3.10) && m.upF >= 1.93 && !m.ahRetreated;
    const rInv = m.favKRank >= 2 && m.upF >= 1.88 && !m.ahRetreated;
    const redTrap = m.d1Sig === 'RED' && m.upF >= 1.90 && !m.ahRetreated;
    let gamma = 0.85;
    if (m.ahRetreated && m.favKRank === 1) gamma = 1.08;
    else if (m.upF <= 1.85 && m.favKRank === 1 && m.sFav >= 1.50 && m.sFav < 2.90 && !m.fakeRaise) gamma = 1.04;
    else if (rInv) gamma = 0.35;
    else if (uTail || redTrap) gamma = m.dFin <= 0.75 ? 0.48 : 0.62;
    else if (m.fakeRaise) gamma = m.dFin <= 0.75 ? 0.50 : 0.66;

    const dMu = -m.ahFLine * gamma;
    const muH = Math.max(0.30, 0.5 * (muTot + dMu));
    const muA = Math.max(0.30, 0.5 * (muTot - dMu));
    const rho = (Math.abs(m.ahFLine) <= 0.5 && !m.ahRetreated && m.upF >= 1.90) ? -0.14 : -0.06;

    let Lf = 1, Ld = 1, Lg = 1;
    if (Math.abs(m.ahFLine) <= 0.5 && !m.ahRetreated && m.upF >= 1.90) {
      if (m.sFav < 1.55) Ld *= 1.36;
      if (m.zoneDel.DRAW >= 1.0) Ld *= 1.32;
      if (m.ouFU <= 1.93 && m.d1Sig !== 'GREEN') Ld *= 1.28;
      if (m.hasMac && m.macDrawDrift <= -0.8 && m.macRelD < 3.5) Ld *= 1.25;
    }
    if (m.favKRank >= 2 && !m.ahRetreated && m.upF >= 1.88) Lg *= 1.55;
    if (m.sFav >= 3.10 && !m.ahRetreated && m.upF >= 1.90) Lg *= 1.38;
    if (m.zoneDel.DOG <= -2.0 && !m.ahRetreated && m.upF >= 1.92) Lg *= 1.30;
    if (m.d1Sig === 'RED' && m.upF >= 1.90 && !m.ahRetreated) { Lg *= 1.22; Ld *= 1.18; }
    if (m.ahRetreated && m.favKRank === 1) Lf *= 1.32;
    if (m.sFav >= 1.50 && m.sFav < 2.60 && m.favKRank === 1 && m.upF <= 1.88 && !m.fakeRaise) Lf *= 1.25;
    if (m.dFin >= 1.0 && m.d1Sig === 'GREEN' && !m.fakeRaise) Lf *= 1.18;

    const phV = poisVec(muH, 10), paV = poisVec(muA, 10);
    const post = [];
    let sPost = 0;
    const hasSp = Object.keys(m.scoreProbs || {}).length > 0;
    for (let h = 0; h < 10; h++) {
      for (let a = 0; a < 10; a++) {
        let pdc = phV[h] * paV[a];
        if (h === 0 && a === 0) pdc *= Math.max(0.2, 1 - muH * muA * rho);
        else if (h === 0 && a === 1) pdc *= Math.max(0.2, 1 + muH * rho);
        else if (h === 1 && a === 0) pdc *= Math.max(0.2, 1 + muA * rho);
        else if (h === 1 && a === 1) pdc *= Math.max(0.2, 1 - rho);
        let baseP = pdc;
        if (h <= 5 && a <= 5 && hasSp) baseP = 0.78 * pdc + 0.22 * ((m.scoreProbs[`${h}:${a}`] || 0.05) / 100);
        const lz = (h === a) ? Ld : (((h > a && m.favIdx === 0) || (a > h && m.favIdx === 2)) ? Lf : Lg);
        const sk = `${Math.min(h, 5)}:${Math.min(a, 5)}`;
        let wPi = 1.0;
        if (sk === '1:1' && m.matIni[sk] <= 1.5 && m.matDel[sk] >= 2.2 && m.upF >= 1.92) wPi *= 1.35;
        const fav1g = (h - a === 1 && m.favIdx === 0) || (a - h === 1 && m.favIdx === 2);
        if (fav1g && m.dFin >= 1.0 && m.upF >= 1.90 && m.matFin[sk] >= 3.0) wPi *= 1.28;
        const val = baseP * lz * wPi;
        sPost += val;
        post.push({ h, a, v: val });
      }
    }
    let evUn = 0;
    for (const item of post) {
      item.v /= sPost;
      evUn += item.v * settleOu(item.h + item.a, m.oufLine, m.ouFO, m.ouFU)[1];
    }
    post.sort((x, y) => y.v - x.v);
    return { evUn: roundN(evUn, 4), top3: post.slice(0, 3).map(x => `${x.h}:${x.a}`) };
  }

  function analyzeMatchV36(raw) {
    const books = raw.books || {};
    const euTicks = raw.euTicks || [];
    const ahTicks = raw.ahTicks || [];
    const ouTicks = raw.ouTicks || [];
    let avgFo, avgIo;
    if (books['百家平均']) { avgFo = books['百家平均'].fo; avgIo = books['百家平均'].io; }
    else if (books['Bet365']) { avgFo = books['Bet365'].fo; avgIo = books['Bet365'].io; }
    else if (euTicks.length) { avgFo = euTicks[0].odds; avgIo = euTicks[euTicks.length - 1].odds; }
    else { avgFo = avgIo = [2.4, 3.2, 2.8]; }

    const invF = avgFo.map(o => 1 / o), sF = invF[0] + invF[1] + invF[2];
    const pStar = invF.map(v => v / sF);
    const invI = avgIo.map(o => 1 / o), sI = invI[0] + invI[1] + invI[2];
    const pStarI = invI.map(v => v / sI);

    const knFin = {}, knIni = {}, colsF = [[], [], []];
    for (const b of BK_CORE) {
      if (books[b]) {
        const fo = books[b].fo, sb = fo.reduce((a, x) => a + 1 / x, 0);
        const pb = fo.map(x => (1 / x) / sb);
        knFin[b] = [0, 1, 2].map(j => pb[j] / pStar[j]);
        for (let j = 0; j < 3; j++) colsF[j].push(knFin[b][j]);
        const io = books[b].io, sbi = io.reduce((a, x) => a + 1 / x, 0);
        const pbi = io.map(x => (1 / x) / sbi);
        knIni[b] = [0, 1, 2].map(j => pbi[j] / pStarI[j]);
      }
    }
    const dispCur = raw.dispCur || [2.0, 3.0, 3.0];
    const sNorm = [0, 1, 2].map(j => colsF[j].length >= 2 ? stdPop(colsF[j]) * 100 : dispCur[j]);
    const favIdx = pStar[0] >= pStar[2] ? 0 : 2;
    const pFav = pStar[favIdx] * 100;
    const ord = [0, 1, 2].sort((a, b) => sNorm[a] - sNorm[b]);
    const ranks = [0, 0, 0];
    ord.forEach((j, r) => ranks[j] = r + 1);
    const scissor = sNorm[1] - sNorm[favIdx];

    const hasMac = '澳门' in knFin;
    const macRelD = hasMac ? (knFin['澳门'][1] - BK_BASELINES['澳门'][1]) * 100 : 0;
    const macDrawDrift = hasMac ? (knFin['澳门'][1] - knIni['澳门'][1]) * 100 : 0;

    const sp = raw.scoreProbs || {};
    let ph = 0, pd = 0, pa = 0;
    for (const [k, v] of Object.entries(sp)) {
      if (k === '胜其他') ph += v;
      else if (k === '平其他') pd += v;
      else if (k === '负其他') pa += v;
      else if (k.includes(':')) {
        const [a, b] = k.split(':').map(Number);
        if (a > b) ph += v; else if (a === b) pd += v; else pa += v;
      }
    }
    const totP = ph + pd + pa;
    const pois1x2 = totP > 0 ? [ph / totP * 100, pd / totP * 100, pa / totP * 100] : pStar.map(p => p * 100);

    const ahFin = ahTicks[0], ahIni = ahTicks[ahTicks.length - 1];
    const ahFLine = ahFin.line, ahILine = ahIni.line;
    const ahFH = ahFin.h, ahFA = ahFin.a, ahIH = ahIni.h, ahIA = ahIni.a;
    let upperSide = favIdx;
    if (ahFLine < -1e-6) upperSide = 0;
    else if (ahFLine > 1e-6) upperSide = 2;
    else if (Math.abs(ahILine) > 1e-6) upperSide = ahILine < 0 ? 0 : 2;
    const lowerSide = 2 - upperSide;

    const upF = upperSide === 0 ? ahFH : ahFA;
    const loF = upperSide === 0 ? ahFA : ahFH;
    const dFin = upperSide === 0 ? -ahFLine : ahFLine;
    const dIni = upperSide === 0 ? -ahILine : ahILine;
    const ahDeepened = dFin > dIni + 1e-6;
    const ahRetreated = dFin < dIni - 1e-6;
    const fakeRaise = ahDeepened && upF >= 1.95;

    const ouFin = ouTicks[0], ouIni = ouTicks[ouTicks.length - 1];
    const oufLine = ouFin.line, ouFO = ouFin.o, ouFU = ouFin.u;
    const ouILine = ouIni.line, ouIO = ouIni.o, ouIU = ouIni.u;
    const mktO = ((1 / ouFO) / ((1 / ouFO) + (1 / ouFU))) * 100;
    const pGoals = raw.pGoals || [0, 0, 0, 0, 0, 0, 0, 0];
    const poisExO = pGoals.reduce((a, b) => a + b, 0) > 0 ? calcPoissonOu(pGoals, oufLine) : mktO;
    const ouDiv = poisExO - mktO;
    const maxOuL = Math.max(...ouTicks.map(t => t.line));
    const ouPumpDrop = (maxOuL > ouILine + 1e-6) && (oufLine < maxOuL - 1e-6);

    const d1Sig = (hasMac && macRelD >= 5.0) || scissor < 0.70 ? 'RED' : (pFav < 49.0 && scissor < 3.00 ? 'YELLOW' : 'GREEN');

    const V = Math.abs(ahFLine) >= 0.75 ? [15, 60, 25] : [40, 40, 20];
    let w1x2 = [0, 1, 2].map(j => roundN(0.80 * pStar[j] + 0.20 * (pois1x2[j] / 100), 4));
    const sw = w1x2[0] + w1x2[1] + w1x2[2];
    w1x2 = w1x2.map(x => x / sw);
    const mktUpP = (1 / upF) / ((1 / upF) + (1 / loF));
    const wa = Math.min(0.58, Math.max(0.42, 0.50 + 0.40 * (mktUpP - 0.50) + 0.08 * ((pois1x2[upperSide] / 100) - pStar[upperSide])));
    const shH = upperSide === 0 ? wa : (1 - wa);
    const wo = Math.min(0.58, Math.max(0.42, 0.80 * (mktO / 100) + 0.20 * (poisExO / 100)));
    const b365Fo = books['Bet365'] ? books['Bet365'].fo : (euTicks.length ? euTicks[0].odds : avgFo);
    const b365Io = books['Bet365'] ? books['Bet365'].io : (euTicks.length ? euTicks[euTicks.length - 1].odds : avgIo);

    const matIni = compute36Matrix(V, w1x2, b365Io, ahILine, ahIH, ahIA, shH, ouILine, ouIO, ouIU, wo);
    const matFin = compute36Matrix(V, w1x2, b365Fo, ahFLine, ahFH, ahFA, shH, oufLine, ouFO, ouFU, wo);
    const matDel = {};
    for (const k of Object.keys(matFin)) matDel[k] = roundN(matFin[k] - matIni[k], 2);
    const zoneAvg = (mat) => {
      const zf = [], zd = [], zg = [];
      for (let h = 0; h < 6; h++) for (let a = 0; a < 6; a++) {
        const val = mat[`${h}:${a}`];
        if (h === a) zd.push(val);
        else if ((h > a && favIdx === 0) || (a > h && favIdx === 2)) zf.push(val);
        else zg.push(val);
      }
      return { FAV: mean(zf), DRAW: mean(zd), DOG: mean(zg) };
    };
    const zI = zoneAvg(matIni), zF = zoneAvg(matFin);
    const zoneDel = { FAV: roundN(zF.FAV - zI.FAV, 2), DRAW: roundN(zF.DRAW - zI.DRAW, 2), DOG: roundN(zF.DOG - zI.DOG, 2) };

    const availI = BK_7.filter(b => books[b]).map(b => books[b].io);
    const availF = BK_7.filter(b => books[b]).map(b => books[b].fo);
    let synI = 92, synF = 92, spreadF = [0, 0, 0];
    if (availI.length >= 3) {
      const maxI = [0, 1, 2].map(j => Math.max(...availI.map(o => o[j])));
      const maxF = [0, 1, 2].map(j => Math.max(...availF.map(o => o[j])));
      const minF = [0, 1, 2].map(j => Math.min(...availF.map(o => o[j])));
      synI = 100 / (1 / maxI[0] + 1 / maxI[1] + 1 / maxI[2]);
      synF = 100 / (1 / maxF[0] + 1 / maxF[1] + 1 / maxF[2]);
      spreadF = [0, 1, 2].map(j => (maxF[j] / minF[j] - 1) * 100);
    }
    const b365UpBait = books['Bet365'] ? (books['Bet365'].fk[upperSide] - books['Bet365'].fr / 100) * 100 : 0;
    const ladUpKn = knFin['立博'] ? (knFin['立博'][upperSide] - 1) * 100 : 0;
    const [lhF, laF, sk1x2] = ahOuImpliedLambdas(ahFLine, ahFH, ahFA, oufLine, ouFO, ouFU);
    const sumLam = lhF + laF;
    const tauDraw = pStar[1] * 100 - sk1x2[1];
    const rf = favIdx === 0 ? raw.rankH : raw.rankA;
    const rd = favIdx === 0 ? raw.rankA : raw.rankH;
    const rgap = (rf != null && rd != null) ? (rd - rf) : 0;
    const favPM = pois1x2[favIdx] - pFav;
    const sFav = sNorm[favIdx];
    const favKRank = ranks[favIdx];
    const ahN = ahTicks.length;

    const v2 = predictGrandV2({
      oufLine, ouILine, ouFO, ouFU, mktO, ouDiv, ouPumpDrop, d1Sig, ahRetreated, isMain: raw.isMain,
      sFav, upF, favKRank, fakeRaise, dFin, ahFLine, zoneDel, hasMac, macDrawDrift, macRelD,
      scoreProbs: sp, favIdx, matIni, matFin, matDel,
    });

    const lwTags = [];
    if (tauDraw >= 1.5 && Math.abs(ahFLine) <= 0.75 && !ahRetreated && upF >= 1.88 && (sFav < 1.55 || sFav >= 3.00 || favKRank >= 2 || rgap <= -2)) lwTags.push('v3A张力下[71.6%]');
    if (favKRank >= 2 && upF >= 1.88 && !ahRetreated) lwTags.push('M4倒挂下[71.4%]');
    if ((sFav < 1.50 || sFav >= 3.10) && upF >= 1.93 && !ahRetreated) lwTags.push('M2双尾下[67.2%]');
    if (d1Sig === 'RED' && upF >= 1.90 && !ahRetreated) lwTags.push('M5红灯下[61.5%]');
    if (!ahRetreated && upF >= 1.92 && (zoneDel.DRAW >= 1.2 || zoneDel.DOG <= -2.0)) lwTags.push('M3填坑下[62.4%]');

    const cbLower = [], cbAlerts = [];
    const synDelta = roundN(synF - synI, 2);
    if (spreadF[favIdx] >= 9.0 && !ahRetreated && upF >= 1.88) cbLower.push(`CB9赔率撕裂(${spreadF[favIdx].toFixed(1)}%)`);
    if (b365UpBait >= 1.0 && !ahRetreated && upF >= 1.88) cbLower.push(`CB1派发诱上(B365+${b365UpBait.toFixed(1)}%)`);
    if (synDelta >= 0.3 && !ahRetreated && upF >= 1.90) cbLower.push(`CB6返还扩张(${synDelta >= 0 ? '+' : ''}${synDelta.toFixed(1)}%)`);
    if (synF >= 98.0) cbAlerts.push(`套利红线警报(synRet=${synF.toFixed(1)}%)`);
    if (b365UpBait >= 2.0) cbAlerts.push(`B365高派发排雷(+${b365UpBait.toFixed(1)}%)`);
    if (b365UpBait <= -1.0 && upF <= 1.88 && favKRank === 1) cbAlerts.push(`CB7严控上盘(${b365UpBait.toFixed(1)}%)`);

    const drTags = [];
    if (tauDraw >= 1.2 && sumLam <= 2.65 && Math.abs(ahFLine) <= 0.5 && !ahRetreated && upF >= 1.90) drTags.push('v3D张力平[56.5%]');
    if (Math.abs(ahFLine) <= 0.5 && !ahRetreated && upF >= 1.90 && ouFU <= 1.93 && d1Sig !== 'GREEN') drTags.push('M2铁桶平[40.8%]');

    const rwTags = [];
    const baseUpOk = favPM <= 2.5 && favKRank === 1 && !fakeRaise;
    if (baseUpOk && ladUpKn >= 0.5 && upF <= 1.88) rwTags.push('U4立博护上[83.3%]');
    if (baseUpOk && zoneDel.DRAW <= 0.5 && upF <= 1.88 && sFav >= 1.50 && sFav < 2.80) rwTags.push('U1零填坑上[70.8%]');
    if (baseUpOk && ahN <= 15 && upF <= 1.86) rwTags.push('U3静默锁上[68.2%]');
    if (baseUpOk && ahRetreated && favPM <= 0.0) rwTags.push('U2退盘溢价上[63.3%]');

    const fwTags = [];
    if (ahN <= 16 && upF <= 1.86 && favKRank === 1 && b365Fo[favIdx] >= 1.45 && b365Fo[favIdx] <= 2.25 && favPM <= 2.5) fwTags.push('FV5静默独赢[70.0%]');
    if (dFin >= 1.0 && favKRank === 1 && sFav >= 1.50 && sFav < 2.80 && (upF <= 1.88 || ahRetreated)) fwTags.push('M4深盘铁胆[78.6%]');

    const ouTags = [];
    if ((ouPumpDrop || oufLine < ouILine - 1e-6) && ouFU <= 1.93) ouTags.push('OU-M3退线锁小[65.4%]');
    else if (oufLine < ouILine - 1e-6) ouTags.push('OU-M2降盘小[59.2%]');
    if (ouDiv >= 10.0 && d1Sig !== 'GREEN' && ouFO >= 1.88) ouTags.push('OU-M4诱大杀小[64.7%]');
    if (!ouTags.length && v2.evUn >= 0.12) ouTags.push(`OU-M1高EV小[+${Math.round(v2.evUn * 100)}%]`);

    const upTeam = upperSide === 0 ? raw.home : raw.away;
    const loTeam = upperSide === 0 ? raw.away : raw.home;
    const upLineS = formatAhForSide(ahFLine, upperSide);
    const loLineS = formatAhForSide(ahFLine, lowerSide);
    const rwRiskFlagged = Boolean(rwTags.length && (synF >= 98.5 || b365UpBait >= 2.0 || (d1Sig === 'RED' && upF >= 1.95)));

    let wing = 'ISO', grade = 'C', stake = 0, ahPick = null, ahPickSide = null, ahPickOdds = null;
    if (lwTags.length && !rwTags.length) {
      wing = 'LEFT'; ahPick = `${loTeam} ${loLineS} @${loF.toFixed(2)}`; ahPickSide = 'LO'; ahPickOdds = loF;
      grade = (lwTags.length + cbLower.length + drTags.length) >= 3 ? 'S' : 'A';
      stake = grade === 'S' ? 1.5 : 1.2;
    } else if (rwTags.length && !lwTags.length) {
      wing = 'RIGHT';
      if (rwRiskFlagged) { grade = 'WARN'; stake = 0; ahPick = `降权/弃亚(${upTeam} 触发跨庄/红灯排雷)`; }
      else {
        ahPick = `${upTeam} ${upLineS} @${upF.toFixed(2)}`; ahPickSide = 'UP'; ahPickOdds = upF;
        grade = rwTags.length >= 3 ? 'S' : (rwTags.length === 2 ? 'A+' : 'A');
        stake = grade === 'S' ? 1.5 : (grade === 'A+' ? 1.2 : 1.0);
      }
    } else if (cbLower.length && !rwTags.length) {
      wing = 'LEFT_CB'; ahPick = `${loTeam} ${loLineS} @${loF.toFixed(2)}`; ahPickSide = 'LO'; ahPickOdds = loF;
      grade = cbLower.length >= 2 ? 'A' : 'B';
      stake = grade === 'A' ? 1.0 : 0.6;
    } else if (ouTags.length) {
      wing = 'UNDER_ONLY';
      grade = (ouTags[0].includes('OU-M3') || ouTags[0].includes('OU-M4')) ? 'A' : 'B';
      stake = grade === 'A' ? 1.0 : 0.8;
    }

    return {
      id: raw.id, uid: raw.uid, ko: raw.ko, lg: raw.lg, home: raw.home, away: raw.away,
      jc: raw.jc, bd: raw.bd, sc: raw.sc, completed: raw.completed, gh: raw.gh, ga: raw.ga,
      wing, grade, stake, rwRiskFlagged, ahPick, ahPickSide, ahPickOdds,
      ouPick: ouTags.length ? `小${oufLine} @${ouFU.toFixed(2)}` : null,
      drawPick: drTags.length ? `平局 @${b365Fo[1].toFixed(2)}` : null,
      ahLine: ahFLine, ahStr: `${ahIni.s || ahILine}→${ahFin.s || ahFLine}`, ahFH, ahFA,
      upperSide, upF, loF, ouLine: oufLine, ouStr: `${ouILine}→${oufLine}`, ouFO, ouFU, b365Fo,
      metrics: {
        lh: roundN(lhF, 2), la: roundN(laF, 2), sumLam: roundN(sumLam, 2), tauDraw: roundN(tauDraw, 2),
        favPM: roundN(favPM, 1), sFav: roundN(sFav, 2), favKRank, d1Sig,
        synRetIni: roundN(synI, 2), synRetFin: roundN(synF, 2), synRetDelta: synDelta,
        spreadFav: roundN(spreadF[favIdx], 2), b365UpBait: roundN(b365UpBait, 2),
      },
      tags: { left: lwTags, cbLower, draw: drTags, right: rwTags, win: fwTags, ou: ouTags, alerts: cbAlerts },
      top3: v2.top3,
    };
  }

  function buildStaggeredParlays(results, maxPairs = 4) {
    const cands = results.filter(r => (r.ahPickSide === 'UP' || r.ahPickSide === 'LO') && ['S', 'A+', 'A'].includes(r.grade) && !r.rwRiskFlagged);
    const rankG = { 'S': 0, 'A+': 1, 'A': 2 };
    cands.sort((a, b) => (rankG[a.grade] - rankG[b.grade]) || (b.stake - a.stake) || a.ko.localeCompare(b.ko));
    const parlays = [], used = new Set();
    for (let i = 0; i < cands.length && parlays.length < maxPairs; i++) {
      const a = cands[i];
      if (used.has(a.uid)) continue;
      for (let j = i + 1; j < cands.length; j++) {
        const b = cands[j];
        if (used.has(b.uid) || a.lg === b.lg || a.ko === b.ko) continue;
        parlays.push({
          title: `错峰2串1 #${parlays.length + 1}`,
          leg1: `#${a.id} ${a.home} vs ${a.away} → ${a.ahPick} (${a.ko.slice(11)})`,
          leg2: `#${b.id} ${b.home} vs ${b.away} → ${b.ahPick} (${b.ko.slice(11)})`,
          combinedOdds: roundN((a.ahPickOdds || 1.85) * (b.ahPickOdds || 1.85), 2),
          stake: 0.6,
          uids: [a.uid, b.uid],
        });
        used.add(a.uid); used.add(b.uid);
        break;
      }
    }
    return parlays;
  }

  function analyzeBatchV36(matches) {
    const results = matches.map(analyzeMatchV36);
    return {
      summary: {
        total: results.length,
        left: results.filter(r => r.wing === 'LEFT').length,
        leftCb: results.filter(r => r.wing === 'LEFT_CB').length,
        right: results.filter(r => r.wing === 'RIGHT' && !r.rwRiskFlagged).length,
        rightWarn: results.filter(r => r.wing === 'RIGHT' && r.rwRiskFlagged).length,
        underOnly: results.filter(r => r.wing === 'UNDER_ONLY').length,
        iso: results.filter(r => r.wing === 'ISO').length,
        conflict: 0,
        jcCount: results.filter(r => r.jc).length,
      },
      matches: results,
      parlays: buildStaggeredParlays(results),
    };
  }

  function diffSnapshots(prevList, currList) {
    const prevMap = new Map(prevList.map(r => [`${r.home} vs ${r.away}`, r]));
    const diffs = [];
    for (const cur of currList) {
      const key = `${cur.home} vs ${cur.away}`;
      const old = prevMap.get(key);
      if (!old) { diffs.push({ id: cur.id, match: key, severity: 'INFO', detail: `新增赛事：${cur.wing} / ${cur.ahPick || cur.ouPick || '观望'}` }); continue; }
      const ch = [];
      let sev = 'LOW';
      if (old.wing !== cur.wing || old.ahPickSide !== cur.ahPickSide) { ch.push(`方向变动: ${old.wing} → ${cur.wing}(${cur.ahPick || '无'})`); sev = 'HIGH'; }
      if (old.grade !== cur.grade) { ch.push(`评级变动: ${old.grade} → ${cur.grade}`); sev = 'HIGH'; }
      if (old.ahLine !== cur.ahLine) { ch.push(`亚盘变盘: ${old.ahLine} → ${cur.ahLine}`); sev = 'HIGH'; }
      if (Math.abs(old.upF - cur.upF) >= 0.04) { ch.push(`上水异动: ${old.upF.toFixed(2)} → ${cur.upF.toFixed(2)}`); if (sev === 'LOW') sev = 'MEDIUM'; }
      if (Math.abs(old.metrics.synRetFin - cur.metrics.synRetFin) >= 0.5) { ch.push(`合成返还: ${old.metrics.synRetFin}% → ${cur.metrics.synRetFin}%`); if (sev === 'LOW') sev = 'MEDIUM'; }
      if (Math.abs(old.metrics.b365UpBait - cur.metrics.b365UpBait) >= 0.8) { ch.push(`B365派发: ${old.metrics.b365UpBait}% → ${cur.metrics.b365UpBait}%`); if (sev === 'LOW') sev = 'MEDIUM'; }
      if (ch.length) diffs.push({ id: cur.id, match: key, severity: sev, detail: ch.join('；') });
    }
    return diffs;
  }

  function settleAndGenerateReview(analysis, scoreMap, dateStr) {
    const dStr = dateStr || new Date().toISOString().slice(0, 10);
    const matches = analysis.matches || [];
    const parlays = analysis.parlays || [];
    const buckets = { LEFT_AH: [], LEFT_CB_AH: [], RIGHT_AH: [], OU_UNDER: [], DRAW_LOCK: [], ALL_SINGLE: [] };
    const uidMult = {};
    const rows = [];

    for (const r of matches) {
      let gh = r.gh, ga = r.ga, done = r.completed;
      if (scoreMap) {
        const rawSc = scoreMap[String(r.id)] || scoreMap[r.uid] || scoreMap[`${r.home} vs ${r.away}`];
        const parsed = parseScoreText(rawSc);
        if (parsed) { gh = parsed[0]; ga = parsed[1]; done = true; }
      }
      if (!done || gh == null || ga == null) continue;
      const [ahH, ahA] = settleAh(gh, ga, r.ahLine, r.ahFH, r.ahFA);
      const upP = r.upperSide === 0 ? ahH : ahA;
      const loP = r.upperSide === 0 ? ahA : ahH;
      const unP = settleOu(gh + ga, r.ouLine, r.ouFO, r.ouFU)[1];
      const drP = gh === ga ? (r.b365Fo[1] - 1) : -1;

      let rowPnl = 0;
      const notes = [];
      if (r.ahPickSide === 'LO') {
        const st = r.stake || 1; const p = loP * st; rowPnl += p;
        buckets[r.wing === 'LEFT' ? 'LEFT_AH' : 'LEFT_CB_AH'].push(loP);
        buckets.ALL_SINGLE.push(p); uidMult[r.uid] = 1 + loP;
        notes.push(`亚下(${p >= 0 ? '+' : ''}${p.toFixed(2)}u)`);
      } else if (r.ahPickSide === 'UP') {
        const st = r.stake || 1; const p = upP * st; rowPnl += p;
        buckets.RIGHT_AH.push(upP); buckets.ALL_SINGLE.push(p); uidMult[r.uid] = 1 + upP;
        notes.push(`亚上(${p >= 0 ? '+' : ''}${p.toFixed(2)}u)`);
      }
      if (r.ouPick) {
        const st = r.wing === 'UNDER_ONLY' ? 1.0 : 0.8; const p = unP * st; rowPnl += p;
        buckets.OU_UNDER.push(unP); buckets.ALL_SINGLE.push(p);
        notes.push(`小球(${p >= 0 ? '+' : ''}${p.toFixed(2)}u)`);
      }
      if (r.drawPick) {
        const p = drP * 0.5; rowPnl += p;
        buckets.DRAW_LOCK.push(drP); buckets.ALL_SINGLE.push(p);
        notes.push(`搏平(${p >= 0 ? '+' : ''}${p.toFixed(2)}u)`);
      }
      rows.push({ id: r.id, lg: r.lg, match: `${r.home} vs ${r.away}`, score: `${gh}:${ga}`, wing: r.wing, grade: r.grade, picks: [r.ahPick, r.ouPick, r.drawPick].filter(Boolean).join(' / ') || '观望', detail: notes.join('；') || '观望', pnl: roundN(rowPnl, 2) });
    }

    const parlayPnls = [];
    const pRows = parlays.map(p => {
      const m1 = uidMult[p.uids[0]], m2 = uidMult[p.uids[1]];
      if (m1 != null && m2 != null) {
        const mult = m1 * m2; const pnl = roundN((mult - 1) * (p.stake || 0.6), 2);
        parlayPnls.push(pnl);
        return { ...p, settled: true, mult: roundN(mult, 3), pnl };
      }
      return { ...p, settled: false, mult: null, pnl: 0 };
    });

    const calcStat = (arr) => {
      if (!arr.length) return { n: 0, w: 0, p: 0, l: 0, acc: 0, pnl: 0, roi: 0 };
      const w = arr.filter(x => x > 1e-6).length;
      const l = arr.filter(x => x < -1e-6).length;
      const pnl = roundN(arr.reduce((a, b) => a + b, 0), 2);
      return { n: arr.length, w, p: arr.length - w - l, l, acc: roundN(w / Math.max(1, w + l) * 100, 1), pnl, roi: roundN(pnl / arr.length * 100, 1) };
    };
    const stats = {};
    for (const k of Object.keys(buckets)) stats[k] = calcStat(buckets[k]);
    stats.PARLAY = calcStat(parlayPnls);
    const totalPnl = roundN(buckets.ALL_SINGLE.reduce((a, b) => a + b, 0) + parlayPnls.reduce((a, b) => a + b, 0), 2);

    const lines = [
      `# DualWing v3.6 手机端离线自动复盘报告（${dStr}）`, '',
      `- **结算场次**：${rows.length} / ${matches.length} 场`,
      `- **当日组合总净利**：**\`${totalPnl >= 0 ? '+' : ''}${totalPnl.toFixed(2)}u\`**`, '',
      '## 一、分策略结算汇总', '',
      '| 策略模块 | 场次（胜/走/负） | 无走水胜率 | 净利 | ROI |',
      '| --- | --- | --- | --- | --- |',
      ...[['LEFT_AH', '左翼核心下盘'], ['LEFT_CB_AH', 'v3.6 跨庄新增下盘'], ['RIGHT_AH', '右翼纯血上盘'], ['OU_UNDER', '大小球锁小'], ['DRAW_LOCK', '左翼锁平'], ['PARLAY', '错峰2串1']].map(([k, lbl]) => {
        const d = stats[k];
        return `| **${lbl}** | ${d.n}（${d.w}W/${d.p}P/${d.l}L） | ${d.acc.toFixed(1)}% | ${d.pnl >= 0 ? '+' : ''}${d.pnl.toFixed(2)}u | ${d.roi >= 0 ? '+' : ''}${d.roi.toFixed(1)}% |`;
      }), '',
      '## 二、逐场明细', '',
      '| 场次 | 比分 | 阵营 | 推荐 | 结算 |',
      '| --- | --- | --- | --- | --- |',
      ...rows.map(r => `| #${r.id} ${r.lg} ${r.match} | **${r.score}** | ${r.wing}(${r.grade}) | ${r.picks} | ${r.detail}（**${r.pnl >= 0 ? '+' : ''}${r.pnl.toFixed(2)}u**） |`),
    ];
    return { date: dStr, settledCount: rows.length, totalCount: matches.length, totalPnl, stats, rows, parlays: pRows, markdown: lines.join('\n') + '\n' };
  }

  root.DualWingV36 = {
    parseInputPayload, parseV95Text, parseSportteryJson,
    analyzeMatchV36, analyzeBatchV36, diffSnapshots, settleAndGenerateReview,
  };
})(typeof window !== 'undefined' ? window : globalThis);
