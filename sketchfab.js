const axios = require('axios')

class Sketchfab {
  constructor() {
    this.apiUrl = 'https://api.sketchfab.com/v3'
    this.client = axios.create({
      baseURL: this.apiUrl,
      timeout: 20000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0',
        'Accept': 'application/json',
        'Accept-Language': 'en-US,en;q=0.9',
        'Origin': 'https://sketchfab.com',
        'Referer': 'https://sketchfab.com/'
      }
    })
  }

  clean(text) {
    return (text || '').replace(/\s+/g, ' ').trim()
  }

  pickThumbnail(thumbnails) {
    const images = thumbnails?.images || []
    if (!images.length) return null
    return [...images].sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url || null
  }

  mapModel(m) {
    return {
      uid: m.uid,
      name: m.name,
      url: m.viewerUrl || `https://sketchfab.com/3d-models/${m.uid}`,
      thumbnail: this.pickThumbnail(m.thumbnails),
      isDownloadable: !!m.isDownloadable,
      isAgeRestricted: !!m.isAgeRestricted,
      faceCount: m.faceCount ?? null,
      vertexCount: m.vertexCount ?? null,
      animationCount: m.animationCount ?? null,
      viewerCount: m.viewerCount ?? null,
      likeCount: m.likeCount ?? null,
      commentCount: m.commentCount ?? null,
      publishedAt: m.publishedAt || null,
      user: m.user
        ? {
            username: m.user.username,
            displayName: m.user.displayName || null,
            profileUrl: m.user.profileUrl || null
          }
        : null
    }
  }

  async search(query, { type = 'models', count = 24, cursor = null, sortBy = null, downloadable = null } = {}) {
    const params = { type, q: query, count }
    if (cursor) params.cursor = cursor
    if (sortBy) params.sort_by = sortBy
    if (downloadable) params.downloadable = true

    const { data } = await this.client.get('/search', { params })

    return {
      query,
      total: data.totalCount ?? null,
      next: data.next || null,
      results: (data.results || []).map((m) => this.mapModel(m))
    }
  }

  async detail(uid) {
    const { data } = await this.client.get(`/models/${uid}`)

    return {
      uid: data.uid,
      name: data.name,
      url: data.viewerUrl || `https://sketchfab.com/3d-models/${data.uid}`,
      description: this.clean(data.description),
      thumbnail: this.pickThumbnail(data.thumbnails),
      thumbnails: (data.thumbnails?.images || []).map((t) => ({
        width: t.width,
        height: t.height,
        url: t.url
      })),
      isDownloadable: !!data.isDownloadable,
      isAgeRestricted: !!data.isAgeRestricted,
      faceCount: data.faceCount ?? null,
      vertexCount: data.vertexCount ?? null,
      textureCount: data.textureCount ?? null,
      animationCount: data.animationCount ?? null,
      materialCount: data.materialCount ?? null,
      viewerCount: data.viewCount ?? data.viewerCount ?? null,
      likeCount: data.likeCount ?? null,
      commentCount: data.commentCount ?? null,
      publishedAt: data.publishedAt || null,
      createdAt: data.createdAt || null,
      license: data.license || null
        ? {
            label: data.license.label || null,
            slug: data.license.slug || null,
            url: data.license.url || null,
            requirements: data.license.requirements || null
          }
        : null,
      tags: (data.tags || []).map((t) => t.name || t),
      categories: (data.categories || []).map((c) => c.name || c),
      user: data.user
        ? {
            username: data.user.username,
            displayName: data.user.displayName || null,
            profileUrl: data.user.profileUrl || null,
            avatar: data.user.avatars?.images?.slice(-1)[0]?.url || data.user.avatar?.images?.slice(-1)[0]?.url || null
          }
        : null,
      embedUrl: data.embedUrl || `https://sketchfab.com/models/${data.uid}/embed`,
      viewerUrl: data.viewerUrl || null
    }
  }
}

(async () => {
  const [command, ...args] = process.argv.slice(2)
  const flags = args.filter((a) => a.startsWith('--'))
  const input = args.filter((a) => !a.startsWith('--')).join(' ')

  if (!command || !input) {
    console.log('Usage: node sketchfab.js search <query> [--count=24] [--cursor=...] [--sort=...] [--downloadable] | detail <uid|url>')
    return
  }

  const sf = new Sketchfab()

  try {
    if (command === 'search') {
      const count = Number(flags.find((f) => f.startsWith('--count='))?.split('=')[1]) || 24
      const cursor = flags.find((f) => f.startsWith('--cursor='))?.split('=')[1] || null
      const sortBy = flags.find((f) => f.startsWith('--sort='))?.split('=')[1] || null
      const downloadable = flags.includes('--downloadable')

      console.log(JSON.stringify(await sf.search(input, { count, cursor, sortBy, downloadable }), null, 2))
    } else if (command === 'detail') {
      const uid = input.match(/([0-9a-f]{32})/i)?.[1] || input
      console.log(JSON.stringify(await sf.detail(uid), null, 2))
    } else {
      console.log('Usage: node sketchfab.js search <query> [--count=24] [--cursor=...] [--sort=...] [--downloadable] | detail <uid|url>')
    }
  } catch (err) {
    console.error(err)
  }
})()