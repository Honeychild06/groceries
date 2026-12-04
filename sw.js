// Lets the app open with a weak or no signal (e.g. in the back of the store).
// The list itself is kept offline by Firestore; this caches the app's own files
// and the Firebase code they load.
const CACHE = "grocery-shell-v7";
const SHELL = [
  "./", "index.html", "styles.css", "app.js", "firebase-config.js", "manifest.webmanifest",
  "icons/icon.svg", "icons/icon-192.png", "icons/apple-touch-icon.png",
];

// Must match FIREBASE_VERSION in app.js. Kept in its own cache so that app
// updates don't throw it away.
const FIREBASE_VERSION = "12.6.0";
const SDK_CACHE = `grocery-firebase-${FIREBASE_VERSION}`;
const SDK = ["app", "auth", "firestore"].map(
  (m) => `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-${m}.js`);

// How long to wait for the server before using the saved copy.
const NETWORK_WAIT_MS = 3000;

// Save everything up front: on the very first visit the page loads its files
// before this worker is in charge, so they would otherwise be missed.
async function precache() {
  const shell = await caches.open(CACHE);
  await shell.addAll(SHELL.map((url) => new Request(url, { cache: "reload" })));
  const sdk = await caches.open(SDK_CACHE);
  await Promise.all(SDK.map(async (url) => (await sdk.match(url)) || sdk.add(url)));
}

self.addEventListener("install", (e) => {
  e.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== SDK_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()));
});

// Fetches from the server and keeps a copy, but only of good responses.
async function fetchAndSave(e, cacheName, options) {
  const res = await fetch(e.request, options);
  if (res.ok) {
    const copy = res.clone();
    e.waitUntil(caches.open(cacheName).then((c) => c.put(e.request, copy)));
  }
  return res;
}

// The app's own files: ask the server for the newest copy so updates show up
// right away (not after the browser's own cache expires). Use our saved copy if
// we're offline, the server has a problem, or the signal is too slow.
function newestOrSaved(e) {
  const network = fetchAndSave(e, CACHE, { cache: "no-cache" });
  // Let a slow download finish after we've answered, so next time is up to date.
  e.waitUntil(network.catch(() => {}));
  const saved = async () => (await caches.match(e.request)) ||
    (e.request.mode === "navigate" ? caches.match("index.html") : undefined);

  return new Promise((resolve, reject) => {
    const useSaved = async () => { const hit = await saved(); if (hit) resolve(hit); return hit; };
    const timer = setTimeout(useSaved, NETWORK_WAIT_MS);
    network.then(
      async (res) => {
        clearTimeout(timer);
        if (res.ok || !(await useSaved())) resolve(res);
      },
      async (err) => {
        clearTimeout(timer);
        if (!(await useSaved())) reject(err);
      });
  });
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Firebase SDK files are versioned and never change: cache first.
  if (url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/")) {
    e.respondWith(caches.match(req).then((hit) => hit || fetchAndSave(e, SDK_CACHE)));
    return;
  }

  if (url.origin === self.location.origin) e.respondWith(newestOrSaved(e));
});
