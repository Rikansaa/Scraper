
const axios = require('axios')
const cheerio = require('cheerio')
const { CookieJar } = require('tough-cookie')
const { wrapper } = require('axios-cookiejar-support')

const BASE_URL = 'https://noveltoon.mobi'

const jar = new CookieJar()

const client = wrapper(axios.create({
  baseURL: BASE_URL,
  timeout: 30000,
  jar,
  withCredentials: true,
  maxRedirects: 5,
  headers: {
    'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
    'Cache-Control': 'no-cache',
    'Pragma': 'no-cache',
    'Connection': 'keep-alive'
  }
}))

const clean = (text) => (text || '').replace(/\s+/g, ' ').trim()

const absolute = (url) => new URL(url, BASE_URL).href

let sessionPromise = null

const initializeSession = async () => {
  if (!sessionPromise) {
    sessionPromise = client.get('/id', {
      headers: {
        Referer: BASE_URL + '/'
      }
    }).catch(error => {
      sessionPromise = null
      throw error
    })
  }

  return sessionPromise
}

const request = async (url) => {
  try {
    await initializeSession()

    const { data } = await client.get(url, {
      headers: {
        Referer: BASE_URL + '/id'
      }
    })

    return cheerio.load(data)
  } catch (error) {
    const status = error.response?.status

    if (status === 403) {
      throw new Error(
        '403 Forbidden: NovelToon menolak akses dari server scraper. Axios tidak dapat mengambil halaman ini.'
      )
    }

    if (status === 429) {
      throw new Error('429 Too Many Requests: Terlalu banyak request.')
    }

    if (status === 503) {
      throw new Error('503 Service Unavailable: Server NovelToon tidak tersedia atau meminta verifikasi.')
    }

    throw new Error(
      `Request gagal: ${status || error.code || error.message}`
    )
  }
}

const load = async (url) => request(url)

const parseNovels = ($) => {
  const novels = new Map()

  $('a[href*="content_id="]').each((_, el) => {
    const link = $(el)
    const href = link.attr('href')

    if (!href) return

    const url = absolute(href)
    const id = new URL(url).searchParams.get('content_id')

    if (!id) return

    const image = link.find('img').first()
    const current = novels.get(id) || {}

    const slug = new URL(url).pathname
      .split('/')
      .pop()
      .replace(/-/g, ' ')

    novels.set(id, {
      id,
      title: current.title || clean(image.attr('alt')) || slug,
      url,
      thumbnail:
        current.thumbnail ||
        image.attr('data-src') ||
        image.attr('src') ||
        null
    })
  })

  return [...novels.values()]
}

const home = async () => {
  return parseNovels(await load('/id'))
}

const genre = async (url = '/id/genre/novel') => {
  return parseNovels(await load(url))
}

const search = async (query) => {
  const results = parseNovels(
    await load(`/id/search?word=${encodeURIComponent(query)}`)
  )

  const keywords = query.toLowerCase().split(/\s+/)

  return results.filter(({ title }) =>
    keywords.every(word => title.toLowerCase().includes(word))
  )
}

const detail = async (url) => {
  const $ = await load(url)

  const meta = (name) =>
    $(`meta[property="og:${name}"]`).attr('content') || null

  const id = new URL(url, BASE_URL).searchParams.get('content_id')

  if (!id) {
    throw new Error('URL must contain content_id')
  }

  const episodes = new Map()

  $(`a[href*="/watch/${id}/"]`).each((_, el) => {
    const href = $(el).attr('href')

    if (!href) return

    const link = absolute(href)
    const match = clean($(el).text()).match(/^(\d+)\s+(.+)$/)

    if (match) {
      episodes.set(link, {
        number: Number(match[1]),
        title: match[2],
        url: link
      })
    }
  })

  const author = $('body').text().match(/Nama Author:\s*([^\n]+)/)

  return {
    id,
    title: meta('title'),
    author: author ? clean(author[1]) : null,
    thumbnail: meta('image'),
    synopsis: meta('description'),
    tags: [
      ...new Set(
        $('a[href*="/genre/tags/"][href*="tag_name="]')
          .map((_, el) => clean($(el).text()))
          .get()
      )
    ],
    totalEpisodes: episodes.size,
    episodes: [...episodes.values()].sort(
      (a, b) => a.number - b.number
    )
  }
}

const episode = async (url) => {
  const $ = await load(url)

  const title =
    clean($('h1').first().text()) ||
    clean($('h2').first().text()) ||
    clean($('meta[property="og:title"]').attr('content')) ||
    clean($('title').text())

  if (!title) {
    throw new Error('Judul episode tidak ditemukan')
  }

  let paragraphs = []

  const selectors = [
    '[class*="chapter-content"]',
    '[class*="episode-content"]',
    '[class*="novel-content"]',
    '[class*="reader-content"]',
    '[class*="content-detail"]',
    'article',
    'main'
  ]

  for (const selector of selectors) {
    const elements = $(selector)

    for (let i = 0; i < elements.length; i++) {
      const container = elements.eq(i)

      const items = container
        .find('p')
        .map((_, el) => clean($(el).text()))
        .get()
        .filter(Boolean)

      if (items.length > paragraphs.length) {
        paragraphs = items
      }
    }
  }

  if (!paragraphs.length) {
    paragraphs = $('p')
      .map((_, el) => clean($(el).text()))
      .get()
      .filter(Boolean)
  }

  paragraphs = [...new Set(paragraphs)].filter(text =>
    text.length > 10 &&
    !/^(download|episodes|terpopuler|pengaturan|font|ukuran huruf)$/i.test(text)
  )

  if (!paragraphs.length) {
    throw new Error(
      'Paragraf tidak ditemukan. Struktur HTML mungkin berbeda atau konten tidak tersedia.'
    )
  }

  return {
    title,
    url: absolute(url),
    totalParagraphs: paragraphs.length,
    paragraphs
  }
}

;(async () => {
  const [command, ...args] = process.argv.slice(2)
  const input = args.join(' ') || undefined

  try {
    let result

    if (command === 'home') {
      result = await home()
    } else if (command === 'genre') {
      result = await genre(input)
    } else if (command === 'search' && input) {
      result = await search(input)
    } else if (command === 'detail' && input) {
      result = await detail(input)
    } else if (command === 'episode' && input) {
      result = await episode(input)
    } else {
      return console.log(
        'Usage:\n' +
        'node noveltoon.js home\n' +
        'node noveltoon.js genre [url]\n' +
        'node noveltoon.js search <query>\n' +
        'node noveltoon.js detail "<url>"\n' +
        'node noveltoon.js episode "<url>"'
      )
    }

    console.log(JSON.stringify(result, null, 2))
  } catch (error) {
    console.error('Failed:', error.message)
  }
})()
