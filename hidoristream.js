const axios = require('axios');

const BASE = 'https://v10.hidoristream.online';

const headers = {
  'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9'
};

function stripHtml(s) {
  return s
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&#038;/g, '&')
    .replace(/&#8217;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeBase64(str) {
  try {
    return Buffer.from(str, 'base64').toString('utf8');
  } catch {
    return null;
  }
}

function extractVideoUrl(htmlBlock) {
  if (!htmlBlock) return null;
  const srcMatch = htmlBlock.match(/(?:src|source src)="([^"]+)"/);
  return srcMatch ? srcMatch[1] : null;
}

function parseSearch(html) {
  const items = [];
  const articleRe = /<article class="bs"[\s\S]*?<\/article>/g;
  let article;
  while ((article = articleRe.exec(html)) !== null) {
    const block = article[0];
    const hrefMatch = block.match(/<a href="([^"]+)" itemprop="url"/);
    const titleMatch = block.match(/<h2 itemprop="headline">([^<]+)<\/h2>/);
    const posterMatch = block.match(/data-src="([^"]+)"[^>]*class="lazyload ts-post-image/);
    const fallbackPoster = block.match(/<noscript><img src="([^"]+)"[^>]*class="ts-post-image/);
    const statusMatch = block.match(/<span class="epx">([^<]+)<\/span>/);
    const typeMatch = block.match(/<div class="typez ([^"]+)">/);

    if (hrefMatch && titleMatch) {
      items.push({
        title: stripHtml(titleMatch[1]),
        url: hrefMatch[1],
        poster: posterMatch ? posterMatch[1] : (fallbackPoster ? fallbackPoster[1] : null),
        status: statusMatch ? statusMatch[1].trim() : null,
        type: typeMatch ? typeMatch[1].trim() : null
      });
    }
  }

  const queryMatch = html.match(/<h1><span>Cari '([^']+)'<\/span><\/h1>/);

  return {
    query: queryMatch ? queryMatch[1] : null,
    total: items.length,
    items
  };
}

function parseEpisodeDetail(html) {
  const titleMatch = html.match(/<h1 class="entry-title" itemprop="name">([^<]+)<\/h1>/);
  const episodeMatch = html.match(/<meta itemprop="episodeNumber" content="(\d+)">/);
  const dateMatch = html.match(/Dirilis pada\s*<span class="updated">([^<]+)<\/span>/);
  const iframeMatch = html.match(/<div class="player-embed"[^>]*>\s*<iframe[^>]*src="([^"]+)"/);

  const mirrors = [];
  const optionRe = /<option value="([^"]*)" data-index="(\d+)">([^<]*)<\/option>/g;
  let m;
  while ((m = optionRe.exec(html)) !== null) {
    if (!m[1]) continue;
    const decoded = decodeBase64(m[1]);
    mirrors.push({
      index: parseInt(m[2], 10),
      label: m[3].trim(),
      videoUrl: extractVideoUrl(decoded)
    });
  }

  const downloads = [];
  const downloadRe = /<div class="soraurlx">\s*<strong>([^<]+)<\/strong>([\s\S]*?)<\/div>/g;
  while ((m = downloadRe.exec(html)) !== null) {
    const quality = m[1].trim();
    const links = [];
    const linkRe = /<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g;
    let lm;
    while ((lm = linkRe.exec(m[2])) !== null) {
      links.push({ label: lm[2].trim(), url: lm[1] });
    }
    if (links.length) downloads.push({ quality, links });
  }

  const episodes = [];
  const epRe = /<li data-id="(\d+)">\s*<a href="([^"]+)"[^>]*>[\s\S]*?<h3>([^<]+)<\/h3>\s*<span>Eps (\d+)\s*-\s*([^<]+)<\/span>/g;
  while ((m = epRe.exec(html)) !== null) {
    episodes.push({
      id: parseInt(m[1], 10),
      url: m[2],
      title: stripHtml(m[3]),
      episode: parseInt(m[4], 10),
      date: m[5].trim()
    });
  }
  episodes.sort((a, b) => a.episode - b.episode);

  return {
    title: titleMatch ? stripHtml(titleMatch[1]) : null,
    episode: episodeMatch ? parseInt(episodeMatch[1], 10) : null,
    date: dateMatch ? dateMatch[1].trim() : null,
    video: iframeMatch ? iframeMatch[1] : null,
    mirrors,
    downloads,
    episodes
  };
}

function parseSeries(html) {
  const titleMatch = html.match(/<h1 class="entry-title" itemprop="name">([^<]+)<\/h1>/);
  const posterMatch = html.match(/data-src="([^"]+)"[^>]*class="lazyload ts-post-image/);
  const fallbackPoster = html.match(/<noscript><img src="([^"]+)"[^>]*class="ts-post-image/);
  const altMatch = html.match(/<span class="alter">([^<]+)<\/span>/);
  const statusMatch = html.match(/<b>Status:<\/b>\s*([^<]+)/);
  const studioMatch = html.match(/<b>Studio:<\/b>\s*<a[^>]*>([^<]+)<\/a>/);
  const releasedMatch = html.match(/<b>Dirilis:<\/b>\s*([^<]+)/);
  const seasonMatch = html.match(/<b>Season:<\/b>\s*<a[^>]*>([^<]+)<\/a>/);
  const typeMatch = html.match(/<b>Tipe:<\/b>\s*([^<]+)/);
  const synopsisMatch = html.match(/<div class="entry-content" itemprop="description">\s*<p>([\s\S]*?)<\/p>/);
  const descMatch = html.match(/<div class="desc">\s*([\s\S]*?)<\/div>/);

  const genres = [];
  const genreBlock = html.match(/<div class="genxed">([\s\S]*?)<\/div>/);
  if (genreBlock) {
    const gRe = /<a href="[^"]+" rel="tag">([^<]+)<\/a>/g;
    let gm;
    while ((gm = gRe.exec(genreBlock[1])) !== null) genres.push(gm[1].trim());
  }

  const episodes = [];
  const epRe = /<li data-id="(\d+)">\s*<a href="([^"]+)"[^>]*>[\s\S]*?<h3>([^<]+)<\/h3>\s*<span>Eps (\d+)\s*-\s*([^<]+)<\/span>/g;
  let em;
  while ((em = epRe.exec(html)) !== null) {
    episodes.push({
      id: parseInt(em[1], 10),
      url: em[2],
      title: stripHtml(em[3]),
      episode: parseInt(em[4], 10),
      date: em[5].trim()
    });
  }
  episodes.sort((a, b) => a.episode - b.episode);

  let firstEpisodeUrl = null;
  const firstEpLink = html.match(/<div class="inepcx">\s*<a href="([^"]+)"/);
  if (firstEpLink && /episode/i.test(firstEpLink[1])) {
    firstEpisodeUrl = firstEpLink[1];
  }

  return {
    title: titleMatch ? stripHtml(titleMatch[1]) : null,
    altTitle: altMatch ? altMatch[1].trim() : null,
    poster: posterMatch ? posterMatch[1] : (fallbackPoster ? fallbackPoster[1] : null),
    status: statusMatch ? statusMatch[1].trim() : null,
    studio: studioMatch ? studioMatch[1].trim() : null,
    released: releasedMatch ? releasedMatch[1].trim() : null,
    season: seasonMatch ? seasonMatch[1].trim() : null,
    type: typeMatch ? typeMatch[1].trim() : null,
    genres,
    synopsis: synopsisMatch ? stripHtml(synopsisMatch[1]) : (descMatch ? stripHtml(descMatch[1]) : null),
    episodes,
    firstEpisodeUrl
  };
}

async function searchAnime(keyword) {
  const res = await axios.get(BASE + '/', { params: { s: keyword }, headers });
  return parseSearch(res.data);
}

async function detailSeries(url) {
  const res = await axios.get(url, { headers });
  const series = parseSeries(res.data);

  if (series.episodes.length === 0 && series.firstEpisodeUrl) {
    const epRes = await axios.get(series.firstEpisodeUrl, { headers });
    const detail = parseEpisodeDetail(epRes.data);
    series.episodes = detail.episodes;
  }

  for (const ep of series.episodes) {
    const epRes = await axios.get(ep.url, { headers });
    const detail = parseEpisodeDetail(epRes.data);
    ep.video = detail.video;
    ep.mirrors = detail.mirrors;
    ep.downloads = detail.downloads;
  }

  delete series.firstEpisodeUrl;

  return series;
}

;(async () => {
  const cmd = process.argv[2];
  const arg = process.argv[3];
  if (!cmd || !arg) return console.log('Usage: node hidoristream.js <search|detail> <keyword|url>');
  try {
    let result;
    if (cmd === 'search') {
      result = await searchAnime(arg);
    } else if (cmd === 'detail') {
      result = await detailSeries(arg);
    } else {
      return console.log('Unknown command:', cmd);
    }
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error('Failed:', err.message);
  }
})();