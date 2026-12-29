const puppeteer = require('puppeteer')
const fs = require('fs')
const path = require('path')

async function classify(input) {
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  })

  try {
    const page = await browser.newPage()
    await page.goto('https://nsfwjs.com', { waitUntil: 'networkidle2', timeout: 60000 })

    await page.waitForFunction(
      () => document.body.innerText.includes('Drag and drop') && document.querySelector('input[type=file]'),
      { timeout: 90000 }
    )

    const inputEl = await page.$('input[type=file]')
    if (!inputEl) throw new Error('file input not found')

    if (/^https?:\/\//i.test(input)) {
      const buf = Buffer.from(await (await require('axios').get(input, { responseType: 'arraybuffer' })).data)
      await inputEl.uploadFile({ name: path.basename(new URL(input).pathname) || 'image.jpg', mimeType: 'image/jpeg', buffer: buf })
    } else {
      const file = path.resolve(input)
      if (!fs.existsSync(file)) throw new Error(`file not found: ${file}`)
      await inputEl.uploadFile(file)
    }

    await page.waitForFunction(
      () => /Identified as (Drawing|Neutral|Porn|Hentai|Sexy)/i.test(document.body.innerText),
      { timeout: 60000 }
    )

    const result = await page.evaluate(() => {
      const out = []
      const table = document.querySelector('table')
      if (table) {
        const headers = [...table.querySelectorAll('th')].map((e) => e.textContent.trim())
        const values = [...table.querySelectorAll('td')].map((e) => e.textContent.trim())
        headers.forEach((name, i) => {
          const v = parseFloat(values[i])
          if (name && !isNaN(v)) out.push({ className: name, probability: v / 100 })
        })
      }
      const m = document.body.innerText.match(/Identified as ([A-Za-z]+)/i)
      return { predictions: out, label: m ? m[1] : null }
    })

    result.predictions.sort((a, b) => b.probability - a.probability)
    return result
  } finally {
    await browser.close()
  }
}

(async () => {
  const input = process.argv[2]
  if (!input) return console.log('Usage: node nsfw.js <image-file-or-url>')

  try {
    console.log(JSON.stringify(await classify(input), null, 2))
  } catch (err) {
    console.error(err)
    process.exitCode = 1
  }
})()

