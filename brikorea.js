const axios = require('axios')
const cheerio = require('cheerio')
const fs = require('fs')

const base = 'https://brikorea.com'

const UA = 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0'

const COOKIE = [
  'CUPID=52a8e6b9f267a5b516341d105aba5828',
  'PHPSESSID=m00n40fe43fmgmk78mpv3c3pfo',
  '2a0d2363701f23f8a75028924a3af643=MjEwLjg3Ljg3LjE4MQ%3D%3D',
  '_ga_BVKD2KDMHG=GS2.1.s1798456619$o1$g1$t1798457381$j60$l0$h0',
  '_ga=GA1.2.699134458.1798456620',
  '_gid=GA1.2.1451186671.1798456624',
  '_ga_YQCC8VQGJ4=GS2.2.s1798456624$o1$g1$t1798457134$j55$l0$h0',
  '__gads=ID=c2a26a91ad0d94d2:T=1798456624:RT=1798457123:S=ALNI_MbfexuazhycNMStva6MhLzhCJ58gg',
  '__gpi=UID=000016c8bad8fdb1:T=1798456624:RT=1798457123:S=ALNI_MbzZX4BpZPcWk5UsB0tHFg4iFi6sg',
  '__eoi=ID=924d807e35848cbb:T=1798456624:RT=1798457123:S=AIbYwBJHXRSyhk73AWyJGDCwNQ3O',
  'e1192aefb64683cc97abb83c71057733=cmVwXzE%3D',
  '_gat_UA-253595076-1=1'
].join('; ')

const decode = (buffer, type = '') => {
  const head = buffer.toString('latin1', 0, 2000)
  const charset = type.match(/charset=([\w-]+)/i)?.[1]
    || head.match(/charset=["']?([\w-]+)/i)?.[1]
    || 'utf-8'
  return cheerio.load(new TextDecoder(charset).decode(buffer))
}

const isFile = (path) => fs.existsSync(path) && fs.statSync(path).isFile()

const load = async (url, params = null) => {
  if (isFile(url)) return { $: decode(fs.readFileSync(url)), url: base }

  const fullUrl = new URL(url, base).href

  const res = await axios.get(fullUrl, {
    params: params || undefined,
    timeout: 20000,
    responseType: 'arraybuffer',
    headers: {
      'User-Agent': UA,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.8',
      'Accept-Encoding': 'gzip, deflate, br, zstd',
      'Upgrade-Insecure-Requests': '1',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'same-origin',
      'Sec-Fetch-User': '?1',
      'Referer': 'https://brikorea.com/',
      'Cookie': COOKIE
    }
  })

  const $ = decode(res.data, res.headers['content-type'])
  if ($('script[src*="cupid.js"]').length) {
    throw new Error('Anti-bot page — cookie expired, update COOKIE dari browser')
  }

  return { $, url: res.request.res?.responseUrl || fullUrl }
}

const unique = (list) => [...new Set(list)]
const clean = (text) => (text || '').replace(/\s+/g, ' ').trim()
const number = (text) => Number(String(text || '').replace(/[^\d]/g, '')) || 0

const parseRank = ($) =>
  $('.table-responsive tr[id^="num_position_"]').toArray().map((row) => {
    const cells = $(row).children('td').toArray().map((td) => $(td).text().trim())
    return {
      rank: number(cells[0]),
      brand: clean(cells[1]),
      score: number(cells[4]),
      participation: number(cells[5]),
      media: number(cells[6]),
      communication: number(cells[7]),
      community: number(cells[8])
    }
  })

const parseReport = ($) => {
  const url = $('meta[property="og:url"]').attr('content')
  if (!url) return null
  return {
    title: clean($('meta[property="og:title"]').attr('content')) || clean($('title').text()),
    url,
    image: $('meta[property="og:image"]').attr('content') || null,
    description: clean($('meta[property="og:description"]').attr('content')) || null
  }
}

const parseNews = ($, pageUrl) =>
  $('#rank_top_ticker li a').toArray().map((a) => ({
    title: clean($(a).text()),
    url: new URL($(a).attr('href'), pageUrl).href
  })).filter((n) => n.title)

const fetchRankDetail = async (url) => {
  try {
    const { $, url: finalUrl } = await load(url)
    const items = parseRank($)
    if (!items.length) return null
    return {
      title: clean($('title').text()),
      url: finalUrl,
      report: parseReport($),
      total: items.length,
      items
    }
  } catch {
    return null
  }
}

const list = async (path = '/') => {
  const { $, url } = await load(path)
  const links = new Map()

  $('a[href]').each((i, el) => {
    const title = clean($(el).text())
    const href = $(el).attr('href')
    if (!title || /^(#|javascript:|mailto:|tel:)/i.test(href)) return
    const full = new URL(href, url).href
    links.set(full, { title, url: full })
  })

  return {
    title: clean($('title').text()),
    frames: $('frame[src], iframe[src]').toArray().map((el) => new URL($(el).attr('src'), url).href),
    links: [...links.values()]
  }
}

const home = async (input = '/', { withDetail = true } = {}) => {
  const { $ } = await load(input)
  const full = (path) => new URL(path, base).href

  const winners = $('#main_slide > li').toArray().map((el) => ({
    category: clean($(el).find('h3').text()),
    winner: clean($(el).find('h2').text()),
    url: full($(el).find('a.link_btn').attr('href'))
  }))

  const news = $('.board_box').toArray().map((el) => ({
    board: clean($(el).find('h3').text()),
    posts: $(el).find('li a').toArray().map((a) => ({
      title: clean($(a).clone().children('span').remove().end().text()),
      date: $(a).find('span').text(),
      url: full($(a).attr('href'))
    }))
  })).filter((b) => b.posts.length)

  let rankings = $('.main_report_box').toArray().map((el) => {
    const path = $(el).attr('onclick')?.match(/'(\/rk\/[^'\s]+)/)?.[1]
    return path && {
      title: clean($(el).find('h3').text()),
      url: full(path)
    }
  }).filter(Boolean)

  if (withDetail && rankings.length) {
    rankings = await Promise.all(
      rankings.map(async (r) => {
        const detail = await fetchRankDetail(r.url)
        return detail ? { ...r, detail } : r
      })
    )
  }

  return { winners, news, rankings }
}

const search = async (query, { withDetail = true, page = 1 } = {}) => {
  const { $, url } = await load('/contents/search_result.php', {
    sfl: 'wr_subject||wr_content',
    sop: 'and',
    stx: query,
    page
  })

  const summary = {
    query: clean($('#sch_res_ov h2 strong').first().text()) || query,
    boards: number($('#sch_res_ov dd strong').eq(0).text()),
    posts: number($('#sch_res_ov dd strong').eq(1).text())
  }

  const boards = $('#sch_res_board li a').toArray().map((a) => {
    const href = $(a).attr('href') || ''
    const label = clean($(a).text().replace(/\d+$/, ''))
    const count = number($(a).text().match(/(\d+)\s*$/)?.[1])
    return {
      name: label,
      count,
      url: new URL(href, url).href
    }
  }).filter((b) => b.name && !/전체게시판/.test(b.name))

  const results = $('.sch_res_list li').toArray().map((li) => {
    const titleLink = $(li).find('a.sch_res_title').first()
    const metaLink = $(li).find('a.pop_a').first()
    const snippet = $(li).find('p').first()
    const href = titleLink.attr('href') || ''
    const fullUrl = href ? new URL(href, url).href : null

    const text = clean(snippet.text())
    const rkMatch = text.match(/https?:\/\/brikorea\.com(\/rk\/[^\s<]+)/) ||
      text.match(/(\/rk\/[^\s<]+)/)
    const rankUrl = rkMatch ? new URL(rkMatch[1], base).href : null

    const dateText = clean(metaLink.text())

    return {
      title: clean(titleLink.text()),
      url: fullUrl,
      date: dateText || null,
      snippet: text || null,
      rankUrl
    }
  }).filter((r) => r.title)

  if (withDetail) {
    await Promise.all(
      results.map(async (r) => {
        if (!r.rankUrl) return
        const detail = await fetchRankDetail(r.rankUrl)
        if (detail) {
          r.rankUrl = detail.url
          r.detail = detail
        }
      })
    )
  }

  const pages = $('.pg_wrap a.pg_page').toArray().map((a) => number($(a).text())).filter(Boolean)

  return {
    summary,
    boards,
    results,
    totalResults: results.length,
    lastPage: pages.length ? Math.max(...pages) : page
  }
}

const rank = async (input) => {
  const { $, url } = await load(input)
  const items = parseRank($)
  if (!items.length) throw new Error('Ranking table not found')

  return {
    title: clean($('title').text()),
    source: $('meta[property="og:url"]').attr('content') || url,
    report: parseReport($),
    news: parseNews($, url),
    total: items.length,
    items
  }
}

const detail = async (input) => {
  const { $, url } = await load(input)
  const items = parseRank($)

  if (items.length) {
    return {
      type: 'rank',
      title: clean($('title').text()),
      url,
      source: $('meta[property="og:url"]').attr('content') || url,
      report: parseReport($),
      news: parseNews($, url),
      total: items.length,
      items
    }
  }

  $('script, style, noscript, header, footer, nav').remove()
  const text = $('body').text().split('\n').map((t) => t.trim()).filter(Boolean).join('\n')

  return {
    type: 'page',
    title: clean($('title').text()),
    url,
    report: parseReport($),
    text,
    images: unique($('img[src]').toArray().map((el) => new URL($(el).attr('src'), url).href))
  }
}

(async () => {
  const [cmd, ...args] = process.argv.slice(2)
  const input = args.filter((a) => !a.startsWith('--')).join(' ')
  const noDetail = args.includes('--no-detail')

  try {
    if (cmd === 'home') {
      console.log(JSON.stringify(await home(input || '/', { withDetail: !noDetail }), null, 2))
    } else if (cmd === 'search' && input) {
      console.log(JSON.stringify(await search(input, { withDetail: !noDetail }), null, 2))
    } else if (cmd === 'rank' && input) {
      console.log(JSON.stringify(await rank(input), null, 2))
    } else if (cmd === 'list') {
      console.log(JSON.stringify(await list(input || '/'), null, 2))
    } else if (cmd === 'detail' && input) {
      console.log(JSON.stringify(await detail(input), null, 2))
    } else {
      console.log('Usage: node brikorea.js home [url] [--no-detail] | search <query> [--no-detail] | rank <url|> | list | detail <url>')
    }
  } catch (err) {
    console.log(err)
  }
})()

