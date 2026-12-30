const axios = require('axios');
const cheerio = require('cheerio');

const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'Referer': 'https://reanime.cz/'
};

async function searchAnime(query) {
    try {
        const url = `https://reanime.cz/search?&q=${encodeURIComponent(query)}`;
        const response = await axios.get(url, { headers });
        const $ = cheerio.load(response.data);
        const results = [];

        $('a[href^="/anime/"]').each((_, element) => {
            const el = $(element);
            const href = el.attr('href');
            if (!href) return;

            const slug = href.replace('/anime/', '');
            const title = el.find('h3[data-anime-title]').text().trim() || el.find('h3').first().text().trim();
            const image = el.find('img').attr('src') || '';
            const ratingScore = el.find('[data-slot="badge"]').first().find('.tabular-nums').text().trim() || null;
            const ageRating = el.find('[data-slot="badge"]').first().find('.uppercase').text().trim() || null;

            const sub = el.find('[title="Subbed Episodes"] .tabular-nums').text().trim() || null;
            const dub = el.find('[title="Dubbed Episodes"] .tabular-nums').text().trim() || null;
            const total = el.find('[title="Total Episodes"] .tabular-nums').text().trim() || null;

            const metaText = el.find('p').first().text().trim();
            const metaParts = metaText.split('·').map(item => item.trim());
            const type = metaParts[0] || null;
            const duration = metaParts[1] || null;

            if (title && slug) {
                results.push({
                    title,
                    slug,
                    link: `https://reanime.cz${href}`,
                    thumbnail: image,
                    type,
                    duration,
                    rating: {
                        score: ratingScore,
                        age: ageRating
                    },
                    episodes: {
                        subbed: sub,
                        dubbed: dub,
                        total: total
                    }
                });
            }
        });

        return results;
    } catch (error) {
        throw new Error(`Error searching anime: ${error.message}`);
    }
}

async function getAvailableServers(slug, ep) {
    const watchUrl = `https://reanime.cz/watch/${slug}?ep=${ep}`;
    const defaultServers = ['HD-1', 'HD-2'];
    try {
        const response = await axios.get(watchUrl, { headers, timeout: 5000 });
        const html = response.data;
        const $ = cheerio.load(html);

        const foundServers = [];
        $('[data-server], .server-btn, button[class*="server"]').each((_, el) => {
            const name = $(el).attr('data-server') || $(el).text().trim();
            if (name && !foundServers.includes(name) && name.length <= 15) {
                foundServers.push(name);
            }
        });

        const serverMatches = html.matchAll(/["'](HD-[1-9]|Server\s*[1-9]|Vidstream|Streamwish|Megaf)[\s\S]*?["']/gi);
        for (const m of serverMatches) {
            const sName = m[1].replace(/["']/g, '').trim();
            if (sName && !foundServers.includes(sName)) {
                foundServers.push(sName);
            }
        }

        return foundServers.length > 0 ? foundServers : defaultServers;
    } catch (e) {
        return defaultServers;
    }
}

async function getAnimeDetail(targetUrl) {
    try {
        let animeUrl = targetUrl;
        let slug = '';

        if (targetUrl.includes('/watch/')) {
            slug = targetUrl.split('/watch/')[1].split('?')[0];
            animeUrl = `https://reanime.cz/anime/${slug}`;
        } else if (targetUrl.includes('/anime/')) {
            slug = targetUrl.split('/anime/')[1].split('?')[0];
            animeUrl = targetUrl;
        } else {
            slug = targetUrl;
            animeUrl = `https://reanime.cz/anime/${slug}`;
        }

        const response = await axios.get(animeUrl, { headers });
        const html = response.data;
        const $ = cheerio.load(html);

        const pageTitle = $('title').text().trim();
        const ogTitle = $('meta[property="og:title"]').attr('content') || '';
        const title = ogTitle.split('|')[0].trim() || pageTitle.split('|')[0].trim();
        const description = $('meta[name="description"]').attr('content') || $('meta[property="og:description"]').attr('content') || '';
        const image = $('meta[property="og:image"]').attr('content') || '';

        const genres = [];
        $('a[href*="/genre/"], a[href*="genre="]').each((_, el) => {
            const genre = $(el).text().trim();
            if (genre && !genres.includes(genre)) {
                genres.push(genre);
            }
        });

        let totalEpisodes = 0;
        const epRegexInDesc = description.match(/with\s+(\d+)\s+episodes/i);
        if (epRegexInDesc) {
            totalEpisodes = parseInt(epRegexInDesc[1], 10);
        }

        if (!totalEpisodes) {
            const totalMatch = html.match(/["']?episodes["']?\s*:\s*(\d+)/);
            if (totalMatch) {
                totalEpisodes = parseInt(totalMatch[1], 10);
            }
        }

        let subbedCount = 0;
        let dubbedCount = 0;
        const subMatch = html.match(/subbed:\s*(\d+)/);
        const dubMatch = html.match(/dubbed:\s*(\d+)/);
        if (subMatch) subbedCount = parseInt(subMatch[1], 10);
        if (dubMatch) dubbedCount = parseInt(dubMatch[1], 10);

        const episodeNumbers = [];
        const descMatch = html.match(/descs:\s*\{([^}]+)\}/);
        if (descMatch && descMatch[1]) {
            const epNums = descMatch[1].match(/"(\d+)":/g);
            if (epNums) {
                epNums.forEach(ep => {
                    const epNum = parseInt(ep.replace(/"|:/g, ''), 10);
                    if (!episodeNumbers.includes(epNum)) {
                        episodeNumbers.push(epNum);
                    }
                });
            }
        }

        if (episodeNumbers.length === 0) {
            const count = totalEpisodes > 0 ? totalEpisodes : 1;
            for (let i = 1; i <= count; i++) {
                episodeNumbers.push(i);
            }
        }

        episodeNumbers.sort((a, b) => a - b);

        const serverList = await getAvailableServers(slug, episodeNumbers[0] || 1);

        const episodes = episodeNumbers.map(ep => {
            const baseWatchUrl = `https://reanime.cz/watch/${slug}?ep=${ep}`;
            const serverUrls = [];

            const languages = [];
            if (subbedCount > 0 && ep <= subbedCount) languages.push('sub');
            if (dubbedCount > 0 && ep <= dubbedCount) languages.push('dub');
            if (languages.length === 0) {
                languages.push('sub');
                if (dubbedCount > 0) languages.push('dub');
            }

            languages.forEach(lang => {
                serverList.forEach(server => {
                    serverUrls.push({
                        server: server,
                        lang: lang,
                        url: `${baseWatchUrl}&lang=${lang}&server=${server}`
                    });
                });
            });

            return {
                episode: ep,
                watch_url: baseWatchUrl,
                servers: serverUrls
            };
        });

        return {
            title,
            slug,
            url: animeUrl,
            poster: image,
            synopsis: description,
            genres,
            total_episodes: totalEpisodes || episodes.length,
            episodes
        };
    } catch (error) {
        throw new Error(`Error getting detail: ${error.message}`);
    }
}

(async () => {
    const action = process.argv[2];
    const target = process.argv[3];

    if (!action || !target) {
        console.log('Usage:');
        console.log('node reanime.js search "<search>"');
        console.log('node reanime.js detail "<url>"');
        process.exit(1);
    }

    try {
        if (action === 'search') {
            const results = await searchAnime(target);
            console.log(JSON.stringify(results, null, 2));
        } else if (action === 'detail') {
            const detail = await getAnimeDetail(target);
            console.log(JSON.stringify(detail, null, 2));
        } else {
            console.log(`Perintah "${action}" tidak dikenali. Gunakan "search" atau "detail".`);
        }
    } catch (err) {
        console.error(err.message);
    }
})();