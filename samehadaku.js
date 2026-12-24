const axios = require('axios')
const cheerio = require('cheerio')

const BASE_URL = 'https://samehadaku.casa'

const client = axios.create({
  baseURL: BASE_URL,
  timeout: 20000,
  headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
    'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8'
  }
})

const clean = (text) => text.replace(/\s+/g, ' ').trim()

const load = async (url, params) => {
  const { data } = await client.get(url, { params })
  return cheerio.load(data)
}

const parseCards = ($, selector) =>
  $(selector)
    .map((_, el) => {
      const item = $(el)
      const link = item.find('a').first()
      return {
        title: clean(item.find('.entry-title, .title, h2').first().text()) || link.attr('title'),
        url: link.attr('href'),
        thumbnail: item.find('img').first().attr('src') || null,
        type: clean(item.find('.type').first().text()) || null,
        score: clean(item.find('.score').first().text()) || null
      }
    })
    .get()
    .filter((item) => item.title && item.url)

const latest = async (page = 1) => {
  const $ = await load(page > 1 ? `/anime-terbaru/page/${page}/` : '/anime-terbaru/')
  return parseCards($, '.post-show ul li').map(({ title, url, thumbnail }) => {
    const item = $('.post-show ul li').filter((_, el) => $(el).find('a').first().attr('href') === url)
    const released = item
      .find('span')
      .filter((_, el) => /released/i.test($(el).text()))
      .first()
      .text()
    return {
      title,
      url,
      thumbnail,
      episode: url.match(/-episode-(\d+)/)?.[1] || null,
      released: clean(released.replace(/released\s*on\s*:?/i, '')) || null
    }
  })
}

const search = async (query) => {
  const $ = await load('/', { s: query })
  return parseCards($, '.animepost')
}

const findEpisodeUrl = async (url) => {
  if (!url.includes('/anime/')) return url
  const slug = new URL(url, BASE_URL).pathname.split('/').filter(Boolean).pop()
  const $ = await load(url)
  const link = $(`a[href*="/${slug}-episode-"]`).first().attr('href')
  if (!link) throw new Error(`Episode link not found at ${url}`)
  return link
}

const parseServers = ($) =>
  $('#server .east_player_option')
    .map((_, el) => {
      const item = $(el)
      const embedHtml = item.attr('data-embed') || ''
      const iframeSrc = embedHtml.match(/src="([^"]+)"/)?.[1] || null
      return {
        name: clean(item.find('span').text()),
        embed: iframeSrc,
        post: item.attr('data-post') || null,
        nume: item.attr('data-nume') || null,
        type: item.attr('data-type') || null
      }
    })
    .get()
    .filter((s) => s.name)

const parseDownloads = ($) =>
  $('.download-eps')
    .map((_, el) => {
      const box = $(el)
      const format = clean(box.find('p b').first().text()) || null
      const resolutions = box
        .find('ul > li')
        .map((_, li) => {
          const item = $(li)
          const quality = clean(item.find('strong').first().text())
          const links = item
            .find('.download-eps-links span')
            .map((_, span) => {
              const s = $(span)
              const a = s.find('a')
              if (!a.length) {
                const text = clean(s.text())
                return text ? { provider: text, url: null, disabled: true } : null
              }
              return {
                provider: clean(a.text()),
                url: a.attr('href') || null,
                disabled: false
              }
            })
            .get()
            .filter(Boolean)
          return { quality, links }
        })
        .get()
      return { format, resolutions }
    })
    .get()
    .filter((d) => d.format && d.resolutions.length)

const detail = async (url) => {
  const episodeUrl = await findEpisodeUrl(url)
  const $ = await load(episodeUrl)
  const card = $('h2[itemprop="partOfSeries"]').closest('.card')
  if (!card.length) throw new Error(`Anime info not found at ${url}`)

  return {
    title: clean($('#breadcrumbs a[href*="/anime/"]').first().text()),
    url: $('.naveps .nvsc a').attr('href') || null,
    episodeUrl,
    thumbnail: card.find('img').first().attr('src') || null,
    synopsis: clean(card.find('.entry-content-single').first().text()),
    genres: card.find('a[rel="tag"]').map((_, el) => clean($(el).text())).get(),
    servers: parseServers($),
    downloads: parseDownloads($),
    episodes: $('.lstepsiode ul li')
      .map((_, el) => {
        const link = $(el).find('.lchx a')
        return {
          title: clean(link.text()),
          url: link.attr('href'),
          date: clean($(el).find('.date').text())
        }
      })
      .get()
  }
}

(async () => {
  const [command, ...args] = process.argv.slice(2)
  const input = args.join(' ')

  try {
    if (command === 'latest') {
      console.log(JSON.stringify(await latest(Number(input) || 1), null, 2))
    } else if (command === 'search' && input) {
      console.log(JSON.stringify(await search(input), null, 2))
    } else if (command === 'detail' && input) {
      console.log(JSON.stringify(await detail(input), null, 2))
    } else {
      console.log('Usage: node samehadaku.js latest [page] | search <query> | detail <url>')
    }
  } catch (error) {
    console.error(error.response?.status || error.message)
  }
})()