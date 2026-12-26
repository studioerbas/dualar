/* Dua Mecmuası – StudioErbas • Service Worker
   Uygulama dosyalarını telefona kaydeder (çevrimdışı çalışır).
   Yeni sürüm yayınlarken yalnızca VERSION numarasını artırın. */
const VERSION = 'v2';
const SHELL = 'dua-shell-' + VERSION;
const AUDIO = 'dua-audio-v1';           // ses önbelleği sürümden bağımsız kalır
const SHELL_FILES = [
  './', 'index.html', 'manifest.webmanifest',
  'assets/studio-erbas-logo.png',
  'assets/icons/icon-192.png', 'assets/icons/icon-512.png',
  'assets/icons/icon-maskable-512.png', 'assets/icons/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('dua-shell-') && k !== SHELL).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* Ses dosyaları: önbellekten, yoksa ağdan; tarayıcıların istediği "Range" (parça) isteklerini destekler */
async function audioResponse(req) {
  const cache = await caches.open(AUDIO);
  let res = await cache.match(req.url);
  if (!res) {
    const net = await fetch(req.url);
    if (!net.ok) return net;                       // 404 ise olduğu gibi ilet (sayfa yedek kaynağa geçer)
    await cache.put(req.url, net.clone());
    res = net;
  }
  const range = req.headers.get('range');
  if (!range) return res;
  const buf = await res.arrayBuffer();
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  let start = m && m[1] ? parseInt(m[1], 10) : 0;
  let end = m && m[2] ? parseInt(m[2], 10) : buf.byteLength - 1;
  if (end >= buf.byteLength) end = buf.byteLength - 1;
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': res.headers.get('Content-Type') || 'audio/mpeg',
      'Content-Range': 'bytes ' + start + '-' + end + '/' + buf.byteLength,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes'
    }
  });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;  // dış siteler (everyayah vb.) olduğu gibi gider

  if (/\/audio\/[^/]+\.mp3$/i.test(url.pathname)) {
    e.respondWith(audioResponse(req).catch(() => new Response('', { status: 504 })));
    return;
  }

  /* Uygulama dosyaları: önce önbellek (hızlı + çevrimdışı), arka planda güncelle */
  e.respondWith(
    caches.open(SHELL).then(async cache => {
      const cached = await cache.match(req, { ignoreSearch: true });
      const refresh = fetch(req).then(res => {
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      }).catch(() => null);
      if (cached) { e.waitUntil(refresh); return cached; }
      const net = await refresh;
      if (net) return net;
      if (req.mode === 'navigate') return (await cache.match('index.html')) || Response.error();
      return Response.error();
    })
  );
});
