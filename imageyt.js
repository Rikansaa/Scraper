const axios = require('axios')
const cheerio = require('cheerio')

class ImageYoutube {
  constructor() {
    this.baseUrl = 'https://imageyoutube.com'
    this.cookies = ''
    this.csrf = null
    this.initialized = false

    this.client = axios.create({
      baseURL: this.baseUrl,
      timeout: 20000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    })
  }

  clean(text) {
    return (text || '').replace(/\s+/g, ' ').trim()
  }

  mergeCookies(setCookie) {
    const list = [].concat(setCookie || [])
    const jar = new Map()

    for (const part of (this.cookies || '').split(';')) {
      const s = part.trim()
      if (!s) continue
      const i = s.indexOf('=')
      if (i > 0) jar.set(s.slice(0, i), s.slice(i + 1))
    }

    for (const c of list) {
      const pair = String(c).split(';')[0]
      const i = pair.indexOf('=')
      if (i > 0) {
        const k = pair.slice(0, i).trim()
        jar.set(k, pair.slice(i + 1).trim())
      }
    }

    const keep = ['wssplashchk', 'PHPSESSID', 'userytl_country']
    this.cookies = [...jar.entries()]
      .filter(([k]) => keep.includes(k))
      .map(([k, v]) => `${k}=${v}`)
      .join('; ')

    return this.cookies
  }

  async init() {
    if (this.initialized && this.csrf && this.cookies) {
      return { csrf: this.csrf, cookies: this.cookies }
    }

    const res = await this.client.get('/', {
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Upgrade-Insecure-Requests': '1',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
        'Sec-Fetch-User': '?1'
      }
    })

    this.mergeCookies(res.headers['set-cookie'])

    const $ = cheerio.load(String(res.data || ''))
    this.csrf = $('input[name="csrf_token"]').attr('value') || null
    this.initialized = true

    return { csrf: this.csrf, cookies: this.cookies }
  }

  async postImgyt(videoUrl, opts = {}) {
    const body = new URLSearchParams({
      v: videoUrl,
      usertimezone: opts.timezone || 'Asia/Jakarta',
      csrf_token: String(this.csrf || ''),
      device: opts.device || 'computer',
      mcountry: opts.country || 'en'
    }).toString()

    const res = await this.client.post('/imgyt', body, {
      headers: {
        Accept: '*/*',
        'Accept-Encoding': 'gzip, deflate, br, zstd',
        'Accept-Language': 'en-US,en;q=0.9',
        'Alt-Used': 'imageyoutube.com',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'Content-Length': String(Buffer.byteLength(body)),
        Origin: this.baseUrl,
        Referer: this.baseUrl + '/',
        'Sec-Fetch-Dest': 'empty',
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Site': 'same-origin',
        'X-Requested-With': 'XMLHttpRequest',
        ...(this.cookies ? { Cookie: this.cookies } : {})
      }
    })

    this.mergeCookies(res.headers['set-cookie'])
    return res
  }

  parseResult(html, videoUrl) {
    const $ = cheerio.load(html)
    const text = this.clean($('body').text())

    const videoId =
      (videoUrl.match(/(?:v=|youtu\.be\/)([A-Za-z0-9_-]{11})/) || [])[1] ||
      (html.match(/\/vi\/([A-Za-z0-9_-]{11})\//) || [])[1] ||
      null

    const titleAnchor = $('a.ayz')
      .filter((_, a) => /youtube\.com\/watch|youtu\.be/i.test($(a).attr('href') || ''))
      .first()
    const title =
      this.clean(titleAnchor.text()) ||
      this.clean($('meta[property="og:title"]').attr('content')) ||
      null

    const thumbnail =
      $('a[href*="mqdefault.jpg"] img').attr('src') ||
      $('meta[property="og:image"]').attr('content') ||
      null

    const thumbnails = {}
    $('a[href*="ytimg.com/vi/"], a[href*="img.youtube.com/vi/"]').each((_, a) => {
      const href = $(a).attr('href')
      if (!href) return
      const m = href.match(/\/([a-z0-9]+)\.(jpg|webp)/i)
      if (m && !thumbnails[m[1]]) thumbnails[m[1]] = href
    })

    const frames = []
    $('.thumbfinishtitle').each((_, el) => {
      const label = this.clean($(el).text())
      const section = $(el).closest('section')
      const a = section.find('a.ayz').first()
      const img = section.find('img').first()
      const url = a.attr('href') || img.attr('src') || img.attr('data-src') || null
      if (url) frames.push({ label, url })
    })

    const storyboard = []
    $('.storyboard .col-6').each((_, col) => {
      const time = this.clean($(col).find('.storyboard-time').text())
      const link = $(col).find('a.storyboard-link')
      const img = $(col).find('img.storyboard-thumb')
      const url = link.attr('href') || img.attr('src') || null
      if (!url) return
      storyboard.push({
        time,
        url,
        m: img.attr('data-m') || null,
        level: img.attr('data-level') || null,
        cols: img.attr('data-cols') || null,
        rows: img.attr('data-rows') || null,
        totalFrames: img.attr('data-total-frames') || null
      })
    })

    const meta = {
      uploadDate: text.match(/(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})/)?.[1] || null,
      elapsed: text.match(/Total Elapsed Time:\s*([^.\n]+)/i)?.[1]?.trim() || null,
      duration: text.match(/Duration:\s*([\d:]+)/i)?.[1] || null,
      views: text.match(/View Count:\s*(\d+)/i)?.[1] || null,
      likesRaw: text.match(/Like\/dislike Count:\s*([\d\s\-|]+)/i)?.[1]?.trim() || null,
      rating: text.match(/Rating:\s*([\d.]+)/i)?.[1] || null,
      category: text.match(/Video Category:\s*[^()]*\(([^)]+)\)/i)?.[1]?.trim() || null,
      loudness: text.match(/Raw Video Loudness:\s*([-\d.]+ dB)/i)?.[1] || null,
      kids: text.match(/Is this video for kids\?:\s*(.*?)(?:\.|$)/i)?.[1]?.trim() || null,
      ageRestricted: text.match(/age restriction\?:\s*(.*?)(?:\.|$)/i)?.[1]?.trim() || null,
      embed: text.match(/Is Embed Allowed\?:\s*(.*?)(?:\.|$)/i)?.[1]?.trim() || null,
      tags: text.match(/Video Tags:\s*(.*?)(?:Video subtitle|$)/i)?.[1]?.trim() || null,
      description: this.clean($('.minimize').first().text()) || null
    }

    const subtitles = []
    $('a[href*="api/timedtext"]').each((_, a) => {
      subtitles.push({
        title: this.clean($(a).text()) || null,
        url: $(a).attr('href')
      })
    })

    let channel = null
    const channelLink = $('a[href*="youtube.com/channel/"]').first()
    if (channelLink.length) {
      const href = channelLink.attr('href')
      channel = {
        name: this.clean(channelLink.text()),
        url: href,
        id: (href.match(/channel\/([A-Za-z0-9_-]+)/) || [])[1] || null,
        avatar: $('a[href*="yt3.googleusercontent.com"] img').first().attr('src') || null,
        avatarSizes: {},
        created: text.match(/Creation Date:\s*(.*?)(?:【|\.)/i)?.[1]?.trim() || null,
        subscribers: text.match(/Subscribers:\s*([\d.,]+[KM]?)/i)?.[1] || null,
        totalViews: text.match(/Total Views:\s*(\d+)/i)?.[1] || null,
        videoCount: text.match(/Number of Videos:\s*(\d+)/i)?.[1] || null
      }

      $('a.ayz[href*="yt3.googleusercontent.com"]').each((_, a) => {
        const href = $(a).attr('href')
        const label = this.clean($(a).find('button').text())
        if (href && label) channel.avatarSizes[label] = href
      })
    }

    return {
      title,
      videoId,
      videoUrl: videoId ? `https://youtube.com/watch?v=${videoId}` : videoUrl,
      thumbnail,
      thumbnails,
      frames,
      storyboard,
      meta,
      subtitles,
      channel
    }
  }

  async imgyt(videoUrl, opts = {}) {
    await this.init()
    if (!this.csrf) throw new Error('csrf_token tidak ditemukan di homepage')

    if (opts.debug) {
      console.error('CSRF:', this.csrf)
      console.error('COOKIES:', this.cookies)
    }

    const res = await this.postImgyt(videoUrl, opts)
    const html = String(res.data || '')

    if (opts.debug) {
      console.error('--- DEBUG /imgyt ---')
      console.error('status:', res.status)
      console.error('ct:', res.headers['content-type'])
      console.error('len:', html.length)
      console.error('head:', html.slice(0, 800))
      console.error('--------------------')
    }

    const result = this.parseResult(html, videoUrl)

    if (!result.title && !result.thumbnail && !result.frames.length) {
      result.debug = {
        status: res.status,
        contentType: res.headers['content-type'],
        length: html.length,
        head: html.slice(0, 500)
      }
    }

    return result
  }
}

module.exports = ImageYoutube

;(async () => {
  if (require.main !== module) return

  const args = process.argv.slice(2)
  const command = args[0]
  const input = args.slice(1).filter((a) => !a.startsWith('--')).join(' ')
  const debug = args.includes('--debug')

  if (command !== 'imgyt' || !input) {
    console.log('Usage: node imageyt.js imgyt <youtube-url> [--debug]')
    return
  }

  const iy = new ImageYoutube()

  try {
    console.log(JSON.stringify(await iy.imgyt(input, { debug }), null, 2))
  } catch (err) {
    console.error('Failed:', err.response?.status || err.message)
  }
})()