
const axios = require('axios')
const cheerio = require('cheerio')
const fs = require('fs')
const { execFile } = require('child_process')

const MB_TOKEN =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOjMzMTI1MDM1NDAyMTk3OTQ5MDQsImF0cCI6MywiZXh0IjoiMTc5ODE2NTg0NiIsImV4cCI6MTgwNTk0MTg0NiwiaWF0IjoxNzk4MTY1NTQ2fQ.3snFrVMyBp6XHQDBmqM63LFffNT78w_U-Rk5ykzhxgk'

class MovieBox {
  constructor(options = {}) {
    this.baseUrl = options.baseUrl || 'https://movieboxwatch.com'
    this.apiUrl = options.apiUrl || 'https://h5-api.aoneroom.com'
    this.timeout = options.timeout || 20000
    this.token = options.token || MB_TOKEN
    this.uAid = options.uAid || 'ffd4b2c6-f92e-4e77-8532-23ff83063234'

    this.client = axios.create({
      baseURL: this.baseUrl,
      timeout: this.timeout,
      headers: {
        'User-Agent':
          options.userAgent ||
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    })

    this.apiClient = axios.create({
      baseURL: this.apiUrl,
      timeout: this.timeout
    })
  }

  clean(text) {
    return (text || '').replace(/\s+/g, ' ').trim()
  }

  absolute(url) {
    return new URL(url, this.baseUrl).href
  }

  slugFromUrl(url) {
    return new URL(url, this.baseUrl).pathname.split('/').filter(Boolean).pop()
  }

  apiHeaders(referer) {
    const headers = {
      Accept: 'application/json',
      'Accept-Language': 'en-US,en;q=0.9',
      Referer: referer || this.baseUrl + '/',
      Origin: this.baseUrl,
      'User-Agent': this.client.defaults.headers['User-Agent'],
      'x-request-lang': 'en',
      'x-client-info': JSON.stringify({ timezone: 'Asia/Jakarta' }),
      'x-fetc-url': 'h5sec',
      'x-no-high-risk-restrict': '1',
      'x-vip-restrict': '1',
      'x-source': '',
      'x-u-aid': this.uAid
    }

    if (this.token) {
      headers.authorization = `Bearer ${this.token}`
      headers.Cookie = [
        `mb_token=${encodeURIComponent('"' + this.token + '"')}`,
        'i18n_lang=en',
        'pp_main_7eae716e3e525efa62aed09ecf437f6e=1',
        'pp_sub_7eae716e3e525efa62aed09ecf437f6e=4',
        'vrk4n8fqhwc3jzy7pbsmgt6dx5lha2u9=01a2aafe-a297-7b92-9e63-ec2e29b93e13_2',
        'dom3ic8zudi28v8lr6fgphwffqoz0j6c=01a2aafe-a297-7b92-9e63-ec2e29b93e13'
      ].join('; ')
    }

    return headers
  }

  extractSubjectId($, html) {
    const pats = [
      /["']?subjectId["']?\s*[:=]\s*["']?(\d{12,})/i,
      /["']?subject_id["']?\s*[:=]\s*["']?(\d{12,})/i,
      /[?&](?:id|subjectId)=(\d{12,})/i,
      /\/movies\/[^"'\s]+\?[^"'\s]*\bid=(\d{12,})/i
    ]

    for (const re of pats) {
      const m = html.match(re)
      if (m) return m[1]
    }

    const scripts = $('script').map((_, el) => $(el).html() || '').get()

    for (const s of scripts) {
      if (/detailPath/i.test(s)) {
        const m = s.match(/["']?id["']?\s*[:=]\s*["']?(\d{12,})/i)
        if (m) return m[1]
      }
    }

    const link = $('a[href*="/movies/"]')
      .map((_, el) => $(el).attr('href'))
      .get()
      .find((h) => /[?&]id=\d{12,}/.test(h))

    if (link) return link.match(/[?&]id=(\d{12,})/)[1]

    return null
  }

  buildPlayUrl(detailUrl, subjectId, { type = '/movie/detail', se = '', ep = '', lang = 'en' } = {}) {
    const slug = this.slugFromUrl(detailUrl)
    const u = new URL(`${this.baseUrl}/movies/${slug}`)

    u.searchParams.set('id', subjectId)
    u.searchParams.set('type', type)
    u.searchParams.set('detailSe', se)
    u.searchParams.set('detailEp', ep)
    u.searchParams.set('lang', lang)

    return u.href
  }

  async resolveSubjectId(detailPath, referer) {
    if (!detailPath) return null

    try {
      const { data } = await this.apiClient.get('/wefeed-h5api-bff/detail', {
        headers: this.apiHeaders(referer),
        params: { detailPath }
      })

      return data?.data?.subject?.subjectId || null
    } catch {
      return null
    }
  }

  async ensureSubjectId(url) {
    const u = new URL(url, this.baseUrl)
    const fromQuery = u.searchParams.get('id') || u.searchParams.get('subjectId')

    if (fromQuery) return fromQuery

    const { data } = await this.client.get(url)
    const $ = cheerio.load(data)

    const fromHtml = this.extractSubjectId($, data)

    if (fromHtml) return fromHtml

    const slug = this.slugFromUrl(url)

    return this.resolveSubjectId(slug, url)
  }

  async list(path = '/') {
    const { data } = await this.client.get(path)
    const $ = cheerio.load(data)
    const items = new Map()

    $('a[href*="/detail/"], a[href*="/movies/"]').each((_, el) => {
      const link = $(el)
      const href = link.attr('href')

      if (!href) return

      const url = this.absolute(href)
      let card = link

      while (!card.find('img').length && card.parent().length) {
        const links = card.parent().find('a[href*="/detail/"]').map((_, a) => $(a).attr('href')).get()

        if (new Set(links).size > 1) break

        card = card.parent()
      }

      const image = card.find('img').first()
      const rawTitle = this.clean(link.attr('title') || image.attr('alt') || link.text())
      const title = rawTitle.replace(/^go to (.+) detail page$/i, '$1')
      const thumbnail = image.attr('data-src') || image.attr('src') || null

      const current = items.get(url)

      if (title) {
        items.set(url, {
          title: current?.title || title,
          url,
          thumbnail: current?.thumbnail || thumbnail
        })
      }
    })

    return [...items.values()]
  }

  async poster(url) {
    try {
      const { data } = await this.client.get(url)
      const $ = cheerio.load(data)

      return (
        $('meta[property="og:image"]').attr('content') ||
        $('meta[name="twitter:image"]').attr('content') ||
        null
      )
    } catch {
      return null
    }
  }

  async fillThumbnails(items, size = 5) {
    for (let i = 0; i < items.length; i += size) {
      await Promise.all(
        items.slice(i, i + size).map(async (item) => {
          if (!item.thumbnail || item.thumbnail.startsWith('data:')) {
            item.thumbnail = await this.poster(item.url)
          }
        })
      )
    }

    return items
  }

  async enrichToPlayUrl(item) {
    try {
      const sid = await this.ensureSubjectId(item.url)

      item.subjectId = sid || null
      item.playUrl = sid ? this.buildPlayUrl(item.url, sid) : null
    } catch {
      item.subjectId = null
      item.playUrl = null
    }

    return item
  }

  async search(query) {
    const words = query.toLowerCase().split(/\s+/)
    const items = await this.list('/')

    const matched = items.filter(({ title }) =>
      words.every((w) => title.toLowerCase().includes(w))
    )

    const enriched = await Promise.all(matched.map((i) => this.enrichToPlayUrl(i)))

    return this.fillThumbnails(enriched)
  }

  leafTexts($, el) {
    return $(el)
      .find('*')
      .addBack()
      .filter((_, node) => !$(node).children().length)
      .map((_, node) => this.clean($(node).text()))
      .get()
      .filter(Boolean)
  }

  parseFacts($) {
    const facts = []
    let started = false

    for (const node of $('h1, h4').get()) {
      const text = this.clean($(node).text())

      if (node.tagName === 'h1') {
        if (started) break
        started = true
      } else if (started) {
        if (/^watch/i.test(text) || text.includes('/10')) break
        if (text) facts.push(text)
      }
    }

    const year = facts.find((t) => /^\d{4}$/.test(t)) || null

    const ageRating =
      facts.find((t) => /^(G|PG|PG-13|R|NC-17|TV-[A-Z0-9-]+|\d{1,2}\+)$/.test(t)) || null

    const duration =
      facts.find((t) => /^(\d+\s*h(\s*\d+\s*m)?|\d+\s*m)$/i.test(t)) || null

    const [country = null, ...genres] = facts.filter(
      (t) => ![year, ageRating, duration].includes(t)
    )

    return { year, ageRating, duration, country, genres }
  }

  parseCast($) {
    const cast = $('img[alt="starring avatar"], img[alt="default avatar"]')
      .map((_, img) => {
        let card = $(img).parent()

        while (card.parent().length && this.leafTexts($, card).length < 2) {
          card = card.parent()
        }

        if (card.find('img').length > 1) return null

        const [name, role = null] = this.leafTexts($, card)
        const photo = $(img).attr('data-src') || $(img).attr('src') || null

        return name ? { name, role, photo } : null
      })
      .get()

    return [...new Map(cast.map((p) => [`${p.name}-${p.role}`, p])).values()]
  }

  async fetchPlay(playUrl, { quality = null, subjectId = null, detailPath = null } = {}) {
    const u = new URL(playUrl, this.baseUrl)

    const sid =
      subjectId || u.searchParams.get('id') || u.searchParams.get('subjectId') || null

    const path =
      detailPath || u.searchParams.get('detailPath') || this.slugFromUrl(playUrl)

    const se = u.searchParams.get('se') ?? u.searchParams.get('detailSe') ?? ''
    const ep = u.searchParams.get('ep') ?? u.searchParams.get('detailEp') ?? ''

    if (!sid || !path) {
      return { error: 'subjectId atau detailPath tidak ada di URL' }
    }

    const tryOnce = async (sSe, sEp) => {
      try {
        const { data } = await this.client.get('/wefeed-h5api-bff/subject/play', {
          headers: this.apiHeaders(playUrl),
          params: {
            subjectId: sid,
            se: sSe,
            ep: sEp,
            detailPath: path,
            streamSignType: 1,
            'supportCodecs[hevc]': 1,
            'supportCodecs[h264]': 1
          }
        })

        return data
      } catch (err) {
        return { error: err.response?.status || err.message }
      }
    }

    const attempts =
      se !== '' || ep !== '' ? [[se || '0', ep || '0']] : [['0', '0'], ['1', '1']]

    let data = null

    for (const [a, b] of attempts) {
      const res = await tryOnce(a, b)

      if (!res || res.error) {
        data = res
        continue
      }

      const list = res?.data?.streams || []

      const playable = list.filter(
        (s) => s.url && !s.vipLocked
      )

      if (playable.length) {
        data = res
        break
      }

      data = res
    }

    if (!data || data.error) {
      return {
        subjectId: sid,
        detailPath: path,
        error: data?.error || 'play failed'
      }
    }

    const list = data?.data?.streams || []

    const playable = list
      .filter((s) => s.url && !s.vipLocked)
      .map((s) => ({
        resolution: String(s.resolutions || '').trim(),
        size: Number(s.size || 0),
        duration: Number(s.duration || 0),
        isPreview: Number(s.duration || 0) > 0 && Number(s.duration || 0) < 60,
        codec: s.codecName || null,
        url: s.url
      }))

    let chosen = null

    if (quality) {
      chosen = playable.find((s) => s.resolution === String(quality)) || null
    }

    if (!chosen && playable.length) {
      chosen = playable[playable.length - 1]
    }

    return {
      subjectId: sid,
      detailPath: path,
      playable,
      chosen,
      streams: playable.map((s) => s.url),
      data
    }
  }

  async downloadStream(streamUrl, target, referer) {
    if (/\.(m3u8|mpd)(\?|$)/i.test(streamUrl)) {
      return new Promise((resolve, reject) => {
        execFile(
          'ffmpeg',
          ['-y', '-i', streamUrl, '-c', 'copy', target],
          { timeout: 600000 },
          (err, _out, stderr) => {
            if (err) return reject(new Error(stderr || err.message))

            resolve({
              saved: target,
              size: fs.statSync(target).size
            })
          }
        )
      })
    }

    const response = await this.client.get(streamUrl, {
      responseType: 'stream',
      timeout: 120000,
      headers: {
        Referer: referer,
        'User-Agent': this.client.defaults.headers['User-Agent']
      }
    })

    const writer = fs.createWriteStream(target)

    response.data.pipe(writer)

    await new Promise((resolve, reject) => {
      writer.on('finish', resolve)
      writer.on('error', reject)
    })

    return {
      saved: target,
      size: fs.statSync(target).size
    }
  }

  async download(url, { out = null, quality = null } = {}) {
    const sid = await this.ensureSubjectId(url)

    if (!sid) throw new Error('subjectId tidak dapat ditemukan')

    const play = await this.fetchPlay(url, {
      quality,
      subjectId: sid
    })

    if (play.error) throw new Error(play.error)

    if (!play.chosen) throw new Error('tidak ada stream playable')

    const s = play.chosen

    const ext = /\.(m3u8|mpd)(\?|$)/i.test(s.url)
      ? '.mp4'
      : s.url.match(/\.(mp4|mkv|webm)/i)?.[0] || '.mp4'

    const target =
      out || `./${play.subjectId}-${s.resolution || 'source'}p${ext}`

    const file = await this.downloadStream(s.url, target, url)

    return {
      ...file,
      url: s.url,
      quality: s.resolution,
      duration: s.duration,
      isPreview: s.isPreview || false
    }
  }

  async detail(url, { download = false, out = null, quality = null } = {}) {
    const { data } = await this.client.get(url)
    const $ = cheerio.load(data)

    const meta = (name) =>
      $(`meta[property="og:${name}"]`).attr('content') ||
      $(`meta[name="${name}"]`).attr('content') ||
      null

    $('script, style').remove()

    const text = this.clean($('body').text())

    const sid = await this.ensureSubjectId(url)

    const playUrl = sid
      ? url.includes('/movies/')
        ? url
        : this.buildPlayUrl(url, sid)
      : url

    const result = {
      title: this.clean($('h1').first().text()) || meta('title'),
      url: new URL(url, this.baseUrl).href,
      subjectId: sid || null,
      playUrl,
      thumbnail: meta('image'),
      ...this.parseFacts($),
      rating: text.match(/(\d+(?:\.\d+)?)\s*\/10/)?.[1] || null,
      totalVotes: text.match(/(\d+)\s*people rated/i)?.[1] || null,
      synopsis: meta('description')?.replace(/^.*?free downloads\.\s*/i, '') || null,
      keywords: meta('keywords')?.split(',') || [],
      trailer: meta('video:url'),
      cast: this.parseCast($),
      video: sid
        ? await this.fetchPlay(playUrl, {
            quality,
            subjectId: sid
          })
        : { error: 'subjectId tidak ditemukan' }
    }

    if (result.video.error) {
      result.download = {
        error: result.video.error
      }
    } else if (result.video.chosen) {
      const s = result.video.chosen

      result.download = {
        url: s.url,
        quality: s.resolution,
        size: s.size,
        duration: s.duration,
        isPreview: s.isPreview || false,
        target: out || `./${result.video.subjectId}-${s.resolution || 'source'}p.mp4`,
        ready: true
      }

      if (download) {
        try {
          const file = await this.downloadStream(
            s.url,
            result.download.target,
            url
          )

          result.download = {
            ...result.download,
            ...file
          }
        } catch (e) {
          result.download = {
            ...result.download,
            error: e.message
          }
        }
      }
    } else {
      result.download = {
        error: 'tidak ada stream playable (semua VIP atau kosong)'
      }
    }

    return result
  }

  async all(paths) {
    const results = new Map()

    for (const path of paths.length ? paths : ['/']) {
      for (const item of await this.list(path)) {
        results.set(item.url, item)
      }
    }

    return this.fillThumbnails([...results.values()])
  }
}

module.exports = MovieBox

if (require.main === module) {
  ;(async () => {
    const [command, ...args] = process.argv.slice(2)

    const flags = args.filter((a) => a.startsWith('--'))
    const input = args.filter((a) => !a.startsWith('--'))

    const out = flags.find((f) => f.startsWith('--out='))?.split('=')[1] || null

    const quality =
      flags.find((f) => f.startsWith('--quality='))?.split('=')[1] || null

    const mb = new MovieBox()

    try {
      let results

      if (command === 'list') {
        results = await mb.all(input)
      } else if (command === 'home') {
        results = await mb.list('/')
      } else if (command === 'search' && input.length) {
        results = await mb.search(input.join(' '))
      } else if (command === 'detail' && input[0]) {
        results = await mb.detail(input[0], {
          download: flags.includes('--download'),
          out,
          quality
        })
      } else if (command === 'download' && input[0]) {
        results = await mb.download(input[0], {
          out,
          quality
        })
      } else {
        return console.log(
          'Usage: node moviebox.js list [path...] | home | search <query> | detail <url> [--download] [--quality=480] [--out=file.mp4] | download <url> [--quality=480] [--out=file.mp4]'
        )
      }

      console.log(JSON.stringify(results, null, 2))
    } catch (error) {
      console.error('Failed:', error.response?.status || error.message)
      process.exitCode = 1
    }
  })()
}
