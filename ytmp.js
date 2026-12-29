const axios = require('axios');

const SITE = (process.env.YTMP3_SITE || 'https://ytmp3.ng').replace(/\/+$/, '');
const APISYU = (process.env.YTMP3_API || 'https://apisyu.com').replace(/\/+$/, '');
const PROGRES = process.env.YTMP3_PROGRES || 'https://p.lbserver.xyz/api/progress';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const KUALITAS = {
  mp3: [320, 256, 192, 128, 64],
  mp4: [1080, 720, 480, 360, 240],
};

const tidur = (ms) => new Promise((r) => setTimeout(r, ms));

const bersih = (s) =>
  String(s ?? '')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .trim()
    .replace(/^['"`<]+/, '')
    .replace(/['"`>]+$/, '')
    .trim();

const keJson = (data) => {
  if (typeof data !== 'string') return data;
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
};

const kue = new Map();

const jar = (url) => {
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    host = '';
  }
  if (!kue.has(host)) kue.set(host, new Map());
  return kue.get(host);
};

const http = axios.create({
  timeout: 30000,
  headers: { 'User-Agent': UA, 'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8' },
  validateStatus: () => true,
});

http.interceptors.request.use((cfg) => {
  const isi = jar(cfg.url || '');
  if (isi.size) {
    cfg.headers.Cookie = [...isi].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  return cfg;
});

http.interceptors.response.use((res) => {
  const raw = res.headers['set-cookie'];
  if (!raw) return res;
  const isi = jar(res.config.url || '');
  for (const line of [].concat(raw)) {
    const pair = String(line).split(';')[0];
    const i = pair.indexOf('=');
    if (i <= 0) continue;
    isi.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
  return res;
});

const ambilId = (input) => {
  const s = bersih(input);
  if (!s) return null;
  const m = s.match(
    /(?:[?&]v=|youtu\.be\/|\/embed\/|\/shorts\/|\/live\/|\/watch\/)([A-Za-z0-9_-]{11})/,
  );
  if (m) return m[1];
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  return null;
};

const embedUntuk = (id) => ({
  mp3: `https://lil.sounddownmp3.com/ea.php?link=${encodeURIComponent(id)}`,
  mp4: `${APISYU}/embed/mp4/${id}?lang=en`,
});

const itemYt = (id) => ({
  id,
  judul: null,
  channel: null,
  sumber: 'yt',
  thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  url: `https://www.youtube.com/watch?v=${id}`,
});

async function cari(query, batas = 10) {
  const q = bersih(query);
  if (!q) throw new Error('Query kosong');

  const url = `${SITE}/grab/json/?q=${encodeURIComponent(q)}`;
  const res = await http.get(url, {
    headers: {
      Accept: 'application/json, text/javascript, */*; q=0.01',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: `${SITE}/`,
    },
  });

  const data = keJson(res.data);
  if (!data) throw new Error(`Respons bukan JSON (status ${res.status})`);

  const items = Array.isArray(data.items) ? data.items : [];
  const n = Number(batas) > 0 ? Number(batas) : 10;

  return {
    sumber: url,
    query: q,
    jumlah: items.length,
    hasil: items.slice(0, n).map((it) => ({
      id: it.id,
      judul: it.title || null,
      channel: it.channel || null,
      sumber: it.src || 'yt',
      thumbnail: it.thumbnail || `https://i.ytimg.com/vi/${it.id}/hqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${it.id}`,
    })),
  };
}

function info(input) {
  const id = ambilId(input);
  if (!id) throw new Error(`Bukan URL atau ID YouTube: ${input}`);

  return {
    id,
    url: `https://www.youtube.com/watch?v=${id}`,
    thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    audio: [...KUALITAS.mp3].sort((a, b) => a - b).map((k) => `${k} kbps`),
    video: [...KUALITAS.mp4].sort((a, b) => a - b).map((k) => `${k}p`),
    embed: embedUntuk(id),
  };
}

const urutkan = (format, diminta) => {
  const daftar = KUALITAS[format];
  const n = Number(diminta);
  if (!Number.isFinite(n) || !daftar.includes(n)) return [...daftar];
  return [n, ...daftar.filter((k) => k !== n)];
};

async function bukaEmbed(format, id) {
  const ref = `${APISYU}/embed/${format}/${id}`;
  await http.get(ref, {
    headers: {
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      Referer: `${SITE}/`,
    },
  });
  return ref;
}

async function api(ref, data) {
  const res = await http.post(`${APISYU}/api`, new URLSearchParams(data).toString(), {
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Requested-With': 'XMLHttpRequest',
      Accept: 'application/json, text/javascript, */*; q=0.01',
      Referer: ref,
    },
  });
  return keJson(res.data);
}

async function pantau(pid, batas) {
  while (Date.now() < batas) {
    const res = await http.get(`${PROGRES}?id=${encodeURIComponent(pid)}`, {
      headers: { Accept: 'application/json' },
    });
    const d = keJson(res.data);
    if (d && d.text === 'Finished' && d.download_url) return d.download_url;
    if (d && d.success === false) return null;
    await tidur(2500);
  }
  return null;
}

const ukuranDari = (v, format, kualitas) => {
  const peta = v && v.size && v.size[format];
  if (!peta) return null;
  return peta[String(kualitas)] || null;
};

async function ubah(format, id, kualitas, batas) {
  const ref = await bukaEmbed(format, id);
  await api(ref, { acc: 's', format, idyt: id, quality: kualitas });

  let geo = 0;
  let tanpaPid = 0;
  let ukuran = null;

  while (Date.now() < batas) {
    const v = await api(ref, { acc: 'v', format, idyt: id, quality: kualitas });

    if (!v) {
      await tidur(1500);
      continue;
    }

    if (v.size && typeof v.size === 'object') ukuran = v.size;

    if (v.status === 'completed' && v.download) {
      return { ok: true, url: v.download, ukuran: ukuranDari(v, format, kualitas), tersedia: ukuran };
    }

    if (v.status === 'ok' && v.queue) {
      const g = await api(ref, { acc: 'g', format, idyt: id, quality: kualitas });
      if (g && g.pid) {
        tanpaPid = 0;
        const link = await pantau(g.pid, batas);
        if (link) return { ok: true, url: link, ukuran: ukuranDari(v, format, kualitas), tersedia: ukuran };
      } else {
        tanpaPid++;
        if (tanpaPid >= 3) return { ok: false, alasan: 'server tidak memberi pid', tersedia: ukuran };
      }
      await tidur(1500);
      continue;
    }

    if (v.status === 'failed' && v.m === 'geo-format') {
      geo++;
      if (geo >= 5) return { ok: false, alasan: 'geo-format', tersedia: ukuran };
      await tidur(1200);
      continue;
    }

    await tidur(2500);
  }

  return { ok: false, alasan: 'waktu habis', tersedia: ukuran };
}

async function link(input, opsi = {}, meta = null) {
  const id = ambilId(input);
  if (!id) throw new Error(`Bukan URL atau ID YouTube: ${input}`);

  const data = meta || itemYt(id);
  const batas = Date.now() + (Number(opsi.tunggu) > 0 ? Number(opsi.tunggu) : 120) * 1000;

  const hasil = {
    id,
    url: data.url || `https://www.youtube.com/watch?v=${id}`,
    judul: data.judul || null,
    channel: data.channel || null,
    thumbnail: data.thumbnail || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    mp3: [],
    mp4: [],
    embed: data.embed || embedUntuk(id),
    ukuran: null,
  };

  const format =
    opsi.format && opsi.format.length
      ? opsi.format.filter((f) => KUALITAS[f])
      : ['mp3', 'mp4'];

  const gagal = [];
  const perKualitas = (Number(opsi.perKualitas) > 0 ? Number(opsi.perKualitas) : 60) * 1000;

  for (const f of format) {
    for (const k of urutkan(f, opsi[f])) {
      if (Date.now() >= batas) {
        gagal.push({ format: f, kualitas: k, alasan: 'waktu habis' });
        break;
      }
      const r = await ubah(f, id, k, Math.min(batas, Date.now() + perKualitas));
      if (!hasil.ukuran && r.tersedia) hasil.ukuran = r.tersedia;
      if (r.ok) {
        hasil[f].push({ kualitas: k, url: r.url, ukuran: r.ukuran || null });
        if (!opsi.semua) break;
        continue;
      }
      gagal.push({ format: f, kualitas: k, alasan: r.alasan });
      if (r.alasan === 'waktu habis' || r.alasan === 'geo-format' || r.alasan === 'server tidak memberi pid') break;
    }
  }

  if (gagal.length) hasil.gagal = gagal;
  return hasil;
}

async function search(query, opsi = {}) {
  const id = ambilId(query);

  let dasar;
  let daftar;

  if (id) {
    daftar = [itemYt(id)];
    dasar = { sumber: null, query: id, id_input: id, langsung: true, jumlah: 1 };
  } else {
    const r = await cari(query, opsi.batas);
    daftar = r.hasil;
    dasar = { sumber: r.sumber, query: r.query, id_input: null, jumlah: r.jumlah };
  }

  const hasil = [];
  for (const it of daftar) {
    const baru = { ...it, mp3: [], mp4: [] };
    if (opsi.tanpaAudio) {
      baru.catatan = 'audio tidak diambil (--tanpa-audio)';
      hasil.push(baru);
      continue;
    }
    try {
      const l = await link(it.id, opsi, { ...it, embed: embedUntuk(it.id) });
      baru.mp3 = l.mp3;
      baru.mp4 = l.mp4;
      if (l.ukuran) baru.ukuran = l.ukuran;
      if (l.gagal) baru.gagal = l.gagal;
    } catch (e) {
      baru.gagal = [{ alasan: e.message }];
    }
    hasil.push(baru);
  }

  return { ...dasar, hasil };
}

const args = process.argv.slice(2);
const hasFlag = (name) => args.includes(`--${name}`);
const flagValue = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const print = (data) => process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);

const PERINTAH = new Set(['search', 'info', 'get', 'mp3', 'mp4']);

const formatDari = (cmd) => {
  const f = flagValue('format');
  if (cmd === 'mp3' || cmd === 'mp4') return [cmd];
  return f ? String(f).split(',').map((s) => s.trim()) : undefined;
};

const USAGE = `Pakai:
  node ytmp.js "<url youtube | id>" [--mp3 320] [--mp4 720] [--format mp3,mp4] [--semua] [--tunggu 120] [--per-kualitas 60]
  node ytmp.js get "<url|id>" [--mp3 320] [--mp4 720] [--format mp3,mp4] [--semua] [--tunggu 120] [--per-kualitas 60]
  node ytmp.js mp3 "<url|id>" [--tunggu 120]
  node ytmp.js mp4 "<url|id>" [--mp4 720] [--tunggu 120]
  node ytmp.js info "<url|id>"
  node ytmp.js search "<kata kunci>" [--batas 3] [--mp3 320] [--mp4 720] [--format mp3,mp4] [--semua] [--tanpa-audio]`;

(async () => {
  let command = args[0];
  let input = args[1];

  if (command && !PERINTAH.has(command) && ambilId(command)) {
    input = command;
    command = 'get';
  }

  if (!command || !input) {
    console.error(USAGE);
    process.exit(1);
  }

  const opsi = {
    mp3: flagValue('mp3'),
    mp4: flagValue('mp4'),
    semua: hasFlag('semua'),
    tunggu: flagValue('tunggu'),
    perKualitas: flagValue('per-kualitas'),
  };

  if (command === 'search') {
    print(
      await search(input, {
        ...opsi,
        batas: flagValue('batas') || 3,
        format: formatDari('search'),
        tanpaAudio: hasFlag('tanpa-audio'),
      }),
    );
  } else if (command === 'info') {
    print(info(input));
  } else if (command === 'get' || command === 'mp3' || command === 'mp4') {
    print(await link(input, { ...opsi, format: formatDari(command) }));
  } else {
    console.error(`Perintah tidak dikenal: ${command}\n\n${USAGE}`);
    process.exit(1);
  }
})().catch((e) => {
  console.error(
    JSON.stringify(
      { error: e.message, status: e.status || (e.response && e.response.status) || null },
      null,
      2,
    ),
  );
  process.exit(1);
});