// Lets the voice engine use all the computer's cores. A page needs special headers for that and
// GitHub Pages can't send them, so this adds them. It only covers voice/, never the game itself.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || !/\/voice\/(engine\.html|worker\.js)$/.test(url.pathname)) return;
  e.respondWith(fetch(e.request).then(res => {
    if (!res.ok) return res;
    const headers = new Headers(res.headers);
    headers.set('Document-Isolation-Policy', 'isolate-and-credentialless');
    return new Response(res.body, { status: res.status, headers });
  }));
});
