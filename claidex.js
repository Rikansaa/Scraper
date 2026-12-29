const axios = require('axios');
const cheerio = require('cheerio');
const fs = require('node:fs');

const BASE = (process.env.CLAIDEX_BASE || 'https://nonton.claidex.xyz').replace(/\/+$/, '');
const SITE = new URL(BASE).origin;

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
  'Upgrade-Insecure-Requests': '1',
};

const http = axios.create({
  baseURL: BASE,
  timeout: 30000,
  headers: HEADERS,
  validateStatus: () => true,
});

const cookies = new Map();

http.interceptors.response.use((res) => {
  const raw = res.headers && res.headers['set-cookie'];
  if (!raw) return res;
  for (const line of Array.isArray(raw) ? raw : [raw]) {
    const pair = String(line).split(';')[0];
    const i = pair.indexOf('=');
    if (i > 0) cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
  return res;
});

http.interceptors.request.use((cfg) => {
  if (!cookies.size) return cfg;
  let target;
  try {
    target = new URL(cfg.url || '', cfg.baseURL || BASE);
  } catch {
    return cfg;
  }
  if (target.origin !== SITE) return cfg;

  const value = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  if (typeof cfg.headers.set === 'function') cfg.headers.set('Cookie', value);
  else cfg.headers.Cookie = value;
  return cfg;
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const clean = (s) =>
  String(s ?? '')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .trim()
    .replace(/^["'`<]+/, '')
    .replace(/["'`>]+$/, '')
    .trim();

const text = ($el) => ($el && $el.length ? $el.text().replace(/\s+/g, ' ').trim() : '');

const attr = ($el, name) => {
  const v = $el.attr(name);
  return v && String(v).trim() ? String(v).trim() : null;
};

const pick = (...vals) => vals.find((v) => v !== null && v !== undefined && v !== '') ?? null;

const abs = (url, base = `${BASE}/`) => {
  if (!url) return null;
  const s = String(url).trim().replace(/\\\//g, '/').replace(/&amp;/g, '&');
  if (!s || /^(javascript:|data:|mailto:|about:|blob:|#)/i.test(s)) return null;
  try {
    return new URL(s, base).toString();
  } catch {
    return null;
  }
};

const host = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./i, '').split('.')[0];
  } catch {
    return null;
  }
};

const pathOf = (url) => {
  const u = new URL(url, `${BASE}/`);
  return u.origin === SITE ? u.pathname + u.search : u.toString();
};

const NAV = new Set([
  'katalog', 'ongoing', 'complete', 'jadwal', 'segera', 'koleksi', 'cuplikan', 'masuk', 'keluar',
  'nobar', 'peringkat', 'tebak', 'permintaan', 'polling', 'pengumuman', 'tim', 'donasi', 'chat',
  'genre', 'musim', 'anime', 'nonton', 'halaman', 'aplikasi', 'lapor', 'u', 'api', 'uploads',
  'assets', 'poster', 'daftar', 'profil', 'notifikasi',
]);

const MEDIA = /\.(m3u8|mp4|webm|mkv)(?:[?#]|$)/i;
const JUNK = /\.(jpe?g|png|webp|gif|svg|avif|ico|css|js|mjs|json|woff2?|ttf)(?:[?#]|$)/i;

const mediaType = (url, hint) => {
  if (/\.m3u8(?:[?#]|$)/i.test(url)) return 'hls';
  if (/\.(mp4|webm|mkv)(?:[?#]|$)/i.test(url)) return 'mp4';
  if (/^hls$/i.test(hint || '')) return 'hls';
  if (/^(mp4|webm|mkv)$/i.test(hint || '')) return 'mp4';
  return 'embed';
};

const blockText = ($, $el) => {
  const copy = $el.clone();
  copy.find('template, .sr, button, script, style, svg').remove();
  copy.find('br').replaceWith('\n');
  const out = [];
  for (const line of copy.text().split('\n').map((s) => s.replace(/\s+/g, ' ').trim())) {
    if (line) out.push(line);
    else if (out.length && out[out.length - 1] !== '') out.push('');
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n');
};

const slugOfHref = (href) => {
  const h = String(href || '').trim();
  if (!h || /^(javascript:|mailto:|#)/i.test(h)) return null;
  const m = h.match(/^(?:(?:https?:)?\/\/[^/]+)?\/?(?:anime|nonton)\/([^/?#]+)/i);
  if (m) return m[1];
  if (h.startsWith('/') || h.startsWith('?')) return null;
  const rel = h.match(/^([a-z0-9][a-z0-9-]*)(?:[/?#]|$)/i);
  if (!rel || NAV.has(rel[1].toLowerCase())) return null;
  return rel[1];
};

const slugOf = (input) => {
  const s = clean(input);
  if (!s) return null;
  const m = s.match(/(?:^|\/)(?:anime|nonton)\/([a-z0-9][a-z0-9._-]*)/i);
  if (m) return m[1];
  if (/^[a-z0-9][a-z0-9._-]*$/i.test(s) && !NAV.has(s.toLowerCase())) return s;
  return null;
};

async function getHtml(target, opts = {}) {
  const input = clean(target);
  const url = /^https?:/i.test(input) ? input : `${BASE}${input.startsWith('/') ? '' : '/'}${input}`;
  const headers = { ...HEADERS };
  if (opts.referer) headers.Referer = opts.referer;

  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await http.get(pathOf(url), { headers });
      const data = typeof res.data === 'string' ? res.data : null;

      if (res.status === 403 || res.status === 429) {
        throw Object.assign(new Error(`Ditolak situs (${res.status}), coba ganti IP atau header`), {
          fatal: true,
          status: res.status,
        });
      }
      if (res.status === 404) {
        throw Object.assign(new Error(`Halaman tidak ditemukan: ${url}`), { fatal: true, status: 404 });
      }
      if (res.status >= 400) {
        throw Object.assign(new Error(`Status ${res.status} untuk ${url}`), { status: res.status });
      }
      if (!data) {
        throw Object.assign(new Error(`Respons bukan HTML (${res.status})`), { fatal: true, status: res.status });
      }
      if (/x-stackprotect/i.test(data.slice(0, 2000))) {
        throw Object.assign(new Error('Ditolak situs (x-stackprotect), coba ganti IP atau header'), { fatal: true });
      }

      return { $: cheerio.load(data), html: data, status: res.status };
    } catch (e) {
      lastError = e;
      if (e.fatal || attempt === 3) break;
      await sleep(400 * attempt);
    }
  }
  throw lastError;
}

function jsonLd($) {
  const out = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const parsed = JSON.parse($(el).text());
      out.push(...(Array.isArray(parsed) ? parsed : [parsed]));
    } catch {}
  });
  return out;
}

async function search(keyword, page = 1) {
  const qs = new URLSearchParams({ q: keyword });
  if (page > 1) qs.set('page', String(page));
  const { $ } = await getHtml(`/katalog?${qs}`);

  const hasil = [];
  const seen = new Set();

  $('article.kartu, .kartu, .rak article').each((_, el) => {
    const $card = $(el);
    const slug = slugOfHref($card.find('a[href]').first().attr('href'));
    if (!slug || seen.has(slug)) return;
    seen.add(slug);

    const $img = $card.find('img').first();
    const parts = $card.find('p span').map((__, s) => text($(s))).get();

    hasil.push({
      slug,
      judul: text($card.find('h3, h2').first()) || attr($img, 'alt') || slug,
      url: `${BASE}/anime/${slug}`,
      tipe: parts.find((s) => /^(TV|Movie|Film|OVA|ONA|Special|Music)$/i.test(s)) || null,
      tahun: Number(parts.find((s) => /^(19|20)\d{2}$/.test(s))) || null,
      episode: text($card.find('.lencana, .badge').first()) || null,
      skor: text($card.find('.skor').first()) || null,
      poster: abs(attr($img, 'src')),
      poster_cadangan: abs($img.attr('data-cad')),
    });
  });

  const total = (text($('main')).match(/(\d+)\s+judul/i) || [])[1];

  return {
    sumber: `${BASE}/katalog?q=${encodeURIComponent(keyword)}${page > 1 ? `&page=${page}` : ''}`,
    query: keyword,
    halaman: page,
    total: total ? Number(total) : null,
    jumlah: hasil.length,
    hasil,
  };
}

function episodes($, slug) {
  const scope = $('#daftarEp').length ? $('#daftarEp') : $('main').length ? $('main') : $.root();
  const list = [];
  const seen = new Set();

  scope.find('a[href]').each((_, a) => {
    const $a = $(a);
    const href = attr($a, 'href') || '';
    const m = href.match(/\/(?:nonton|anime)\/([^/?#]+)\/(\d+(?:[.-]\d+)?)\/?(?:[?#]|$)/i);
    if (!m || m[1].toLowerCase() !== slug.toLowerCase()) return;

    const url = `${BASE}/nonton/${m[1]}/${m[2]}`;
    if (seen.has(url)) return;
    seen.add(url);

    const $img = $a.find('.ep-gambar img, img').first();
    const date = text($a.find('.ep-ket small').first()) || text($a.find('small').first());

    let uploader = null;
    const $who = $a.find('.ep-oleh').first();
    if ($who.length) {
      const copy = $who.clone();
      copy.find('.sr, .lambang, svg, img').remove();
      uploader = text(copy) || null;
    }

    list.push({
      nomor: Number(m[2].replace('-', '.')),
      judul: text($a.find('.ep-teks b').first()) || text($a.find('b').first()) || `Episode ${m[2]}`,
      url,
      durasi: text($a.find('.ep-durasi').first()) || null,
      tanggal: /^\d{1,2}\s+\w+\s+\d{4}$/.test(date) ? date : null,
      diunggah_oleh: uploader,
      thumbnail: abs(attr($img, 'src')),
      thumbnail_cadangan: abs($img.attr('data-cad')),
      video: null,
    });
  });

  return list.sort((a, b) => a.nomor - b.nomor);
}

function playerJson($) {
  let data = null;
  $('script').each((_, el) => {
    if (data) return;
    const raw = ($(el).html() || '').trim();
    if (raw[0] !== '{' || !raw.includes('"sources"')) return;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.sources)) data = parsed;
    } catch {}
  });
  return data;
}

function sourcesOf($) {
  const found = new Map();

  const add = (s) => {
    const id = String(s.id ?? '').trim();
    if (!/^[a-z0-9_-]{1,40}$/i.test(id)) return;
    const prev = found.get(id) || {};
    const sid = s.sid === null || s.sid === undefined || s.sid === '' ? null : s.sid;
    found.set(id, {
      id,
      sid: pick(sid === null ? null : Number.isFinite(Number(sid)) ? Number(sid) : sid, prev.sid),
      label: pick(s.label, prev.label),
      kualitas: pick(s.kualitas, prev.kualitas),
      server: pick(s.server, prev.server),
      tipe: pick(s.tipe, prev.tipe),
    });
  };

  const player = playerJson($);
  if (player) {
    for (const s of player.sources) {
      if (!s || typeof s !== 'object') continue;
      add({
        id: s.id ?? s.sumber,
        sid: s.sid ?? s.id_server,
        kualitas: s.quality ?? s.kualitas,
        server: s.server,
        tipe: s.type ?? s.tipe,
      });
    }
  }

  $('[data-sumber]').each((_, el) => {
    const $el = $(el);
    const label = text($el) || null;
    add({
      id: $el.attr('data-sumber'),
      sid: $el.attr('data-sid'),
      label,
      kualitas: $el.attr('data-kualitas') || (label || '').match(/(\d{3,4}p)/i)?.[1] || null,
      server:
        $el.attr('data-server') ||
        (label ? label.replace(/\d{3,4}p/gi, '').replace(/[^a-z0-9]+/gi, '') || null : null),
    });
  });

  return [...found.values()];
}

function extractVideo($, html, pageUrl) {
  const out = [];
  const seen = new Set();

  const add = (raw, info = {}) => {
    const url = abs(raw, pageUrl);
    if (!url || seen.has(url)) return;
    let path = '';
    try {
      path = new URL(url).pathname;
    } catch {
      return;
    }
    if (/^\/(assets|poster|uploads)\//i.test(path) || JUNK.test(url)) return;
    if (!MEDIA.test(url) && !/embed|player|stream|iframe/i.test(url)) return;
    seen.add(url);
    out.push({
      server: info.server || host(url),
      type: mediaType(url, info.tipe),
      url,
      referer: pageUrl,
    });
  };

  $('iframe, embed, object').each((_, el) => {
    const $el = $(el);
    const src = attr($el, 'src') || attr($el, 'data-src');
    if (src) add(src, { server: attr($el, 'data-server') });
  });

  $('video').each((_, el) => {
    const $el = $(el);
    const src = attr($el, 'src') || attr($el, 'data-src');
    if (src) add(src, { server: attr($el, 'data-server') });
    $el.find('source').each((__, s) => add(attr($(s), 'src')));
  });

  const dataAttrs = ['data-video', 'data-embed', 'data-file', 'data-src', 'data-url', 'data-href', 'data-stream', 'data-player'];
  $('[data-video], [data-embed], [data-file], [data-src], [data-url], [data-href]').each((_, el) => {
    const $el = $(el);
    if ($el.is('iframe, video, source, embed, object')) return;
    for (const name of dataAttrs) {
      const v = attr($el, name);
      if (v && /^(https?:)?\/\//i.test(v)) {
        add(v, { server: attr($el, 'data-server') });
        break;
      }
    }
  });

  const raw = String(html || '').replace(/\\\//g, '/');
  const embedded = raw.match(/(?:https?:)?\/\/[^\s"'<>\\]+?\.(?:m3u8|mp4|webm|mkv)(?:\?[^\s"'<>\\]*)?/gi) || [];
  for (const u of embedded) add(u);

  return out;
}

function mediaFromJson(data, pageUrl) {
  const out = [];

  const walk = (node, depth = 0) => {
    if (depth > 4) return;
    if (typeof node === 'string') {
      const url = abs(node, pageUrl);
      if (url && (MEDIA.test(url) || /embed/i.test(url))) {
        out.push({
          server: host(url),
          type: mediaType(url),
          url,
          referer: pageUrl,
          dari_api: `${BASE}/api/putar`,
        });
      }
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((n) => walk(n, depth + 1));
      return;
    }
    if (node && typeof node === 'object') Object.values(node).forEach((v) => walk(v, depth + 1));
  };

  walk(data);
  return out.filter((v, i) => out.findIndex((x) => x.url === v.url) === i);
}

async function apiPlay(pageUrl, $) {
  const player = playerJson($);
  const epId = pick(
    player && /^\d{1,9}$/.test(String(player.episode ?? '')) ? player.episode : null,
    $('[data-episode]').first().attr('data-episode'),
  );
  if (!epId) return [];

  const csrf = $('body').attr('data-csrf') || '';
  const body = new URLSearchParams({ episode: String(epId) }).toString();

  const res = await http.post('/api/putar', body, {
    headers: {
      ...HEADERS,
      Accept: 'application/json, text/plain, */*',
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Requested-With': 'fetch',
      ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      Referer: pageUrl,
    },
    maxRedirects: 0,
  });

  let data = res.data;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      data = null;
    }
  }
  if (!data || res.status >= 400 || data.ok === false) return [];

  const map = data.alamat || data.urls || data.sumber || null;
  const out = [];

  if (map && typeof map === 'object' && !Array.isArray(map)) {
    const sources = sourcesOf($);
    for (const [key, value] of Object.entries(map)) {
      if (typeof value !== 'string' || !value.trim()) continue;
      const url = abs(value, pageUrl);
      if (!url) continue;
      const src = sources.find((s) => String(s.id) === String(key)) || {};
      out.push({
        server: src.server || host(url),
        type: mediaType(url, src.tipe),
        url,
        referer: pageUrl,
        dari_api: `${BASE}/api/putar`,
        sumber_id: String(key),
        kualitas: src.kualitas || null,
      });
    }
  }

  return out.length ? out : mediaFromJson(data, pageUrl);
}

async function watch(input, opts = {}) {
  const pageUrl = abs(clean(input), `${BASE}/`);
  if (!pageUrl) throw new Error(`URL episode tidak dikenali: ${input}`);

  const { $, html } = await getHtml(pathOf(pageUrl), { referer: opts.referer });
  const player = playerJson($);
  const videos = extractVideo($, html, pageUrl);

  if (opts.api !== false) {
    try {
      videos.push(...(await apiPlay(pageUrl, $)));
    } catch {}
  }

  const tried = new Set([pageUrl]);
  for (const v of [...videos]) {
    if (v.type !== 'embed' || tried.has(v.url)) continue;
    if (new URL(v.url).origin !== SITE && !opts.ikutiEmbed) continue;
    tried.add(v.url);
    try {
      const { $: $embed, html: embedHtml } = await getHtml(pathOf(v.url), { referer: pageUrl });
      videos.push(...extractVideo($embed, embedHtml, v.url).map((x) => ({ ...x, via: v.url })));
    } catch {}
  }

  const video = videos.filter((v, i) => videos.findIndex((x) => x.url === v.url) === i);
  const judul = pick(
    text($('main h1').first()),
    text($('title')).replace(/\s*[-|–].*$/, ''),
  );

  return {
    url: pageUrl,
    judul: judul || null,
    episode_sebelumnya: player && player.prev ? abs(player.prev, pageUrl) : null,
    episode_berikutnya: player && player.next ? abs(player.next, pageUrl) : null,
    sumber: sourcesOf($),
    jumlah_video: video.length,
    video,
  };
}

function parseDetail($, slug, pageUrl) {
  const $main = $('main').length ? $('main') : $.root();
  const meta = (key) =>
    $(`meta[property="${key}"]`).attr('content') || $(`meta[name="${key}"]`).attr('content') || null;

  const ld =
    jsonLd($).find((j) => /TVSeries|Anime|Movie/i.test([].concat(j['@type'] || []).join(' '))) || {};

  const facts = {};
  $('dl.fakta > div').each((_, el) => {
    const key = text($(el).find('dt')).toLowerCase();
    const value = text($(el).find('dd'));
    if (key && value) facts[key] = value;
  });

  const marks = $main.find('p.fakta-baris span').map((_, s) => text($(s))).get();

  const judul =
    pick(
      text($main.find('h1').first()).replace(/^judul\s*:?\s*/i, ''),
      ld.name,
      (meta('og:title') || '').replace(/\s*[-|–].*$/, ''),
    ) || slug;

  const judulLain = pick(
    text($main.find('p.detail-lain, .detail-info p.redup').first()),
    Array.isArray(ld.alternateName) ? ld.alternateName[0] : ld.alternateName,
    facts['judul lain'],
  );

  const tipe = pick(marks.find((s) => /^(TV|Movie|Film|OVA|ONA|Special|Music)$/i.test(s)), facts.tipe);

  const tahun = pick(
    marks.find((s) => /^(19|20)\d{2}$/.test(s)),
    (String(facts.musim || '').match(/(19|20)\d{2}/) || [])[0],
    (String(ld.datePublished || '').match(/(19|20)\d{2}/) || [])[0],
  );

  const status = pick(
    text($main.find('.status').first()),
    facts.status,
    marks.find((s) => /^(Ongoing|Tamat|Complete|Segera tayang|Hiatus)$/i.test(s)),
  );

  const rating = text($main.find('.ulasan-rata b, [data-rata]').first());
  const skor = pick(
    rating && rating !== '-' ? rating : null,
    (facts.skor || '').match(/^\d+(?:[.,]\d+)?/)?.[0],
  );

  const $sin = $main.find('p.sinopsis').first();
  const sinopsis = pick($sin.length ? blockText($, $sin) : null, ld.description) || null;

  const genre = [];
  $main.find('.cip-baris a, a.cip').each((_, a) => {
    const g = text($(a));
    if (g && !genre.some((x) => x.toLowerCase() === g.toLowerCase())) genre.push(g);
  });
  if (!genre.length && Array.isArray(ld.genre)) genre.push(...ld.genre);

  const $poster = $main.find('.detail-poster img, .hero-latar img').first();
  const poster = pick(
    (meta('og:image') || '').includes('/assets/img/') ? null : abs(meta('og:image')),
    typeof ld.image === 'string' ? abs(ld.image) : null,
    abs(attr($poster, 'src'), pageUrl),
  );

  const epFact = String(facts.episode || '').match(/(\d+)\s*(?:dari|\/|of)\s*(\d+)/i);
  const episode = episodes($, slug);

  return {
    sumber: pageUrl,
    slug,
    judul,
    judul_lain: judulLain && judulLain !== judul ? judulLain : null,
    tipe,
    tahun: tahun ? Number(tahun) : null,
    status,
    skor: skor ? String(skor).trim() : null,
    durasi: facts.durasi || null,
    musim: facts.musim || null,
    studio: facts.studio || (ld.productionCompany && ld.productionCompany.name) || null,
    ditonton: facts.ditonton || null,
    genre,
    sinopsis,
    poster,
    poster_cadangan: abs($poster.attr('data-cad'), pageUrl),
    tautan_luar: Array.isArray(ld.sameAs) ? ld.sameAs : [],
    jumlah_episode: episode.length,
    episode_di_situs: epFact ? Number(epFact[1]) : null,
    total_episode: epFact ? Number(epFact[2]) : (Number(ld.numberOfEpisodes) || null),
    episode,
  };
}

async function detail(input, opts = {}) {
  const slug = slugOf(input);
  if (!slug) throw new Error(`URL/slug tidak dikenali: ${input}`);

  const pageUrl = `${BASE}/anime/${slug}`;
  const { $ } = await getHtml(`/anime/${slug}`);
  const out = parseDetail($, slug, pageUrl);

  if (opts.video === false || !out.episode.length) return out;

  const limit = Number(opts.limit);
  const target = limit > 0 ? out.episode.slice(0, limit) : out.episode;
  if (target.length < out.episode.length) {
    for (const ep of out.episode.slice(target.length)) ep.dilewati = true;
  }
  const parallel = Math.min(Math.max(Number(opts.paralel) || 3, 1), 5);
  const delay = opts.jeda === undefined ? 250 : Number(opts.jeda) || 0;

  let next = 0;
  const worker = async () => {
    while (next < target.length) {
      const ep = target[next++];
      try {
        const res = await watch(ep.url, { referer: pageUrl, ikutiEmbed: !!opts.ikutiEmbed });
        ep.video = res.video;
        ep.jumlah_video = res.video.length;
        ep.sumber = res.sumber;
        if (!res.video.length) ep.catatan_video = 'sumber video tidak ditemukan di halaman tonton';
      } catch (e) {
        ep.video = [];
        ep.jumlah_video = 0;
        ep.error_video = e.message;
      }
      if (delay) await sleep(delay);
    }
  };

  await Promise.all(Array.from({ length: Math.min(parallel, target.length) }, worker));

  for (const ep of target.filter((e) => e.error_video || e.catatan_video)) {
    if (delay) await sleep(delay * 2);
    try {
      const res = await watch(ep.url, { referer: pageUrl, ikutiEmbed: !!opts.ikutiEmbed });
      if (!res.video.length) continue;
      ep.video = res.video;
      ep.jumlah_video = res.video.length;
      ep.sumber = res.sumber;
      delete ep.error_video;
      delete ep.catatan_video;
    } catch (e) {
      ep.error_video = e.message;
    }
  }

  return out;
}

const args = process.argv.slice(2);
const hasFlag = (name) => args.includes(`--${name}`);
const flagValue = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const print = (data) => process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);

const USAGE = `Pakai:
  node claidex.js search "query" [--page 2]
  node claidex.js detail "<url|slug>" [--limit 5] [--paralel 3] [--jeda 250] [--ikuti-embed]
  node claidex.js detail "<url|slug>" --no-video
  node claidex.js episode "<url>"
  node claidex.js html "<url>" [--out halaman.html]

  Tanpa --limit, video semua episode diambil. --limit N hanya
  mengambil video episode 1..N, sisanya ditandai "dilewati".`;

(async () => {
  const command = args[0];
  const input = args[1];

  if (!command || !input) {
    console.error(USAGE);
    process.exit(1);
  }

  if (command === 'search') {
    print(await search(input, Number(flagValue('page') || 1)));
  } else if (command === 'detail') {
    print(
      await detail(input, {
        video: !hasFlag('no-video'),
        limit: flagValue('limit'),
        paralel: flagValue('paralel'),
        jeda: flagValue('jeda'),
        ikutiEmbed: hasFlag('ikuti-embed'),
      }),
    );
  } else if (command === 'episode') {
    print(await watch(input, { ikutiEmbed: hasFlag('ikuti-embed') }));
  } else if (command === 'html') {
    const { html } = await getHtml(input);
    const out = flagValue('out');
    if (out) {
      fs.writeFileSync(out, html);
      print({ url: input, disimpan: out, byte: Buffer.byteLength(html) });
    } else {
      process.stdout.write(html);
    }
  } else {
    console.error(`Perintah tidak dikenal: ${command}\n\n${USAGE}`);
    process.exit(1);
  }
})().catch((e) => {
  console.error(JSON.stringify({ error: e.message, status: e.status || (e.response && e.response.status) || null }, null, 2));
  process.exit(1);
});