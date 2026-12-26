const axios = require('axios')

const client = axios.create({
  baseURL: 'https://www.youtube.com',
  timeout: 20000,
  headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'Accept-Encoding': 'gzip, deflate, br',
    'Cache-Control': 'no-cache',
    'Pragma': 'no-cache',
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'none',
    'Sec-Fetch-User': '?1',
    'Upgrade-Insecure-Requests': '1',
    'Referer': 'https://www.youtube.com/',
    'Origin': 'https://www.youtube.com'
  }
})

const getVideoId = (input) =>
  input.match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})/)?.[1] ||
  input.match(/^[\w-]{11}$/)?.[0] ||
  null

const hashtagsFromDescription = (desc) => {
  const tags = (desc || '').match(/#[\p{L}\p{N}_-]+/gu) || []
  return [...new Set(tags.map((t) => t.replace(/^#/, '').toLowerCase()))]
}

const standardThumbnails = (id) => [
  { size: '120x90', url: `https://i.ytimg.com/vi/${id}/default.jpg` },
  { size: '320x180', url: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` },
  { size: '480x360', url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` },
  { size: '640x480', url: `https://i.ytimg.com/vi/${id}/sddefault.jpg` },
  { size: '1280x720', url: `https://i.ytimg.com/vi/${id}/maxresdefault.jpg` }
]

const extractPlayerResponse = (html) => {
  const patterns = [
    /ytInitialPlayerResponse\s*=\s*(\{.+?\})\s*;\s*(?:var\s|<\/script>)/s,
    /"ytInitialPlayerResponse"\s*:\s*(\{.+?\})\s*,\s*"ytInitialData"/s,
    /ytInitialPlayerResponse\s*=\s*(\{.+?\});/s
  ]

  for (const re of patterns) {
    const m = html.match(re)
    if (!m) continue
    try {
      return JSON.parse(m[1])
    } catch {}
  }

  return null
}

const youtubeInfo = async (input) => {
  const id = getVideoId(input)
  if (!id) throw new Error('invalid youtube url')

  const { data } = await client.get('/watch', {
    params: {
      v: id,
      hl: 'en',
      gl: 'US',
      has_verified: 1
    }
  })

  const player = extractPlayerResponse(data)
  if (!player) throw new Error('video data not found (ytInitialPlayerResponse)')

  const video = player.videoDetails
  if (!video) throw new Error(player.playabilityStatus?.reason || 'video not available')

  const extra = player.microformat?.playerMicroformatRenderer || {}
  const description = video.shortDescription || ''

  const tags =
    video.keywords && video.keywords.length
      ? video.keywords
      : hashtagsFromDescription(description)

  const playerThumbs = (video.thumbnail?.thumbnails || []).map(({ width, height, url }) => ({
    size: `${width}x${height}`,
    url
  }))

  const seen = new Set(playerThumbs.map((t) => t.url))
  const thumbs = [
    ...standardThumbnails(id).filter((t) => !seen.has(t.url)),
    ...playerThumbs
  ]

  return {
    title: video.title,
    url: `https://youtube.com/watch?v=${id}`,
    uploadedAt: extra.publishDate || null,
    category: extra.category || null,
    durationSeconds: Number(video.lengthSeconds),
    views: video.viewCount || null,
    likes: extra.likeCount || null,
    description,
    tags,
    channel: {
      name: video.author,
      url: `https://youtube.com/channel/${video.channelId}`
    },
    thumbnails: thumbs
  }
}

(async () => {
  const input = process.argv[2]
  if (!input) return console.log('Usage: node ytinfo.js "<url>"')

  try {
    console.log(JSON.stringify(await youtubeInfo(input), null, 2))
  } catch (err) {
    console.error(err)
  }
})()