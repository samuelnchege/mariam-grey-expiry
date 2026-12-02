'use strict';
/** Real network sources (HTTPS only). Kept separate so tests can inject fakes. */
const https = require('https');

function head(url, timeoutMs = 7000) {
  return new Promise((resolve, reject) => {
    const t0 = process.hrtime.bigint();
    const req = https.request(url, { method: 'HEAD', timeout: timeoutMs }, (res) => {
      const t1 = process.hrtime.bigint();
      res.resume();
      resolve({ res, rttMs: Number(t1 - t0) / 1e6 });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

/** Uses the HTTP Date header. The header has 1 s resolution (floored): add 0.5 s and half the round trip. */
const headerSource = (name, url) => ({
  name,
  async fetch() {
    const { res, rttMs } = await head(url);
    const d = Date.parse(res.headers.date || '');
    if (!Number.isFinite(d)) throw new Error('no Date header');
    return { name, utcMs: d + 500 + rttMs / 2 };
  }
});

const sources = [
  headerSource('google.com', 'https://www.google.com/'),
  headerSource('cloudflare.com', 'https://www.cloudflare.com/'),
  headerSource('microsoft.com', 'https://www.microsoft.com/')
];

/** Internet reachability, deliberately NOT the time hosts: any HTTP answer counts as "online". */
async function probe() {
  const urls = ['https://connectivitycheck.gstatic.com/generate_204', 'https://www.msftconnecttest.com/connecttest.txt'];
  const tries = await Promise.allSettled(urls.map((u) => head(u, 5000)));
  return tries.some((t) => t.status === 'fulfilled');
}
module.exports = { sources, probe };
