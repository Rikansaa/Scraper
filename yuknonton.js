const axios = require('axios')
const crypto = require('crypto')

const base = 'https://yuknonton.my.id'
const ua = 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0'

const http = axios.create({
  baseURL: base,
  timeout: 30000,
  headers: {
    'User-Agent': ua,
    'X-Device': 'd' + crypto.randomBytes(12).toString('hex'),
    Referer: `${base}/`
  }
})

async function get(path) {
  const { data } = await http.get(path)
  if (typeof data !== 'object') throw new Error(`Response is not JSON: ${path}`)
  return data
}

const list = data => Array.isArray(data) ? data : []

const slug = title => String(title || '')
  .normalize('NFKD')
  .replace(/[\u0300-\u036f'\u2019]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 70)
  .replace(/-$/, '')

function format(item, kind) {
  const type = kind === 'series'
    ? (item.series_type === 'anime' ? 'anime' : 'series')
    : (item.yt ? 'video' : item.cat === 'vplay' ? 'vplay' : 'film')

  return {
    id: Number(item.id),
    type,
    title: item.title,
    year: item.year || String(item.title).match(/\b(19|20)\d{2}\b/)?.[0] || null,
    genre: item.genre || null,
    country: item.country || null,
    poster: item.poster_url ? new URL(item.poster_url, base).href : null,
    episodes: Number(item.episode_count) || null,
    url: `${base}/${type}/${slug(item.title)}-${item.id}`
  }
}

async function alive(url) {
  try {
    const res = await axios.get(url, {
      timeout: 8000,
      validateStatus: () => true,
      headers: { 'User-Agent': ua, Referer: `${base}/` }
    })
    const text = String(res.data || '')
    if (res.status < 200 || res.status >= 400) return false
    if (/No Image Available/i.test(text)) return false
    if (/Web server is down|Error code 521|Host Error/i.test(text)) return false
    return true
  } catch {
    return false
  }
}

async function mapEpisode(ep, index) {
  const num = Number(ep.episode ?? ep.episode_number ?? ep.number ?? ep.ep ?? (index + 1))

  let servers = []
  if (typeof ep.servers === 'string') {
    try {
      const parsed = JSON.parse(ep.servers)
      if (Array.isArray(parsed)) servers = parsed
    } catch {}
  } else if (Array.isArray(ep.servers)) {
    servers = ep.servers
  }

  servers = servers.map(s => ({
    n: Number(s.n) || null,
    label: s.label || null,
    url: s.u || s.url || null
  })).filter(s => s.url)

  let chosen = null
  for (const s of servers) {
    if (await alive(s.url)) {
      chosen = s.url
      break
    }
  }
  if (!chosen) chosen = ep.video_url || ep.video || servers[0]?.url || null

  const result = {
    episode: num,
    title: ep.title || null,
    date: ep.date || ep.created_at || ep.release_date || null,
    video: chosen,
    servers
  }

  if (ep.download_url || ep.download) result.download = ep.download_url || ep.download
  return result
}

async function catalog() {
  const paths = ['/api/dramas', '/api/vip', '/api/series', '/api/anime', '/api/indonesia']
  const results = await Promise.allSettled(paths.map(get))
  if (results.every(r => r.status === 'rejected')) throw results[0].reason

  const [dramas, vip, series, anime, indonesia] = results.map(r => r.status === 'fulfilled' ? r.value : [])
  const items = new Map()
  const add = (data, kind) => list(data).forEach(item => items.set(`${kind}:${item.id}`, format(item, kind)))

  add(dramas, 'drama')
  add(vip, 'drama')
  add(indonesia.f, 'drama')
  add(series, 'series')
  add(anime, 'series')
  add(indonesia.s, 'series')

  return [...items.values()]
}

async function search(query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const items = await catalog()

  for (const path of ['/api/search', '/api/vip/search']) {
    try {
      const data = await get(`${path}?q=${encodeURIComponent(query)}`)
      for (const item of list(data).map(d => format(d, 'drama'))) {
        if (!items.some(i => i.id === item.id && !['series', 'anime'].includes(i.type))) items.push(item)
      }
    } catch (err) {
      console.error(`${path}: ${err.message}`)
    }
  }

  return items.filter(item => words.every(word => `${item.title} ${item.genre}`.toLowerCase().includes(word)))
}

async function detail(url) {
  const match = url.match(/\/(series|anime|film|video|vplay|drama)\/(?:[^/]*-)?(\d+)\/?$/)
  if (!match) throw new Error('Use a full URL, for example the url field from search')

  const [, type, id] = match
  const kind = ['series', 'anime'].includes(type) ? 'series' : 'drama'
  const data = await get(`/api/${kind === 'series' ? 'series' : 'dramas'}/${id}`)
  const item = data[kind]
  if (!item) throw new Error('Title not found')

  const result = { ...format(item, kind), synopsis: item.synopsis || null }

  const episodes = []
  for (let i = 0; i < list(data.episodes).length; i++) {
    episodes.push(await mapEpisode(data.episodes[i], i))
  }
  episodes.sort((a, b) => a.episode - b.episode)

  if (episodes.length) result.episodes = episodes
  else result.episodes = Number(item.episode_count) || null

  const firstVideo = episodes.find(e => e.video)?.video
  if (/^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//.test(firstVideo || '')) result.youtube = firstVideo

  return result
}

;(async () => {
  const [command, ...args] = process.argv.slice(2)
  const input = args.join(' ')

  try {
    if (command === 'catalog') return console.log(JSON.stringify((await catalog()).slice(0, Number(input) || 20), null, 2))
    if (command === 'search' && input) return console.log(JSON.stringify((await search(input)).slice(0, 20), null, 2))
    if (command === 'detail' && input) return console.log(JSON.stringify(await detail(input), null, 2))

    console.log('Usage: node yuknonton.js catalog [limit] | search <query> | detail <url>')
  } catch (err) {
    console.log('Error:', err.response ? `HTTP ${err.response.status}` : err.message)
  }
})()