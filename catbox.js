const axios = require('axios')
const FormData = require('form-data')
const fs = require('fs')
const path = require('path')

async function upload(file) {
  const form = new FormData()
  form.append('reqtype', 'fileupload')
  form.append('fileToUpload', fs.createReadStream(file), {
    filename: path.basename(file)
  })

  const { data } = await axios.post('https://catbox.moe/user/api.php', form, {
    timeout: 60000,
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
    headers: form.getHeaders()
  })

  if (!String(data).startsWith('https://')) throw new Error(data)
  return data.trim()
}

;(async () => {
  const file = process.argv[2]
  if (!file) return console.log('Usage: node catbox.js <image>')

  try {
    console.log(await upload(file))
  } catch (err) {
    console.log('Error:', err.response?.data || err.message)
  }
})()
