const axios = require('axios')
const crypto = require('crypto')

class AksesMail {
  constructor() {
    this.baseUrl = 'https://akses.email'
    this.domain = 'difigi.my.id'
    this.client = axios.create({
      baseURL: this.baseUrl,
      timeout: 20000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0',
        'Accept': '*/*',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    })
    this.cookies = ''
    this.av = null
    this.v = null
  }

  randomEmail(length = 10) {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
    let out = ''
    for (let i = 0; i < length; i++) out += chars[crypto.randomInt(0, chars.length)]
    return `${out}@${this.domain}`
  }

  async init(email) {
    const res = await this.client.get(`/${email}`, {
      headers: { Referer: this.baseUrl + '/' }
    })

    const setCookie = [].concat(res.headers['set-cookie'] || [])
    this.cookies = setCookie.map((c) => c.split(';')[0]).join('; ')
    this.av = this.cookies.match(/(?:^|;\s*)av=([^;]+)/)?.[1] || null

    const html = String(res.data || '')
    const vMatch =
      html.match(/["']?v["']?\s*[:=]\s*["']([^"']+)["']/i)?.[1] ||
      html.match(/[?&]v=([^"'&\s]+)/i)?.[1] ||
      null

    this.v = vMatch || '2jmj7l5rSw0y'

    return { email, token: this.av, v: this.v, cookies: this.cookies }
  }

  async inbox(email) {
    const res = await this.client.get(`/internal/inbox/${encodeURIComponent(email)}`, {
      params: { v: this.v || '' },
      headers: {
        Referer: `${this.baseUrl}/${email}`,
        'Sec-Fetch-Dest': 'empty',
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Site': 'same-origin',
        ...(this.cookies ? { Cookie: this.cookies } : {})
      }
    })

    const data = res.data || {}
    return {
      email,
      total: (data.mails || []).length,
      mails: (data.mails || []).map((m) => ({
        id: m.id,
        from: m.from || null,
        name: m.name || null,
        addr: m.addr || null,
        subject: m.subject || null,
        text: m.text || null,
        html: m.html || null,
        ts: m.ts || null,
        timestamp: m.ts ? new Date(m.ts).toISOString() : null,
        files: m.files || []
      }))
    }
  }
}

;(async () => {
  const [command, ...args] = process.argv.slice(2)
  const customEmail = args.join(' ').trim() || null

  if (command && command !== 'new') {
    console.log('Usage: node tempmail.js new [custom@email]')
    return
  }

  const mail = new AksesMail()
  const email = customEmail || mail.randomEmail()

  try {
    const session = await mail.init(email)
    console.log(JSON.stringify(session, null, 2))

    const interval = 5000
    const timeout = 180000
    const started = Date.now()
    let tick = 0

    while (Date.now() - started < timeout) {
      tick++
      try {
        const res = await mail.inbox(email)
        if (res.total > 0) {
          console.log(JSON.stringify(res, null, 2))
          return
        }
        console.error(`[~] cek ke-${tick} (${Math.round((Date.now() - started) / 1000)}s) - inbox kosong`)
      } catch (err) {
        console.error(`[!] cek ke-${tick} gagal: ${err.response?.status || err.message}`)
      }
      await new Promise((r) => setTimeout(r, interval))
    }

    console.error('[-] timeout, belum ada email masuk')
  } catch (err) {
    console.error('Failed:', err.response?.status || err.message)
  }
})()