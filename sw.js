// Service worker: guarda la app para que funcione sin conexión.
// Estrategia "red primero" con límite de tiempo: si la red responde rápido usa la
// versión nueva; si no hay conexión o tarda demasiado, usa la guardada.

const CACHE_VERSION = 'hazlo-v6';
const NETWORK_TIMEOUT = 3000; // ms antes de usar la copia guardada (cobertura mala)
const APP_SHELL = [
    './',
    './index.html',
    './css/styles.css',
    './js/tasks.js',
    './js/ui.js',
    './manifest.json',
    './icons/icon-180.png',
    './icons/icon-192.png',
    './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_VERSION)
            .then((cache) => cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: 'reload' }))))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

// Copia guardada; para abrir la app siempre sirve index.html
function fromCache(request) {
    return caches.match(request, { ignoreSearch: true }).then((cached) => {
        if (cached) return cached;
        if (request.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
    });
}

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

    // Aunque se use la copia guardada, la respuesta de la red actualiza la caché
    let saving = null;
    // no-cache: pregunta siempre al servidor y no se queda con la copia de la caché del navegador
    const network = fetch(request, { cache: 'no-cache' }).then((response) => {
        if (response.ok) {
            const copy = response.clone();
            saving = caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
        }
        return response;
    });
    event.waitUntil(network.then(() => saving).catch(() => {}));

    const timeout = new Promise((resolve, reject) => {
        setTimeout(() => reject(new Error('timeout')), NETWORK_TIMEOUT);
    });

    event.respondWith(
        Promise.race([network, timeout]).catch(() => fromCache(request))
    );
});
