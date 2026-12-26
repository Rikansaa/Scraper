const axios = require('axios')
const cheerio = require('cheerio')

class Komiku {
  constructor() {
    this.baseUrl = 'https://komiku.org'
    this.apiUrl = 'https://api.komiku.org'
    this.client = axios.create({
      baseURL: this.baseUrl,
      timeout: 20000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0',
        'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8'
      }
    })
    this.apiClient = axios.create({
      baseURL: this.apiUrl,
      timeout: 20000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
        Accept: '*/*',
        'Accept-Language': 'en-US,en;q=0.9',
        Origin: 'https://komiku.org',
        Referer: 'https://komiku.org/'
      }
    })
  }

  clean(text) {
    return (text || '').replace(/\s+/g, ' ').trim()
  }

  absolute(url, base = this.baseUrl) {
    if (!url) return null
    return new URL(url, base).href
  }

  async load(url) {
    const { data } = await this.client.get(url)
    return cheerio.load(data)
  }

  chapterNumber(text) {
    const m = (text || '').match(/(?:chapter|ch\.?)\s*([\d.]+)/i) || (text || '').match(/([\d.]+)/)
    return m ? parseFloat(m[1]) : 0
  }

  async search(query) {
    const referer = `${this.baseUrl}/?post_type=manga&s=${encodeURIComponent(query).replace(/%20/g, '+')}`
    const { data } = await this.apiClient.get('/', {
      params: { post_type: 'manga', s: query },
      headers: { Referer: referer }
    })
    const $ = cheerio.load(data)
    const items = new Map()

    $('.bge').each((_, el) => {
      const box = $(el)
      const href = box.find('.bgei > a').attr('href') || box.find('.kan > a').attr('href')
      if (!href) return

      const url = this.absolute(href)
      const img = box.find('.bgei img').first()
      const title = this.clean(box.find('.kan h3').first().text()) || this.clean(img.attr('alt'))
      const tpe = this.clean(box.find('.tpe1_inf').first().text())
      const type = tpe ? tpe.split(/\s+/)[0] : null

      const chapters = {}
      box.find('.new1 a').each((_, a) => {
        const label = this.clean($(a).find('span').first().text()).replace(/:\s*$/, '').toLowerCase()
        const value = this.clean($(a).find('span').last().text() || $(a).text())
        const chapterUrl = this.absolute($(a).attr('href'))
        if (label === 'awal') chapters.first = { title: value, url: chapterUrl }
        else if (label === 'terbaru') chapters.latest = { title: value, url: chapterUrl }
      })

      if (title && url) {
        items.set(url, {
          title,
          url,
          thumbnail: img.attr('data-src') || img.attr('src') || null,
          type,
          update: this.clean(box.find('.kan p').first().text()) || null,
          firstChapter: chapters.first || null,
          latestChapter: chapters.latest || null
        })
      }
    })

    return [...items.values()]
  }

  async detail(url) {
    const $ = await this.load(url)
    const meta = (name) =>
      $(`meta[property="og:${name}"]`).attr('content') ||
      $(`meta[name="${name}"]`).attr('content') ||
      null

    const title =
      this.clean($('#Judul header h1 span[itemprop="name"]').first().text()) ||
      this.clean($('#Judul h1').first().text()).replace(/^Komik\s+/i, '') ||
      meta('title')

    const genres = $('#Informasi ul.genre a span')
      .map((_, el) => this.clean($(el).text()))
      .get()
      .filter(Boolean)

    const info = {}
    $('table.inftable tr').each((_, tr) => {
      const td = $(tr).find('td')
      if (td.length >= 2) {
        const key = this.clean(td.eq(0).text()).replace(/:\s*$/, '')
        if (key) info[key] = this.clean(td.eq(1).text())
      }
    })

    const chapters = new Map()
    $('#Daftar_Chapter tr[itemprop="itemListElement"]').each((_, tr) => {
      const link = $(tr).find('a[itemprop="url"]').first()
      const href = link.attr('href')
      if (!href) return

      const chapterUrl = this.absolute(href)
      const chapterTitle = this.clean(link.find('span[itemprop="name"]').text() || link.text())
      const date = this.clean($(tr).find('td.tanggalseries').text()) || null

      if (chapterTitle) chapters.set(chapterUrl, { title: chapterTitle, url: chapterUrl, date })
    })

    const list = [...chapters.values()].sort((a, b) => this.chapterNumber(a.title) - this.chapterNumber(b.title))

    const firstHref = $('#Informasi .new1 a').filter((_, a) => /awal/i.test($(a).text())).first().attr('href')
    const latestHref = $('#Informasi .new1 a').filter((_, a) => /terbaru/i.test($(a).text())).first().attr('href')

    return {
      title,
      altTitle: this.clean($('#Judul .j2').first().text()) || null,
      url: this.absolute(url),
      thumbnail: meta('image') || $('#Informasi .ims img').attr('src') || null,
      synopsis: this.clean($('#Informasi p.desc').text()) || meta('description') || null,
      genres: [...new Set(genres)],
      info,
      firstChapter: firstHref ? this.absolute(firstHref) : null,
      latestChapter: latestHref ? this.absolute(latestHref) : null,
      totalChapters: list.length,
      chapters: list
    }
  }

  async chapter(url) {
    const $ = await this.load(url)
    const meta = (name) =>
      $(`meta[property="og:${name}"]`).attr('content') ||
      $(`meta[name="${name}"]`).attr('content') ||
      null

    const pages = []
    $('#Baca_Komik img').each((_, el) => {
      const img = $(el)
      const src = img.attr('data-src') || img.attr('data-lazy-src') || img.attr('data-original') || img.attr('src')
      if (!src || /opening\.webp/i.test(src) || /^data:image\/svg/i.test(src)) return
      pages.push(this.absolute(src))
    })

    const nextHref =
      $('.pagination a.next').attr('href') ||
      $('.toolbar a[aria-label="Next"]').attr('href') ||
      $('a[rel="next"]').attr('href') ||
      null

    const backHref =
      $('.toolbar a[rel="tag"]').attr('href') ||
      $('a[href*="/manga/"]').first().attr('href') ||
      null

    return {
      title:
        this.clean($('#Judul header h1').first().text()) ||
        this.clean($('h1').first().text()) ||
        meta('title'),
      url: this.absolute(url),
      pages: [...new Set(pages)],
      next: this.absolute(nextHref),
      back: this.absolute(backHref)
    }
  }
}

(async () => {
  const [command, ...args] = process.argv.slice(2)
  const input = args.join(' ')

  if (require.main !== module) return
  if (!command) {
    console.log('Usage: node komiku.js search <query> | detail <url> | chapter <url>')
    return
  }

  const komiku = new Komiku()

  try {
    if (command === 'search' && input) {
      console.log(JSON.stringify(await komiku.search(input), null, 2))
    } else if (command === 'detail' && input) {
      console.log(JSON.stringify(await komiku.detail(input), null, 2))
    } else if (command === 'chapter' && input) {
      console.log(JSON.stringify(await komiku.chapter(input), null, 2))
    } else {
      console.log('Usage: node komiku.js search <query> | detail <url> | chapter <url>')
    }
  } catch (err) {
    console.error(err)
  }
})()