const axios = require('axios');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SITE = (process.env.PORTRAITART_SITE || 'https://portraitart.app').replace(/\/+$/, '');
const ASAL = (() => {
  try {
    return new URL(SITE).origin;
  } catch {
    return null;
  }
})();
const UA = 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0';
const MAKS_BYTE = 20971520;
const MIN_PIKSEL =
  Number(process.env.PORTRAITART_MIN_PIKSEL) > 0 ? Number(process.env.PORTRAITART_MIN_PIKSEL) : 512;

const GAYA = [
  'aboriginal-dot-painting', 'acrylic-painting', 'african-tribal-art', 'american-pop-art',
  'amigurumi-doll', 'bold-line', 'bw-illustration', 'caricature-bold-line', 'caricature-drawing',
  'caricature-illustration', 'caricature-lineart', 'caricature-painting', 'caricature-watercolor',
  'cartoon-3d', 'cartoon-chibi', 'cartoon-figure', 'cartoon-ghibli', 'cartoon-illustration',
  'cartoon-storybook', 'cartoon-watercolor', 'charcoal-sketch', 'child-drawing', 'chinese-gongbi',
  'chinese-ink-bw', 'chinese-ink-color', 'chinese-paper-cutting', 'color-bold-line',
  'color-continuous-line', 'color-lineart', 'colored-pencil-sketch', 'coloring-page',
  'continuous-line', 'crayon-drawing', 'cross-sketch', 'indian-madhubani', 'indian-warli',
  'ink-sketch', 'isometric-miniature', 'japanese-sumi-e', 'japanese-ukiyo-e', 'korean-minhwa-art',
  'line-wash', 'lineart', 'low-polygon-model', 'mexican-mural-art', 'minimalist-geometric-art',
  'minimalist-illustration', 'mosaic-art', 'neon-light', 'oil-painting', 'origma-paper-folding',
  'painting-academism', 'painting-cubism', 'painting-impressionism', 'painting-post-impressionism',
  'painting-realism', 'painting-rococo', 'painting-romanticism', 'painting-surrealism', 'papercraft',
  'pencil-sketch', 'pixel-art', 'polygon-lineart', 'pop-art', 'quilling-art', 'sculpture-bronze',
  'sculpture-ceramic', 'sculpture-clay', 'sculpture-crystal', 'sculpture-glass', 'sculpture-marble',
  'sculpture-murano-glass', 'sculpture-porcelain', 'silhouette-art', 'simple-illustration',
  'sticker-design', 'vector-illustration', 'vibrant-painting', 'vintage-illustration',
  'vintage-realism', 'warm-illustration', 'warm-line-portraits', 'watercolor-illustration',
  'watercolor-painting', 'watercolor-storybook',
];

const POLA_GAYA = /^[a-z0-9][a-z0-9-]{1,39}$/;

const tidur = (ms) => new Promise((r) => setTimeout(r, ms));

let kue = {};
let kueDariPengguna = false;
let sesiSiap = false;

const masukkanKue = (teks) => {
  let ada = false;
  for (const bagian of String(teks || '').split(';')) {
    const i = bagian.indexOf('=');
    if (i <= 0) continue;
    const nama = bagian.slice(0, i).trim();
    const nilai = bagian.slice(i + 1).trim();
    if (!nama) continue;
    if (!nilai) delete kue[nama];
    else {
      kue[nama] = nilai;
      ada = true;
    }
  }
  if (ada) kueDariPengguna = true;
  return ada;
};

const http = axios.create({
  baseURL: SITE,
  timeout: 60000,
  maxRedirects: 0,
  validateStatus: () => true,
  headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
});

const urlKe = (cfg) => {
  try {
    return new URL(cfg.url || '', cfg.baseURL || SITE);
  } catch {
    return null;
  }
};

http.interceptors.request.use((cfg) => {
  const u = urlKe(cfg);
  if (u && u.origin === ASAL) {
    const pasangan = Object.entries(kue);
    if (pasangan.length) cfg.headers.Cookie = pasangan.map(([k, v]) => `${k}=${v}`).join('; ');
  }
  return cfg;
});

http.interceptors.response.use((res) => {
  const u = urlKe(res.config || {});
  if (!u || u.origin !== ASAL) return res;
  const mentah = res.headers['set-cookie'];
  if (!mentah) return res;
  for (const baris of [].concat(mentah)) {
    const inti = String(baris).split(';')[0];
    const i = inti.indexOf('=');
    if (i <= 0) continue;
    const nama = inti.slice(0, i).trim();
    const nilai = inti.slice(i + 1).trim();
    if (!nama) continue;
    if (!nilai || /max-age\s*=\s*0/i.test(baris)) delete kue[nama];
    else kue[nama] = nilai;
  }
  return res;
});

const keJson = (data) => {
  if (data && typeof data === 'object' && !Buffer.isBuffer(data)) return data;
  if (typeof data !== 'string') return null;
  const teks = data.trim();
  if (!teks.startsWith('{') && !teks.startsWith('[')) return null;
  try {
    return JSON.parse(teks);
  } catch {
    return null;
  }
};

const multipart = (boundary, fields, file) => {
  const bagian = [];
  for (const [nama, nilai] of Object.entries(fields)) {
    bagian.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${nama}"\r\n\r\n${nilai}\r\n`),
    );
  }
  if (file) {
    bagian.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.filename}"\r\nContent-Type: ${file.mime}\r\n\r\n`,
      ),
    );
    bagian.push(file.data);
    bagian.push(Buffer.from('\r\n'));
  }
  bagian.push(Buffer.from(`--${boundary}--\r\n`));
  return Buffer.concat(bagian);
};

const mimeDari = (nama, buf) => {
  const ext = path.extname(String(nama || '')).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.length > 2 && buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  return null;
};

const baca24 = (b, o) => b[o] + (b[o + 1] << 8) + (b[o + 2] << 16);

const dimensi = (b) => {
  try {
    if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
      return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    }
    if (b.length > 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
      const jenis = b.toString('ascii', 12, 16);
      if (jenis === 'VP8X') return { width: 1 + baca24(b, 24), height: 1 + baca24(b, 27) };
      if (jenis === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
      if (jenis === 'VP8L') {
        const n = b.readUInt32LE(21);
        return { width: (n & 0x3fff) + 1, height: ((n >> 14) & 0x3fff) + 1 };
      }
    }
    if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) {
          i++;
          continue;
        }
        const penanda = b[i + 1];
        if (penanda >= 0xc0 && penanda <= 0xcf && penanda !== 0xc4 && penanda !== 0xc8 && penanda !== 0xcc) {
          return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
        }
        if (penanda === 0xd8 || penanda === 0x01 || (penanda >= 0xd0 && penanda <= 0xd7)) {
          i += 2;
          continue;
        }
        const panjang = b.readUInt16BE(i + 2);
        if (panjang < 2) break;
        i += 2 + panjang;
      }
    }
  } catch {
    return null;
  }
  return null;
};

const galatDari = (res, cadangan) => {
  const lokasi = String(res.headers.location || '');
  if (res.status >= 300 && res.status < 400 && /\/login/i.test(lokasi)) {
    return new Error('Perlu login. Kirim cookie akun lewat --cookie "..." atau env PORTRAITART_COOKIE.');
  }
  if (res.status === 423) {
    return new Error('Kuota tamu habis (423). Pakai cookie akun lewat --cookie "..." atau env PORTRAITART_COOKIE.');
  }
  if (res.status === 400) return new Error('Gambar ditolak (400). Format harus JPG, PNG, atau WEBP.');
  if (res.status === 401 || res.status === 403) return new Error(`Ditolak (${res.status}). Sesi tidak valid atau belum login.`);
  if (res.status === 500) {
    return new Error('Server membalas 500. Biasanya karena resolusi gambar terlalu kecil (minimal 512 px) atau format tidak didukung.');
  }
  return new Error(`${cadangan} (status ${res.status})`);
};

async function pastikanSesi(opsi = {}) {
  if (sesiSiap && !opsi.paksa) return;
  if (kue.session && !opsi.paksa) {
    sesiSiap = true;
    return;
  }
  if (opsi.paksa) delete kue.session;
  const res = await http.get('/signin-as-guest', {
    headers: { Accept: 'text/html,application/xhtml+xml,*/*;q=0.8', Referer: `${SITE}/` },
  });
  if (!kue.session) throw galatDari(res, 'Gagal membuat sesi tamu');
  sesiSiap = true;
}

async function unggah(file, opsi = {}) {
  const nama = path.basename(String(file || ''));

  let data;
  try {
    data = fs.readFileSync(file);
  } catch {
    throw new Error(`Tidak bisa membaca berkas: ${file}`);
  }
  if (!data.length) throw new Error(`Berkas kosong: ${file}`);
  if (data.length > MAKS_BYTE) throw new Error(`Berkas terlalu besar (${data.length} byte, maks 20MB)`);

  const mime = mimeDari(nama, data);
  if (!mime) throw new Error(`Format tidak didukung: ${nama} (harus JPG, PNG, atau WEBP)`);

  const dariFlag = Number(opsi.width) > 0 && Number(opsi.height) > 0
    ? { width: Number(opsi.width), height: Number(opsi.height) }
    : null;
  const dim = dimensi(data) || dariFlag;
  if (!dim) throw new Error('Dimensi gambar tidak terbaca. Kirim --width dan --height manual.');
  if (Math.min(dim.width, dim.height) < MIN_PIKSEL) {
    throw new Error(
      `Resolusi terlalu kecil: ${dim.width}x${dim.height}. PortraitArt butuh minimal ${MIN_PIKSEL} px pada sisi terpendek.`,
    );
  }

  await pastikanSesi();

  const boundary = `----portraitart${crypto.randomBytes(8).toString('hex')}`;
  const fields = {
    image_data: `data:${mime};base64,${data.toString('base64')}`,
    width: String(dim.width),
    height: String(dim.height),
  };
  const body = multipart(boundary, fields, null);

  const res = await http.post('/image/submit', body, {
    headers: {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      Accept: '*/*',
      Origin: SITE,
      Referer: `${SITE}/`,
    },
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
  });

  if (res.status < 200 || res.status >= 300) throw galatDari(res, 'Upload gagal');

  const d = keJson(res.data);
  if (!d || !d.image_id) throw new Error('Respons upload tidak memuat image_id');

  return {
    image_id: d.image_id,
    thumb_filename: d.thumb_filename || null,
    thumb_width: d.thumb_width || null,
    thumb_height: d.thumb_height || null,
    berkas: nama,
    ukuran: data.length,
    lebar: dim.width,
    tinggi: dim.height,
    mime,
  };
}

const absolut = (url) => {
  if (!url) return null;
  if (/^(javascript:|data:)/i.test(url)) return null;
  try {
    return new URL(url, `${SITE}/`).toString();
  } catch {
    return null;
  }
};

const rapikan = (d) => ({
  image_id: d.image_id || null,
  job_id: d.job_id || null,
  status: d.status || null,
  style: d.style || null,
  gaya: d.stylename || null,
  credit: d.credit === undefined ? null : d.credit,
  images: (Array.isArray(d.images) ? d.images : []).map((im) => ({
    id: im.id || null,
    url: absolut(im.url),
    thumb_url: absolut(im.thumb_url),
    width: im.width === undefined ? null : im.width,
    height: im.height === undefined ? null : im.height,
    watermarked: im.watermarked === undefined ? null : im.watermarked,
  })),
});

async function kirimP2a(imageId, style) {
  const boundary = `----portraitart${crypto.randomBytes(8).toString('hex')}`;
  const body = multipart(boundary, { image_id: imageId, style }, null);
  return http.post('/p2a/submit', body, {
    headers: {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      Accept: '*/*',
      Origin: SITE,
      Referer: `${SITE}/?id=${encodeURIComponent(imageId)}`,
    },
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
  });
}

async function tungguJob(jobId, opsi = {}) {
  const batas = Date.now() + (Number(opsi.tunggu) > 0 ? Number(opsi.tunggu) : 180) * 1000;
  const jeda = Number(opsi.interval) > 0 ? Number(opsi.interval) : 5;
  let terakhir = null;

  while (Date.now() < batas) {
    const res = await http.get(`/job/status/${encodeURIComponent(jobId)}`, {
      headers: {
        Accept: '*/*',
        Referer: opsi.imageId ? `${SITE}/?id=${encodeURIComponent(opsi.imageId)}` : `${SITE}/`,
      },
    });

    if (res.status === 404) throw new Error(`Job ${jobId} tidak ditemukan (404)`);
    if (res.status < 200 || res.status >= 300) throw galatDari(res, 'Cek status gagal');

    const d = keJson(res.data);
    if (d) {
      terakhir = d;
      if (d.status === 'ready') return d;
      if (d.status === 'failed' || d.status === 'error') {
        throw new Error(`Job ${jobId} gagal (status ${d.status})`);
      }
    }
    await tidur(jeda * 1000);
  }

  throw new Error(
    `Waktu habis menunggu job ${jobId} (status terakhir: ${terakhir ? terakhir.status : 'tidak diketahui'})`,
  );
}

function cekGaya(style, opsi = {}) {
  const s = String(style || '').trim();
  if (!s) throw new Error(`--style wajib diisi. Pilihan: ${GAYA.join(', ')}`);
  if (!POLA_GAYA.test(s)) throw new Error(`Format style tidak valid: ${s}`);
  if (!opsi.paksa && !GAYA.includes(s)) {
    throw new Error(`Style tidak dikenal: ${s}. Pilihan: ${GAYA.join(', ')}`);
  }
  return s;
}

async function buat(imageId, style, opsi = {}) {
  if (!imageId) throw new Error('image_id wajib diisi');
  const gaya = cekGaya(style, opsi);

  await pastikanSesi();
  let res = await kirimP2a(imageId, gaya);

  if (res.status >= 300 && res.status < 400 && !kueDariPengguna) {
    await pastikanSesi({ paksa: true });
    res = await kirimP2a(imageId, gaya);
  }

  if (res.status < 200 || res.status >= 300) throw galatDari(res, 'Generate gagal');

  const d = keJson(res.data);
  if (!d || !d.status) throw new Error('Respons generate tidak dikenali');

  if (d.status === 'ready') return rapikan(d);
  if (d.status !== 'scheduled' || !d.job_id) throw new Error(`Status generate tidak dikenal: ${d.status}`);

  const selesai = await tungguJob(d.job_id, { ...opsi, imageId });
  return rapikan({ ...selesai, job_id: selesai.job_id || d.job_id });
}

const ekstensiDari = (url, mime) => {
  const dariUrl = path.extname(new URL(url).pathname).toLowerCase();
  if (['.webp', '.png', '.jpg', '.jpeg'].includes(dariUrl)) return dariUrl;
  if (/png/i.test(mime || '')) return '.png';
  if (/jpe?g/i.test(mime || '')) return '.jpg';
  return '.webp';
};

const namaAman = (dasar, ext) => {
  const bersih = String(dasar || 'hasil').replace(/[^a-z0-9._-]/gi, '').replace(/^\.+/, '');
  const pakai = bersih || 'hasil';
  return pakai.toLowerCase().endsWith(ext) ? pakai : `${pakai}${ext}`;
};

async function unduh(hasil, dir) {
  const tujuan = path.resolve(String(dir || '.'));
  fs.mkdirSync(tujuan, { recursive: true });

  const tersimpan = [];
  for (const [i, im] of (hasil.images || []).entries()) {
    if (!im.url) continue;
    const u = new URL(im.url);
    if (ASAL && u.origin !== ASAL) {
      tersimpan.push({ url: im.url, error: 'domain di luar situs, tidak diunduh' });
      continue;
    }
    const res = await http.get(u.pathname + u.search, { responseType: 'arraybuffer' });
    if (res.status < 200 || res.status >= 300) {
      tersimpan.push({ url: im.url, status: res.status, error: 'gagal unduh' });
      continue;
    }
    const mime = String(res.headers['content-type'] || '');
    if (mime && !/^image\//i.test(mime)) {
      tersimpan.push({ url: im.url, error: `bukan gambar (${mime})` });
      continue;
    }
    const buf = Buffer.from(res.data);
    if (!buf.length) {
      tersimpan.push({ url: im.url, error: 'berkas kosong' });
      continue;
    }
    const ext = ekstensiDari(im.url, mime);
    const nama = namaAman(`${i + 1}-${im.id || 'hasil'}`, ext);
    const penuh = path.resolve(tujuan, nama);
    if (path.dirname(penuh) !== tujuan) continue;
    fs.writeFileSync(penuh, buf);
    tersimpan.push({ url: im.url, berkas: penuh, byte: buf.length });
  }
  return tersimpan;
}

async function gayaLive() {
  const res = await http.get('/', { headers: { Accept: 'text/html,*/*;q=0.8', Referer: `${SITE}/` } });
  if (res.status < 200 || res.status >= 300) return null;
  const html = String(res.data || '');
  const hasil = [];
  const lihat = new Set();
  const pola = /value="([a-z0-9-]{2,40})"[^>]*?\sid="art-style-[^"]*"[^>]*?>\s*<img[^>]*?\ssrc="([^"]*)"[^>]*?>\s*<span>([^<]*)<\/span>/gi;
  let m;
  while ((m = pola.exec(html))) {
    if (lihat.has(m[1])) continue;
    lihat.add(m[1]);
    hasil.push({ id: m[1], label: m[3].trim(), halaman: absolut(`/photo-to-${m[1]}`), ikon: absolut(m[2]) });
  }
  return hasil.length ? hasil : null;
}

const args = process.argv.slice(2);
const adaFlag = (nama) => args.includes(`--${nama}`);
const nilaiFlag = (nama) => {
  const i = args.indexOf(`--${nama}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const cetak = (data) => process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);

const PAKAI = `Pakai:
  node portraitart.js <foto> --style <gaya> [--out <dir>] [--tunggu 180] [--interval 5]
  node portraitart.js upload <foto> [--width n --height n]
  node portraitart.js generate <image_id> --style <gaya> [--out <dir>]
  node portraitart.js status <job_id> [--out <dir>]
  node portraitart.js gaya [--live]
  node portraitart.js sesi
  node portraitart.js tamu
Minimal resolusi gambar: ${MIN_PIKSEL} px sisi terpendek`;

(async () => {
  const cookie = nilaiFlag('cookie') || process.env.PORTRAITART_COOKIE;
  if (cookie) masukkanKue(cookie);

  const perintah = args[0];
  const unduhKe = nilaiFlag('out') || nilaiFlag('unduh');

  if (!perintah) {
    console.error(PAKAI);
    process.exit(1);
  }

  if (perintah === 'gaya') {
    if (adaFlag('live')) {
      const live = await gayaLive().catch(() => null);
      if (live) {
        cetak({ situs: SITE, live: true, jumlah: live.length, gaya: live });
        return;
      }
      cetak({ situs: SITE, live: false, jumlah: GAYA.length, gaya: GAYA });
      return;
    }
    cetak({ situs: SITE, jumlah: GAYA.length, gaya: GAYA });
    return;
  }

  if (perintah === 'sesi') {
    cetak({ situs: SITE, tamu: Boolean(kue.session), nama_cookie: Object.keys(kue), disimpan: 'memori' });
    return;
  }

  if (perintah === 'tamu') {
    await pastikanSesi({ paksa: true });
    cetak({ situs: SITE, tamu: Boolean(kue.session), nama_cookie: Object.keys(kue) });
    return;
  }

  if (perintah === 'upload') {
    const berkas = args[1];
    if (!berkas) throw new Error('Berkas wajib diisi');
    cetak(await unggah(berkas, { width: nilaiFlag('width'), height: nilaiFlag('height') }));
    return;
  }

  if (perintah === 'generate') {
    const imageId = args[1];
    const style = nilaiFlag('style') || nilaiFlag('gaya');
    if (!imageId) throw new Error('image_id wajib diisi');
    const hasil = await buat(imageId, style, {
      tunggu: nilaiFlag('tunggu'),
      interval: nilaiFlag('interval'),
      paksa: adaFlag('paksa'),
    });
    if (unduhKe) hasil.disimpan = await unduh(hasil, unduhKe);
    cetak(hasil);
    return;
  }

  if (perintah === 'status') {
    const jobId = args[1];
    if (!jobId) throw new Error('job_id wajib diisi');
    const d = await tungguJob(jobId, { tunggu: nilaiFlag('tunggu'), interval: nilaiFlag('interval'), imageId: nilaiFlag('id') });
    const hasil = rapikan(d);
    if (unduhKe) hasil.disimpan = await unduh(hasil, unduhKe);
    cetak(hasil);
    return;
  }

  if (fs.existsSync(perintah)) {
    const up = await unggah(perintah, { width: nilaiFlag('width'), height: nilaiFlag('height') });
    const style = nilaiFlag('style') || nilaiFlag('gaya');
    if (!style) {
      cetak(up);
      return;
    }
    const hasil = await buat(up.image_id, style, {
      tunggu: nilaiFlag('tunggu'),
      interval: nilaiFlag('interval'),
      paksa: adaFlag('paksa'),
    });
    if (unduhKe) hasil.disimpan = await unduh(hasil, unduhKe);
    cetak({ ...up, generate: hasil });
    return;
  }

  console.error(`Perintah tidak dikenal: ${perintah}\n\n${PAKAI}`);
  process.exit(1);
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
