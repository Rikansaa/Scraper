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
    this.token = null
    this.cookies = ''
  }

  randomEmail(length = 10) {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
    let out = ''
    for (let i = 0; i < length; i++) {
      out += chars[crypto.randomInt(0, chars.length)]
    }
    return `${out}@${this.domain}`
  }

  async init(email) {
    const res = await this.client.get(`/${email}`, {
      headers: { Referer: this.baseUrl + '/' }
    })

    const setCookie = [].concat(res.headers['set-cookie'] || [])
    this.cookies = setCookie.map((c) => c.split(';')[0]).join('; ')

    const html = String(res.data || '')

    const avFromCookie = this.cookies.match(/(?:^|;\s*)av=([^;]+)/)?.[1] || null
    const vFromHtml =
      html.match(/["']?v["']?\s*[:=]\s*["']([^"']+)["']/i)?.[1] ||
      html.match(/av["']?\s*[:=]\s*["']([^"']+)["']/i)?.[1] ||
      null

    this.token = vFromHtml || avFromCookie || null

    return { email, token: this.token, cookies: this.cookies }
  }

  async inbox(email, { v = null } = {}) {
    if (!this.token) await this.init(email)

    const token = v || this.token
    const res = await this.client.get(`/internal/inbox/${encodeURIComponent(email)}`, {
      params: { v: token },
      headers: {
        Referer: `${this.baseUrl}/${email}`,
        'Sec-Fetch-Dest': 'empty',
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Site': 'same-origin',
        ...(this.cookies ? { Cookie: this.cookies } : {})
      }
    })

    const data = res.data || {}
    const mails = (data.mails || []).map((m) => ({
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

    return {
      email,
      token: token,
      total: mails.length,
      mails
    }
  }

  async waitForMail(email, { timeout = 120000, interval = 5000, v = null } = {}) {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      const res = await this.inbox(email, { v })
      if (res.mails.length) return res
      await new Promise((r) => setTimeout(r, interval))
    }
    return { email, token: this.token, total: 0, mails: [] }
  }
}

;(async () => {
  const [command, ...args] = process.argv.slice(2)
  const email = args[0]

  const mail = new AksesMail()

  try {
    if (command === 'new') {
      const addr = email || mail.randomEmail()
      const session = await mail.init(addr)
      console.log(JSON.stringify(session, null, 2))
    } else if (command === 'inbox' && email) {
      console.log(JSON.stringify(await mail.inbox(email), null, 2))
    } else if (command === 'wait' && email) {
      console.log(JSON.stringify(await mail.waitForMail(email), null, 2))
    } else {
      console.log('Usage: node tempmail.js new [email] | inbox <email> | wait <email>')
    }
  } catch (err) {
    console.error('Failed:', err.response?.status || err.message)
  }
})()