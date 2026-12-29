const axios = require('axios');

(async () => {
  const ytUrl = process.argv[2];
  if (!ytUrl) {
    console.log('usage: node ytmp <url>');
    process.exit(1);
  }

  const match = ytUrl.match(/(?:v=|youtu\.be\/|shorts\/)([A-Za-z0-9_-]{11})/);
  if (!match) {
    console.log('invalid url');
    process.exit(1);
  }
  const videoId = match[1];

  const client = axios.create({
    headers: {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9'
    }
  });

  const page = await client.get(`https://apisyu.com/single/mp3/${videoId}?audio=320`);
  const html = page.data;

  const links = html.match(/https?:\/\/[^\s"'<>]+\.(?:mp3|m4a)[^\s"'<>]*/g) || [];
  const dataAttrs = html.match(/data-(?:url|src|href)=["']([^"']+)["']/g) || [];

  if (links.length) {
    console.log(links[0]);
  } else if (dataAttrs.length) {
    console.log(dataAttrs[0]);
  } else {
    console.log('no direct link found');
    console.log('status:', page.status);
    console.log('length:', html.length);
  }
})();