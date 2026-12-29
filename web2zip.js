const axios = require('axios');
const fs = require('fs');

const API_COPY = 'https://copier.saveweb2zip.com/api/copySite';
const API_DOWNLOAD = 'https://copier.saveweb2zip.com/api/downloadArchive/';

const commonHeaders = {
  'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0',
  'Accept': '*/*',
  'Accept-Language': 'en-US,en;q=0.9',
  'Accept-Encoding': 'gzip, deflate, br, zstd',
  'Cache-Control': 'no-cache',
  'Pragma': 'no-cache',
  'Origin': 'https://saveweb2zip.com',
  'Referer': 'https://saveweb2zip.com/',
  'Connection': 'keep-alive',
  'Sec-Fetch-Dest': 'empty',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Site': 'same-site'
};

const downloadHeaders = {
  ...commonHeaders,
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'same-site',
  'Sec-Fetch-User': '?1',
  'Upgrade-Insecure-Requests': '1'
};

function buildBody(targetUrl) {
  return {
    url: targetUrl,
    renameAssets: false,
    saveStructure: true,
    alternativeAlgorithm: false,
    mobileVersion: true
  };
}

function getFilename(headers, md5) {
  const cd = headers['content-disposition'] || '';
  const match = cd.match(/filename="?([^";]+)"?/);
  return match ? match[1] : `${md5}.zip`;
}

async function copySite(targetUrl) {
  const body = buildBody(targetUrl);
  const res = await axios.post(API_COPY, body, {
    headers: {
      ...commonHeaders,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(JSON.stringify(body))
    }
  });
  return res.data;
}

async function downloadArchive(md5) {
  const res = await axios.get(API_DOWNLOAD + md5, {
    responseType: 'arraybuffer',
    headers: downloadHeaders
  });
  return res;
}

function saveZip(headers, data, md5) {
  const filename = getFilename(headers, md5);
  fs.writeFileSync(filename, Buffer.from(data));
  return filename;
}

async function main(targetUrl) {
  const result = await copySite(targetUrl);
  console.log('md5', result.md5);
  console.log('files', result.copiedFilesAmount);
  const zip = await downloadArchive(result.md5);
  const filename = saveZip(zip.headers, zip.data, result.md5);
  console.log('saved', filename, zip.data.byteLength);
}

(async () => {
  const targetUrl = process.argv[2];
  if (!targetUrl) {
    console.log('usage: node web2zip <url>');
    return;
  }
  await main(targetUrl);
})();
