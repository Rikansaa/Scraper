const axios = require('axios')
const cheerio = require('cheerio')

const base = 'https://www.pinterest.com'
const api = axios.create({
  baseURL: base,
  timeout: 20000,
  headers: {
    'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0',
    'Accept': 'application/json, text/javascript, */*, q=0.01',
    'Accept-Language': 'en-US,en;q=0.9',
    'Accept-Encoding': 'gzip, deflate, br',
    'Referer': `${base}/`,
    'Origin': base,
    'Sec-Fetch-Dest': 'empty',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Site': 'same-origin',
    'Priority': 'u=0',
    'screen-dpr': '1',
    'x-app-version': '9173c77',
    'x-pinterest-accept-early-head': '1',
    'x-pinterest-appstate': 'background',
    'X-Requested-With': 'XMLHttpRequest'
  }
})

function getVideo(pin) {
  let lists = [pin.videos?.video_list]

  for (const page of pin.story_pin_data?.pages || []) {
    for (const block of page.blocks || []) {
      lists.push(block.video?.video_list)
    }
  }

  const mp4 = lists
    .filter(Boolean)
    .flatMap(Object.values)
    .filter(v => v.url?.endsWith('.mp4'))
    .sort((a, b) => b.width - a.width)

  return mp4[0]?.url
}

function format(pin) {
  const alt = pin.auto_alt_text || pin.seo_alt_text
  const desc = pin.description?.trim() || alt
  const user = pin.pinner?.username

  return {
    title: pin.grid_title || pin.title || desc?.slice(0, 80) || pin.board?.name || `Pin by ${user}`,
    description: desc,
    url: `${base}/pin/${pin.id}/`,
    image: pin.images.orig.url,
    video: getVideo(pin),
    width: pin.images.orig.width,
    height: pin.images.orig.height,
    uploader: user,
    uploaderName: pin.pinner?.full_name,
    board: pin.board?.name,
    saves: pin.aggregated_pin_data?.aggregated_stats?.saves ?? pin.repin_count,
    source: pin.link,
    color: pin.dominant_color,
    createdAt: pin.created_at
  }
}

async function search(query, scope = 'pins') {
  const sourceUrl = `/search/${scope}/?q=${encodeURIComponent(query)}`

  const { data } = await api.get('/resource/BaseSearchResource/get/', {
    params: {
      source_url: sourceUrl,
      data: JSON.stringify({ options: { query, scope, page_size: 20 }, context: {} })
    },
    headers: {
      'X-Pinterest-PWS-Handler': 'www/search/[scope].js',
      'X-Pinterest-Source-Url': sourceUrl
    }
  })

  const results = data.resource_response?.data?.results || []
  const pins = results.filter(p => p.images?.orig).map(format)

  return scope === 'videos' ? pins.filter(p => p.video) : pins
}

const pageHeaders = {
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate'
}

async function feed(path) {
  const { data } = await api.get(path, { headers: pageHeaders })
  const $ = cheerio.load(data, { xmlMode: true })

  return $('item').toArray().map(el => {
    const item = $(el)
    const desc = cheerio.load(item.find('description').text())

    return {
      title: item.find('title').text().trim() || undefined,
      url: item.find('link').text(),
      image: desc('img').attr('src'),
      description: desc.text().trim() || undefined,
      date: item.find('pubDate').text()
    }
  })
}

async function detail(url) {
  const { data } = await api.get(url, { headers: pageHeaders })
  const $ = cheerio.load(data)
  const og = name => $(`meta[property="og:${name}"]`).attr('content')
  const mp4 = data.match(/https:\/\/v\d*\.pinimg\.com\/videos\/[^"\\]+?\.mp4/)

  return {
    title: og('title'),
    description: og('description'),
    url,
    image: og('image'),
    video: og('video') || mp4?.[0]
  }
}

(async () => {
  const [cmd, ...args] = process.argv.slice(2)
  const text = args.join(' ')

  const commands = {
    search: () => search(text),
    video: () => search(text, 'videos'),
    user: () => feed(`/${args[0]}/feed.rss`),
    board: () => feed(`/${args[0]}/${args[1]}.rss`),
    pin: () => detail(args[0])
  }

  if (!commands[cmd] || !text) {
    return console.log('Usage: node pinterest.js <search|video|user|board|pin> <input>')
  }

  try {
    console.log(JSON.stringify(await commands[cmd](), (k, v) => v ?? undefined, 2))
  } catch (err) {
    console.log(err)
  }
})()

