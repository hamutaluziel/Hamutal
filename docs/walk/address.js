'use strict';
/* Offline Tel Aviv-Yafo address search over the municipal address list (addresses.json).
   Tolerant of word order ("Israel Ashkenazi" = "אשכנזי ישראל"), English transliteration
   variants (ashkenazy / ashkenazi, yisrael / israel), Hebrew spelling marks and typos. */
const AddressSearch = (() => {
  let data = null, loading = null;

  const CITY = /\b(tel[\s-]*aviv(?:[\s-]*(?:yafo|jaffa))?|telaviv|tlv|yafo|jaffa|israel\s*$)\b|תל[\s-]*אביב(?:[\s-]*יפו)?|ת"א|ת״א|יפו/gi;
  const STREET_WORDS = /\b(st|street|str|rd|road|ave|avenue|blvd)\b\.?|(^|\s)(רחוב|רח'|רח׳|רח)(?=\s|$)/gi;
  const FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
  const isHeb = s => /[\u0590-\u05FF]/.test(s);
  // street-type words: optional on both sides
  const STOP_HE = new Set(['שדרות', 'שד', 'רחוב', 'רח', 'כיכר', 'סמטת', 'סמ']);
  const STOP_EN = new Set(['sderot', 'sdrot', 'shderot', 'sd', 'blvd', 'boulevard', 'kikar', 'square', 'simtat', 'lane', 'st', 'street', 'rd']);

  function normHe(t) {
    return t.replace(/[\u0591-\u05C7]/g, '').replace(/["'`׳״\-.]/g, '').replace(/[ךםןףץ]/g, c => FINALS[c]);
  }
  // reduce English transliteration variants to one spelling
  function normEn(t) {
    t = t.toLowerCase().replace(/[^a-z]/g, '');
    t = t.replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/q/g, 'k').replace(/w/g, 'v')
      .replace(/kh|ch/g, 'h').replace(/tz|ts|z/g, 'z').replace(/ee/g, 'i').replace(/oo/g, 'u')
      .replace(/y/g, 'i').replace(/ei|ai/g, 'i').replace(/([a-z])\1+/g, '$1');
    if (t.length > 3) t = t.replace(/h$/, '');
    return t;
  }
  const skel = t => t[0] + t.slice(1).replace(/[aeiou]/g, '');
  // consonant classes shared by English spellings and Hebrew letters (h and vowels dropped)
  const HE_CLASS = { 'ב': 'b', 'ג': 'g', 'ד': 'd', 'ז': 's', 'ט': 't', 'ת': 't', 'כ': 'k', 'ק': 'k', 'ל': 'l', 'מ': 'm', 'נ': 'n', 'ס': 's', 'ש': 's', 'צ': 's', 'פ': 'p', 'ר': 'r' };
  const heSk = t => [...normHe(t)].map(c => HE_CLASS[c] || '').join('');
  function enSk(t) {
    t = t.toLowerCase().replace(/[^a-z]/g, '').replace(/sh|ch|kh|th|ph|tz|ts/g, m => ({ sh: 's', ch: 'h', kh: 'k', th: 't', ph: 'p', tz: 's', ts: 's' })[m]);
    return [...t].map(c => ({ b: 'b', v: 'b', w: 'b', p: 'p', f: 'p', s: 's', z: 's', c: 'k', x: 's', k: 'k', q: 'k', g: 'g', j: 'g', d: 'd', t: 't', l: 'l', m: 'm', n: 'n', r: 'r' })[c] || '').join('').replace(/(.)\1+/g, '$1');
  }
  function skSim(q, t) {
    if (!q || !t || q.length < 2 || t.length < 2) return 0;
    if (q === t) return 0.8;
    if (q.length >= 3 && t.length >= 3 && (t.startsWith(q) || q.startsWith(t))) return 0.72;
    if (Math.max(q.length, t.length) >= 4 && lev(q, t) === 1) return 0.66;
    return 0;
  }
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 3) return 9;
    const d = Array.from({ length: a.length + 1 }, (_, i) => i);
    for (let j = 1; j <= b.length; j++) {
      let prev = d[0]; d[0] = j;
      for (let i = 1; i <= a.length; i++) { const tmp = d[i]; d[i] = Math.min(d[i] + 1, d[i - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = tmp; }
    }
    return d[a.length];
  }
  function tokSim(q, t) {
    if (!q || !t) return 0;
    if (q === t) return 1;
    if (q.length >= 3 && (t.startsWith(q) || q.startsWith(t) && t.length >= 3)) return 0.88;
    if (q.length >= 3 && t.length >= 3 && skel(q) === skel(t)) return 0.85;
    const d = lev(q, t), L = Math.max(q.length, t.length);
    if (L >= 4 && d === 1) return 0.82;
    if (L >= 7 && d === 2) return 0.7;
    return 0;
  }
  // order-free match of query tokens against a street's tokens
  function streetScore(qt, st, sim = tokSim) {
    if (!st.length) return 0;
    let total = 0; const used = new Set();
    for (const q of qt) {
      let best = 0, bi = -1;
      st.forEach((t, i) => { if (used.has(i)) return; const s = sim(q, t); if (s > best) { best = s; bi = i; } });
      if (bi >= 0) used.add(bi);
      total += best;
    }
    const cover = total / qt.length;
    return cover - 0.08 * (st.length - used.size);   // small penalty for street words the query didn't mention
  }

  async function load(url) {
    if (data) return data;
    if (!loading) loading = fetch(url).then(r => { if (!r.ok) throw new Error('addresses ' + r.status); return r.json(); }).then(j => {
      const [la0, ln0] = j.origin, sc = j.scale;
      data = j.streets.map(([he, en, flat]) => {
        const nums = []; for (let i = 0; i < flat.length; i += 3) nums.push([flat[i], la0 + flat[i + 1] / sc, ln0 + flat[i + 2] / sc]);
        const heWords = he.split(/[\s\-־]+/).filter(w => !STOP_HE.has(normHe(w)));
        return { he, en, nums, heT: heWords.map(normHe).filter(Boolean), enT: en.split(/[\s\-]+/).map(normEn).filter(w => w && !STOP_EN.has(w)), skT: heWords.map(heSk).filter(Boolean) };
      });
      return data;
    }).catch(e => { loading = null; throw e; });
    return loading;
  }

  const title = s => s.toLowerCase().replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase());

  function search(q, limit = 6) {
    if (!data) return [];
    let s = ' ' + q + ' ';
    s = s.replace(/[,;()]/g, ' ').replace(CITY, ' ').replace(STREET_WORDS, ' ');
    // a half-typed city name at the end: "tel a", "tel av", "תל א"
    s = s.replace(/\s(tel(\s+a[a-z]*)?|תל(\s+א\S*)?)\s*$/i, ' ');
    const numM = s.match(/(^|\s)(\d{1,4})([א-תa-zA-Z])?(?=\s|$)/);
    const num = numM ? +numM[2] : null;
    if (numM) s = s.replace(numM[0], ' ');
    const words = s.split(/[\s\-־]+/).filter(w => w && (w.length > 1 || isHeb(w)) && !STOP_EN.has(normEn(w)) && !STOP_HE.has(normHe(w)));
    if (!words.length) return [];
    const heb = isHeb(words.join(''));
    const qt = words.map(w => isHeb(w) ? normHe(w) : normEn(w)).filter(Boolean);
    if (!qt.length) return [];
    const qsk = heb ? [] : words.map(enSk).filter(Boolean);
    const scored = [];
    for (const st of data) {
      // English queries: the municipal English name, or the sound of the Hebrew name
      const sc = heb ? streetScore(qt, st.heT) : Math.max(streetScore(qt, st.enT), streetScore(qsk, st.skT, skSim));
      if (sc >= 0.6) scored.push([sc, st]);
    }
    scored.sort((a, b) => b[0] - a[0]);
    const out = [];
    for (const [sc, st] of scored.slice(0, limit)) {
      let hit = null, exact = false;
      if (num != null) {
        hit = st.nums.find(n => n[0] === num); exact = !!hit;
        if (!hit) { // nearest house number, same side of the street first
          let best = null;
          for (const n of st.nums) { const d = Math.abs(n[0] - num) + (n[0] % 2 !== num % 2 ? 1000 : 0); if (!best || d < best[0]) best = [d, n]; }
          hit = best && best[1];
        }
      }
      if (!hit) hit = st.nums[Math.floor(st.nums.length / 2)];
      if (!hit) continue;
      const n = hit[0];
      const enName = st.en ? title(st.en) : '';
      const label = (enName ? `${enName} ${n}` : `${st.he} ${n}`) + ` · ${st.he} ${n}` + (num != null && !exact ? ` (nearest to ${num})` : '');
      out.push({ label, lat: hit[1], lng: hit[2], hn: exact ? String(num) : null, score: sc + (exact ? 0.05 : 0), official: true });
    }
    return out;
  }
  // the closest municipal address to a point (for "use my location")
  function nearest(lat, lng) {
    if (!data) return null;
    const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540;
    let best = null;
    for (const st of data) for (const n of st.nums) {
      const d = Math.hypot((n[2] - lng) * kx, (n[1] - lat) * ky);
      if (!best || d < best.dist) best = { dist: d, st, n };
    }
    if (!best) return null;
    const enName = best.st.en ? title(best.st.en) : '';
    return { dist: best.dist, label: (enName ? enName + ' ' + best.n[0] + ' · ' : '') + best.st.he + ' ' + best.n[0] };
  }
  return { load, search, nearest, get ready() { return !!data; } };
})();
