const axios = require('axios')
const cheerio = require('cheerio')

class Wattpad {
  constructor() {
    this.baseUrl = 'https://www.wattpad.com'
    this.client = axios.create({
      baseURL: this.baseUrl,
      timeout: 20000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    })
    this.apiClient = axios.create({
      baseURL: this.baseUrl,
      timeout: 20000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0',
        'Accept': 'application/json',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    })
  }

  clean(text) {
    return (text || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\u00A0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  }

  cleanText(text) {
    return this.clean(text)
      .replace(/[^\p{L}\p{N}\p{P}\p{Zs}\n\r.,!?;:'"()\-…]/gu, '')
      .replace(/\s+/g, ' ')
      .trim()
  }

  cleanTitle(text) {
    return this.clean(text)
      .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim()
  }

  parseNumber(text) {
    if (!text) return null
    const s = String(text).replace(/,/g, '').trim().toUpperCase()
    const m = s.match(/([\d.]+)\s*([KM])?/)
    if (!m) return null
    let n = parseFloat(m[1])
    if (m[2] === 'K') n *= 1000
    if (m[2] === 'M') n *= 1000000
    return Math.round(n)
  }

  async search(query, { page = 1 } = {}) {
    const path = page > 1
      ? `/search/${encodeURIComponent(query)}?page=${page}`
      : `/search/${encodeURIComponent(query)}`
    const { data } = await this.client.get(path)
    const $ = cheerio.load(data)

    const results = []

    $('.story-card').each((_, el) => {
      const $card = $(el)
      const href = $card.attr('href') || ''
      const id = href.match(/\/story\/(\d+)/)?.[1] || $card.find('.story-card-data').attr('data-id') || null
      if (!id) return

      const title = this.cleanTitle($card.find('.title').first().text())
      const cover = $card.find('.cover img').attr('src') || null
      const status = this.clean($card.find('.tag-item').first().text()) || null
      const description = this.cleanText($card.find('.description').first().text()) || null

      const stats = {}
      $card.find('.new-story-stats .stats-item').each((_, li) => {
        const $li = $(li)
        const label = this.clean($li.find('.stats-label__text').text()).toLowerCase()
        const value = this.clean($li.find('.stats-value').text())
        const tip = $li.find('.tool-tip').attr('data-tip') || null
        if (label) {
          stats[label] = {
            display: value || null,
            full: tip || null,
            number: this.parseNumber(tip || value)
          }
        }
      })

      if (!results.some((r) => r.id === id)) {
        results.push({
          id,
          title,
          url: `https://www.wattpad.com/story/${id}`,
          cover,
          status,
          description,
          reads: stats.reads?.number ?? null,
          readsDisplay: stats.reads?.display ?? null,
          votes: stats.votes?.number ?? null,
          votesDisplay: stats.votes?.display ?? null,
          parts: stats.parts?.number ?? null,
          time: stats.time?.full || stats.time?.display || null
        })
      }
    })

    return results
  }

  async fetchStoryApi(storyId) {
    const fields = [
      'id', 'title', 'description', 'cover', 'user(username)',
      'readCount', 'voteCount', 'commentCount', 'numParts',
      'completed', 'mature', 'tags', 'categories', 'language(name)',
      'createDate', 'modifyDate', 'url', 'isPaywalled', 'paidModel',
      'parts(id,title,url,text_url,readCount,voteCount,commentCount,length,createDate,modifyDate)'
    ].join(',')

    const { data } = await this.apiClient.get(`/api/v3/stories/${storyId}`, {
      params: { fields }
    })
    return data
  }

  async fetchPartText(partId) {
    const { data } = await this.apiClient.get('/apiv2/', {
      params: { m: 'storytext', id: partId, page: 0 }
    })
    const html = typeof data === 'string' ? data : ''
    const $ = cheerio.load(html)
    const text = this.cleanText($.text())
    return { html, text }
  }

  async detail(url, { withContent = true, withHtml = false } = {}) {
    const storyUrl = /^https?:\/\//i.test(url) ? url : `https://www.wattpad.com/story/${url}`
    const { data } = await this.client.get(storyUrl)
    const $ = cheerio.load(data)

    let ld = null
    $('script[type="application/ld+json"]').each((_, el) => {
      try {
        const parsed = JSON.parse($(el).html())
        if (parsed['@type'] === 'Article' || parsed.headline) ld = parsed
      } catch {}
    })

    const storyId = storyUrl.match(/\/story\/(\d+)/)?.[1] || null

    const title =
      this.cleanTitle($('h1[data-testid="title"]').first().text()) ||
      this.cleanTitle(ld?.headline) ||
      null

    const authorAnchor = $('a[href*="/user/"]')
      .filter((_, a) => !/\/user\/Wattpad(\/?$|\?)/i.test($(a).attr('href') || ''))
      .first()
    const author = {
      name: this.clean(authorAnchor.text()) || ld?.author?.name || null,
      url: authorAnchor.attr('href') || ld?.author?.url || null
    }

    const cover =
      $('div[data-testid="cover"] img').first().attr('src') ||
      ld?.image ||
      null

    const description =
      this.cleanText($('[data-testid="story-description"]').text()) ||
      this.cleanText(ld?.description) ||
      this.cleanText($('meta[property="og:description"]').attr('content')) ||
      null

    const status =
      this.clean($('[data-testid="story-status-with-first-published-tooltip"]').text()) || null

    const published =
      $('meta[property="article:published_time"]').attr('content') ||
      ld?.datePublished ||
      null

    const modified =
      $('meta[property="article:modified_time"]').attr('content') ||
      ld?.dateModified ||
      null

    const tags = []
    $('a[href*="/stories/"] span').each((_, el) => {
      const t = this.clean($(el).text())
      if (t && !tags.includes(t)) tags.push(t)
    })

    const categories = []
    $('[data-testid="label"]').each((_, el) => {
      const c = this.clean($(el).text()).replace(/•/g, '').trim()
      if (c && !categories.includes(c)) categories.push(c)
    })

    const stats = {}
    $('ul.n0iXe li').each((_, li) => {
      const sr = this.clean($(li).find('.sr-only').first().text())
      const tip = $(li).find('[data-tip]').attr('data-tip')
      const display = this.clean($(li).find('[data-testid="stats-value"]').text())
      const m = sr.match(/^(Reads|Votes|Parts)\s+(.+)$/i)
      if (m) {
        const key = m[1].toLowerCase()
        stats[key] = {
          display: display || m[2],
          full: tip || m[2],
          number: this.parseNumber(tip || m[2])
        }
      }
    })

    const durationText =
      this.clean(
        $('[data-testid="story-status-with-first-published-tooltip"]')
          .parent()
          .find('span')
          .last()
          .text()
      ) || null

    let firstChapterUrl = null
    const startWrap = $('button[aria-label="Start reading"]').closest('a')
    if (startWrap.length) firstChapterUrl = startWrap.attr('href')

    let parts = []

    if (storyId) {
      try {
        const api = await this.fetchStoryApi(storyId)
        if (api?.parts?.length) {
          parts = api.parts.map((p) => ({
            id: String(p.id),
            title: this.cleanTitle(p.title),
            url: p.url || `https://www.wattpad.com/${p.id}`,
            length: p.length ?? null
          }))
        }
      } catch {}
    }

    if (!parts.length) {
      $('a[href*="/"]').each((_, a) => {
        const href = $(a).attr('href') || ''
        const m = href.match(/^https?:\/\/www\.wattpad\.com\/(\d{6,})$/)
        if (!m) return
        const partId = m[1]
        if (!parts.some((p) => p.id === partId)) {
          parts.push({
            id: partId,
            title: this.cleanTitle($(a).text()),
            url: href
          })
        }
      })
    }

    if (!firstChapterUrl && parts.length) firstChapterUrl = parts[0].url

    let chapters = parts

    if (withContent) {
      chapters = []
      for (const p of parts) {
        try {
          const { html, text } = await this.fetchPartText(p.id)
          const entry = { ...p, text }
          if (withHtml) entry.html = html
          chapters.push(entry)
        } catch (err) {
          chapters.push({ ...p, text: null, error: err.response?.status || err.message })
        }
      }
    }

    return {
      id: storyId,
      title,
      url: storyUrl,
      author,
      cover,
      description,
      status,
      publishedAt: published,
      updatedAt: modified,
      tags,
      categories,
      language: ld?.inLanguage || null,
      reads: stats.reads?.number ?? null,
      readsDisplay: stats.reads?.display ?? null,
      votes: stats.votes?.number ?? null,
      votesDisplay: stats.votes?.display ?? null,
      partsCount: stats.parts?.number ?? parts.length,
      duration: durationText,
      firstChapterUrl,
      chapters,
      meta: {
        commentCount: ld?.commentCount ?? null,
        keywords: ld?.keywords || null,
        isFamilyFriendly: ld?.isFamilyFriendly ?? null,
        isAccessibleForFree: ld?.isAccessibleForFree ?? null
      }
    }
  }
}

(async () => {
  const [command, ...args] = process.argv.slice(2)
  const flags = args.filter((a) => a.startsWith('--'))
  const input = args.filter((a) => !a.startsWith('--')).join(' ')

  const wp = new Wattpad()

  try {
    if (command === 'search' && input) {
      console.log(JSON.stringify(await wp.search(input), null, 2))
    } else if (command === 'detail' && input) {
      console.log(JSON.stringify(await wp.detail(input, {
        withContent: !flags.includes('--meta-only'),
        withHtml: flags.includes('--with-html')
      }), null, 2))
    } else {
      console.log('Usage: node wattpad.js search <query> | detail <url|storyId> [--meta-only] [--with-html]')
    }
  } catch (err) {
    console.error(err)
  }
})()