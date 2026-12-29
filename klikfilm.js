const axios = require('axios');

const BASE = 'https://klikfilm.com/v4';

const headers = {
  'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9'
};

function stripHtml(s) {
  return s
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSearch(html) {
  const items = [];
  const cardRe = /<div class="card_search_film">([\s\S]*?)<\/div>\s*<div class="pagination">/;
  const cardBlock = html.match(cardRe);
  const block = cardBlock ? cardBlock[1] : html;

  const itemRe = /<a href="([^"]+)" class="awhite">\s*<div>\s*<div>\s*<div>\s*<div class="bscover" style="background-image: url\('([^']+)'\);"><\/div>\s*<\/div>\s*<div>\s*<div>([^<]+)<\/div>\s*<div>([^<]+)<\/div>\s*<\/div>\s*<\/div>\s*<\/div>\s*<\/a>/g;
  let m;
  while ((m = itemRe.exec(block)) !== null) {
    items.push({
      title: m[3].trim(),
      duration: m[4].trim(),
      url: m[1],
      poster: m[2]
    });
  }

  const totalMatch = html.match(/menemukan sekitar\s*(\d+)\s*film/i);
  const keywordMatch = html.match(/<input id="valueSearchPage"[^>]*value="([^"]*)"/i);

  return {
    keyword: keywordMatch ? keywordMatch[1] : null,
    total: totalMatch ? parseInt(totalMatch[1], 10) : items.length,
    items
  };
}

function parseDetail(html) {
  const titleMatch = html.match(/<h1 id="idfilmTitle">([^<]+)<\/h1>/);
  const durationMatch = html.match(/<div>(\d+ minutes)<\/div>/);
  const labelMatch = html.match(/<div>(\d+ minutes)<\/div>\s*<div>([^<]+)<\/div>/);
  const accessMatch = html.match(/<input id="valueFilmAccess" value="([^"]+)"/);
  const slugMatch = html.match(/\/v4\/watch\/([^"]+)/);
  const tokenMatch = html.match(/<input id="valueTokenFilm"[^>]*value="([^"]+)"/);
  const spcMatch = html.match(/<input id="valueSpc"[^>]*value="([^"]+)"/);
  const posterMatch = html.match(/<div class="bscover" style="background-image: url\('([^']+)'\);" onclick="login_redirect/);
  const bannerMatch = html.match(/<div style="background-image: url\('([^']+)'\);"><\/div>/);
  const descMatch = html.match(/"description": "([^"]+)"/);
  const descHtmlMatch = html.match(/<div class='description text_silver'>\s*<p>([\s\S]*?)<\/p>\s*<\/div>/);
  const reviewMatch = html.match(/<div id="idFilmReview"[^>]*>([\s\S]*?)<\/div>\s*<div>/);

  const suggests = [];
  const suggestRe = /<a href="(https:\/\/klikfilm\.com\/v4\/watch\/[^"]+)" data-slug="([^"]+)">\s*<div>\s*<div class="bscover" style="background-image: url\('([^']+)'\);"><\/div>\s*<div>\s*<div>([^<]+)<\/div>/g;
  let m;
  while ((m = suggestRe.exec(html)) !== null) {
    suggests.push({
      url: m[1],
      slug: m[2],
      poster: m[3],
      title: stripHtml(m[4])
    });
  }

  return {
    title: titleMatch ? titleMatch[1].trim() : null,
    duration: durationMatch ? durationMatch[1] : null,
    label: labelMatch ? labelMatch[2].trim() : null,
    access: accessMatch ? accessMatch[1] : null,
    slug: slugMatch ? slugMatch[1] : null,
    token: tokenMatch ? tokenMatch[1] : null,
    spc: spcMatch ? spcMatch[1] : null,
    poster: posterMatch ? posterMatch[1] : null,
    banner: bannerMatch ? bannerMatch[1] : null,
    description: descMatch ? descMatch[1] : (descHtmlMatch ? stripHtml(descHtmlMatch[1]) : null),
    review: reviewMatch ? stripHtml(reviewMatch[1]) : null,
    suggests
  };
}

async function searchFilm(keyword, page) {
  const params = { keyword };
  if (page) params.page = page;
  const res = await axios.get(`${BASE}/search`, { params, headers });
  return parseSearch(res.data);
}

async function detailFilm(url) {
  const res = await axios.get(url, { headers });
  return parseDetail(res.data);
}

;(async () => {
  const cmd = process.argv[2]
  const arg = process.argv[3]
  if (!cmd || !arg) return console.log('Usage: node klikfilm.js <search|detail> <keyword|url> [page]')
  try {
    let result
    if (cmd === 'search') {
      result = await searchFilm(arg, process.argv[4])
    } else if (cmd === 'detail') {
      result = await detailFilm(arg)
    } else {
      return console.log('Unknown command:', cmd)
    }
    console.log(JSON.stringify(result, null, 2))
  } catch (err) {
    console.error('Failed:', err.message)
  }
})()