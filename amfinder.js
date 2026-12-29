const crypto = require('crypto')
const axios = require('axios')
const { createCanvas } = require('canvas')

const API = 'https://amfinder.web.id'
const CHAT = '/api/v/9c72e41f'

const sha256Hex = (input) =>
  crypto.createHash('sha256').update(input).digest('hex')

const hexToBuf = (hex) => Buffer.from(hex, 'hex')

class AmFinder {
  constructor({ debug = false } = {}) {
    this.debug = debug
    this.client = axios.create({
      baseURL: API,
      family: 4,
      timeout: 30000,
      maxRedirects: 0,
      validateStatus: () => true,
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0',
        'Accept-Language': 'en-US,en;q=0.9',
        'Accept-Encoding': 'gzip, deflate, br, zstd',
        'Alt-Used': 'amfinder.web.id',
        'Origin': API,
        'Referer': API + '/',
        'Connection': 'keep-alive',
        'Cache-Control': 'no-cache',
        'Pragma': 'no-cache'
      }
    })
    this.did = crypto.randomUUID()
    this.cookies = ''
    this.log = (...args) => { if (this.debug) console.error('[amf]', ...args) }
  }

  mergeCookies(setCookie) {
    const jar = new Map()
    for (const p of (this.cookies || '').split(';')) {
      const s = p.trim()
      if (!s) continue
      const i = s.indexOf('=')
      if (i > 0) jar.set(s.slice(0, i), s.slice(i + 1))
    }
    for (const c of [].concat(setCookie || [])) {
      const pair = String(c).split(';')[0]
      const i = pair.indexOf('=')
      if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim())
    }
    this.cookies = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
    return this.cookies
  }

  canvasHash(salt, p) {
    try {
      const s1 = (salt || '').slice(0, 6) || '3b82f6'
      const s2 = (p || '').slice(0, 6) || '10b981'
      const canvas = createCanvas(128, 48)
      const ctx = canvas.getContext('2d')
      const grad = ctx.createLinearGradient(0, 0, 128, 48)
      grad.addColorStop(0, `#${s1}`)
      grad.addColorStop(1, `#${s2}`)
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, 128, 48)
      ctx.shadowColor = 'rgba(0,0,0,0.4)'
      ctx.shadowBlur = 3
      ctx.shadowOffsetX = 2
      ctx.shadowOffsetY = 2
      ctx.font = '14px sans-serif'
      ctx.fillStyle = '#ffffff'
      ctx.fillText(`AM:${(salt || '').slice(0, 8)}:${(p || '').slice(0, 4)}`, 10, 28)
      ctx.beginPath()
      ctx.arc(100, 24, 12, 0, 2 * Math.PI)
      ctx.strokeStyle = '#fbbf24'
      ctx.lineWidth = 2
      ctx.stroke()
      const data = ctx.getImageData(0, 0, 128, 48).data
      let h = 0
      for (let i = 0; i < data.length; i += 4) {
        h = ((h << 5) - h + data[i] + data[i + 1] + data[i + 2]) | 0
      }
      return h === 0 ? 1 : h
    } catch {
      return 0
    }
  }

  buildEnv(salt, p) {
    return {
      c: this.canvasHash(salt, p),
      sw: 2144,
      sh: 1206,
      cd: 24,
      dpr: 0.8955223880597015,
      tz: 'Asia/Jakarta',
      tzo: -420,
      hc: 2,
      mtp: 0,
      w: true,
      d: true
    }
  }

  buildBsig(cid, salt, p, env) {
    let h = 32315
    const str = `${salt}:${p}:${env.tz}:${env.tzo}:${env.cd}:${env.mtp}:${env.dpr}`
    for (let i = 0; i < str.length; i++) {
      h = ((h << 5) - h + str.charCodeAt(i) * (i + 1)) | 0
      h ^= h >>> 7
    }
    const a = `v3#${p}#${cid}#${salt}#${env.c}#${env.sw}x${env.sh}#${env.tz}#${env.tzo}#${env.hc}#${env.dpr}#${env.mtp}#${h}`
    return sha256Hex(a)
  }

  buildProof(salt, p, cid, did, ts, bsig, rounds) {
    const key1 = crypto.createHmac('sha256', hexToBuf(salt)).update(`${p}:am-pow-v3`).digest()
    const key2 = key1
    let state = Buffer.from(`${p}#${cid}#${did}#${ts}#${bsig}#${salt.slice(0, 8)}`)
    for (let i = 0; i < rounds; i++) {
      state = crypto.createHmac('sha256', key2).update(state).digest()
    }
    return state.toString('hex')
  }

  async postJson(path, body) {
    const res = await this.client.post(path, body, {
      headers: {
        'Content-Type': 'application/json',
        Accept: '*/*',
        'Sec-Fetch-Dest': 'empty',
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Site': 'same-origin',
        ...(this.cookies ? { Cookie: this.cookies } : {})
      }
    })
    this.mergeCookies(res.headers['set-cookie'])
    return res
  }

  async handshake() {
    const step1 = await this.postJson(CHAT, { did: this.did })
    if (step1.status !== 200 || !step1.data?.ok) {
      throw new Error(`handshake step1 ${step1.status}: ${JSON.stringify(step1.data).slice(0, 200)}`)
    }

    const { cid, salt, p, ts, rounds } = step1.data
    const env = this.buildEnv(salt, p)
    const bsig = this.buildBsig(cid, salt, p, env)
    const proof = this.buildProof(salt, p, cid, this.did, ts, bsig, rounds)

    const step2 = await this.postJson(CHAT, {
      cid, did: this.did, ts, proof, bsig, env, score: 0, reasons: []
    })
    if (step2.status !== 200 || !step2.data?.ok || !step2.data?.token) {
      throw new Error(`handshake step2 ${step2.status}: ${JSON.stringify(step2.data).slice(0, 300)}`)
    }

    return { token: step2.data.token, exp: step2.data.exp }
  }

  parseSse(raw) {
    const events = []
    for (const block of String(raw).split(/\r?\n\r?\n/)) {
      const dataLines = []
      for (const line of block.split(/\r?\n/)) {
        if (/^data:\s*/i.test(line)) dataLines.push(line.replace(/^data:\s*/i, ''))
      }
      if (!dataLines.length) continue
      try { events.push(JSON.parse(dataLines.join('\n'))) } catch {}
    }
    return events
  }

  normalizeSearchItem(v) {
    const rawUrl = v.videoUrl || v.url || null;
    const idMatch = rawUrl ? rawUrl.match(/\/video\/(\d+)/) : null;
    const authorMatch = rawUrl ? rawUrl.match(/\/@([^/?#]+)/) : null;
    const item = {
      videoId: v.videoId || v.id || (idMatch ? idMatch[1] : null),
      videoUrl: rawUrl,
      cover: v.cover || v.thumbnail || null,
      title: v.title || v.desc || null,
      author: v.author || v.uniqueId || (authorMatch ? authorMatch[1] : null),
      description: v.description || null,
      stats: v.stats || null
    };
    return Object.fromEntries(
      Object.entries(item).filter(([, val]) => val !== null && val !== undefined)
    );
  }

  async search(q, { token = null, timeout = 45000 } = {}) {
    const t = token || (await this.handshake()).token;
    this.log("search token:", t.slice(0, 24) + "...");

    const res = await this.client.get("/api/search", {
      params: { q, t },
      timeout,
      responseType: "text",
      headers: {
        Accept: "*/*",
        "Sec-Fetch-Dest": "empty",
        "Sec-Fetch-Mode": "cors",
        "Sec-Fetch-Site": "same-origin",
        ...(this.cookies ? { Cookie: this.cookies } : {})
      }
    });
    this.mergeCookies(res.headers["set-cookie"]);
    this.log("search status:", res.status, "len:", String(res.data || "").length);

    if (res.status !== 200) {
      throw new Error("search " + res.status + ": " + String(res.data).slice(0, 300));
    }

    const ct = res.headers["content-type"] || "";
    let data;
    if (/event-stream/i.test(ct)) {
      const events = this.parseSse(res.data);
      data = events.find((e) => e && (e.results || e.videos || e.items)) || events[events.length - 1] || null;
    } else {
      try { data = JSON.parse(String(res.data)); } catch { data = null; }
    }

    if (data === null) throw new Error("search: no payload");
    if (data.ok === false) throw new Error("search failed: " + (data.error || JSON.stringify(data).slice(0, 200)));

    const list = data.results || data.videos || data.items || [];
    return list.map((v) => this.normalizeSearchItem(v));
  }

  async find(url, { token = null, timeout = 45000 } = {}) {
    const t = token || (await this.handshake()).token

    const res = await this.client.get('/api/find', {
      params: { url, t },
      timeout,
      responseType: 'text',
      headers: {
        Accept: 'text/event-stream',
        'Sec-Fetch-Dest': 'empty',
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Site': 'same-origin',
        ...(this.cookies ? { Cookie: this.cookies } : {})
      }
    })

    this.mergeCookies(res.headers['set-cookie'])

    if (res.status !== 200) {
      throw new Error(`find ${res.status}: ${String(res.data).slice(0, 300)}`)
    }

    const events = this.parseSse(res.data)
    const final = events.find((e) => e && (e.found !== undefined || e.presetLinks)) || events[events.length - 1] || null
    if (!final) throw new Error('No SSE payload received')
    return final
  }
}

;(async () => {
  const args = process.argv.slice(2)
  const debug = args.includes('--debug')
  const filtered = args.filter((a) => a !== '--debug')
  const [cmd, ...rest] = filtered
  const input = rest.join(" ")

  if ((cmd !== "find" && cmd !== "search") || input.length === 0) {
    console.log("Usage: node amfinder.js find \"<tiktok-url>\" [--debug]\n       node amfinder.js search \"<keyword>\" [--debug]")
    return
  }

  const am = new AmFinder({ debug })

  try {
    const result = cmd === "find" ? await am.find(input) : await am.search(input)
    console.log(JSON.stringify(result, null, 2))
  } catch (err) {
    console.error(err)
    if (err.response && err.response.data) console.error(String(err.response.data).slice(0, 500))
    process.exitCode = 1
  }
})()
[rizki@archlinux Scraper]$ node amfinder.js find "https://www.tiktok.com/@hanzfxvr/video/7663435098267700501" --debug
{
  "ok": true,
  "found": true,
  "author": "@hanzfxvr",
  "videoUrl": "https://www.tiktok.com/@hanzfxvr/video/7663435098267700501",
  "presetLinks": [
    {
      "type": "5mb",
      "url": "https://alightcreative.com/am/share/u/gJhIxM4eiKUo9TbGt0JukMbGGmS2/p/JQXlfFDwpP-70281929e04157b2",
      "title": "Astaga Bercanda || Hanzxdr preset",
      "thumb": "https://firebasestorage.googleapis.com/v0/b/alight-creative.appspot.com/o/share%2Fu%2FgJhIxM4eiKUo9TbGt0JukMbGGmS2%2Fp%2FJQXlfFDwpP-70281929e04157b2%2Fthumb-small.jpg?alt=media&token=519274a7-03d7-416b-882e-397a2430cc2d",
      "thumbs": [
        "https://firebasestorage.googleapis.com/v0/b/alight-creative.appspot.com/o/share%2Fu%2FgJhIxM4eiKUo9TbGt0JukMbGGmS2%2Fp%2FJQXlfFDwpP-70281929e04157b2%2Fthumb-small.jpg?alt=media&token=519274a7-03d7-416b-882e-397a2430cc2d",
        "https://firebasestorage.googleapis.com/v0/b/alight-creative.appspot.com/o/share%2Fu%2FgJhIxM4eiKUo9TbGt0JukMbGGmS2%2Fp%2FJQXlfFDwpP-70281929e04157b2%2Fthumb-med.jpg?alt=media&token=8698208c-ac70-4adb-b4fe-dcb48ee66c85",
        "https://firebasestorage.googleapis.com/v0/b/alight-creative.appspot.com/o/share%2Fu%2FgJhIxM4eiKUo9TbGt0JukMbGGmS2%2Fp%2FJQXlfFDwpP-70281929e04157b2%2Fthumb-tiny.jpg?alt=media&token=9705ddd7-d994-4eac-9053-3b0001a53440"
      ],
      "source": "comment",
      "detail": "@nuraniki5",
      "verified": true
    }
  ],
  "context": {
    "level": "core",
    "matched": [
      "presetalightmotion",
      "presetam",
      "alightmotion",
      "ampreset",
      "preset",
      "5mb",
      "dibawah5mb",
      "bawah5mb"
    ]
  },
  "input": "https://www.tiktok.com/@hanzfxvr/video/7663435098267700501",
  "videoId": "7663435098267700501",
  "video": {
    "id": "7663435098267700501",
    "url": "https://www.tiktok.com/@hanzfxvr/video/7663435098267700501",
    "description": "Preset Am || Preset Alight Motion dibawah 5mb || lagu Astaga Bercanda || preset Am jj soft spoken || preset Am terbaru 2026 || JJ AM kece  #Preset #Am #presetalightmotion #dibawah5mb #lagu #astagabercanda #presetam #jjsoftspoken #preset #am #terbaru2026 #jjAm #kece #fyp #foryoupage #masukberanda #lewatberanda #foryou",
    "createTime": 1784282535,
    "stats": {
      "views": 741411,
      "likes": 13579,
      "comments": 186,
      "shares": 1947
    },
    "cover": "https://p19-common-sign.tiktokcdn-us.com/tos-alisg-p-0037/oAbDA1UQzUcDIE8fAZoVffEJFEArCAsnkUuZAI~tplv-tiktokx-cropcenter-q:300:400:q70.jpeg?dr=8596&refresh_token=v3_a34e83ff&x-expires=1798542000&x-signature=S3AWFYf6cJ%2FDes%2FSnFbpvcuf8RQ%3D&t=bacd0480&ps=933b5bde&shp=d05b14bd&shcp=1d1a97fc&idc=useast5&biz_tag=tt_video&s=AWEME_DETAIL&sc=cover",
    "playUrl": "https://v16m.tiktokcdn-us.com/abeea3f40028eb1bdc294d55eb733406/6b32961b/video/tos/alisg/tos-alisg-ve-0068c800-sg/oQLY2FLpZApHG0PAIqMfFWeFQUneRehEJ7gAgG/?a=1233&bti=OUBzOTg7QGo6OjZAL3AjLTAzYCMxNDNg&&bt=477&ft=nF.Th0sq17TvjSDXYSxRBAeHb6~OdxoRpsnzXtG&mime_type=video_mp4&rc=N2U3OGRmOzs3ZDc8Ozs2O0BpM3c0ZnQ5cjR5PDMzODgzNEAvYDIzMTFiXzExMDYwLV5eYSMxMG1rMmRzamBhLS1kLzFzcw%3D%3D&vvpl=1&l=2026122811015844CA60C0A7186753207F&btag=e070b8000",
    "playUrlNoWm": "https://v16m.tiktokcdn-us.com/abeea3f40028eb1bdc294d55eb733406/6b32961b/video/tos/alisg/tos-alisg-ve-0068c800-sg/oQLY2FLpZApHG0PAIqMfFWeFQUneRehEJ7gAgG/?a=1233&bti=OUBzOTg7QGo6OjZAL3AjLTAzYCMxNDNg&&bt=477&ft=nF.Th0sq17TvjSDXYSxRBAeHb6~OdxoRpsnzXtG&mime_type=video_mp4&rc=N2U3OGRmOzs3ZDc8Ozs2O0BpM3c0ZnQ5cjR5PDMzODgzNEAvYDIzMTFiXzExMDYwLV5eYSMxMG1rMmRzamBhLS1kLzFzcw%3D%3D&vvpl=1&l=2026122811015844CA60C0A7186753207F&btag=e070b8000",
    "music": {
      "id": "7663435154886019860",
      "title": "original sound - hanzfxvr",
      "author": "𝟐𝟏𝟎 Hanz`𝐈𝐍𝐃",
      "original": true,
      "cover": "https://p19-common-sign.tiktokcdn-us.com/tos-alisg-avt-0068/b8da6d062d5cd3e484a2e52c87a6fa3b~tplv-tiktokx-cropcenter-q:1080:1080:q70.jpeg?dr=8837&refresh_token=v3_55faac9e&x-expires=1798542000&x-signature=oSi2mB%2B5dCvHAvNAPVe0i7XsQJU%3D&t=223449c4&ps=87d6e48a&shp=d05b14bd&shcp=1d1a97fc&idc=useast5&sc=avatar&s=AWEME_DETAIL",
      "playUrl": "https://v16-ies-music.tiktokcdn-us.com/0f31ad0afee6ccbc1a728d3dee7e0aa6/6b3b7c50/video/tos/alisg/tos-alisg-v-27dcd7/okYGpZKetATfQF4hTutG63dJIKAaz1mQyAeLmf/?a=583965&bti=OUBzOTg7QGo6OjZAL3AjLTAzYCMxNDNg&&bt=125&ft=nk.4i0sq17TvjSDXYSxRBAeHb6~OdxoRpsnzXtG&mime_type=audio_mpeg&rc=NGhpZjc4NzU5ZDRmNTY8Z0BpM3Q0aHk5cmR5PDMzODU8NEAxMTViYWMuXmMxNC80NV8xYSNyazU1MmRjb2BhLS1kMS1zcw%3D%3D&vvpl=1&l=2026122811015844CA60C0A7186753207F&btag=e070b8000&shp=d05b14bd&shcp=-"
    }
  },
  "authorDetail": {
    "uniqueId": "hanzfxvr",
    "nickname": "𝟐𝟏𝟎 Hanz`𝐈𝐍𝐃",
    "bio": "",
    "avatar": "https://p19-common-sign.tiktokcdn-us.com/tos-alisg-avt-0068/b8da6d062d5cd3e484a2e52c87a6fa3b~tplv-tiktokx-cropcenter-q:300:300:q70.jpeg?dr=8834&refresh_token=v3_46e7c10f&x-expires=1798542000&x-signature=JEMMpi%2BkZS9pY7NsrJESrMpG0Ro%3D&t=223449c4&ps=87d6e48a&shp=d05b14bd&shcp=1d1a97fc&idc=useast5&sc=avatar&s=AWEME_DETAIL"
  },
  "otherLinks": [
    {
      "url": "https://whatsapp.com/channel/0029Vb8XNutI7BeF83UIDp3H",
      "source": "comment",
      "detail": "@nuraniki5"
    }
  ],
  "scanned": {
    "description": true,
    "bio": false,
    "bioLinkPage": false,
    "comments": 117,
    "replies": 0
  }
}
[rizki@archlinux Scraper]$ 