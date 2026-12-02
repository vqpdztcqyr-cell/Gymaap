/* Gymapp: odstranění pozadí z fotky stroje přímo v telefonu.
   Model ISNet (Apache-2.0, převzatý z projektu rembg a zmenšený na 8 bitů) běží
   přes onnxruntime-web (MIT). Fotka nikam neodchází, vše se počítá v prohlížeči.
   Výsledek: stroj na bílém pozadí, vycentrovaný, formát 3:4. */
(() => {
  const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
  const MODEL = 'models/isnet-q8.onnx';
  const S = 1024;               // vstup modelu
  const OUT_W = 900, OUT_H = 1200, PAD = 0.06;

  let ortP = null;
  function loadOrt() {
    if (window.ort) return Promise.resolve(window.ort);
    return ortP = ortP || new Promise((ok, bad) => {
      const s = document.createElement('script');
      s.src = ORT + 'ort.min.js'; s.crossOrigin = 'anonymous';
      s.onload = () => { window.ort.env.wasm.wasmPaths = ORT; window.ort.env.wasm.numThreads = 1; ok(window.ort); };
      s.onerror = () => { ortP = null; bad(new Error('ort')); };
      document.head.appendChild(s);
    });
  }

  async function modelBytes(onStatus) {
    let cache = null;
    try { cache = await caches.open('gymapp-model-1'); const hit = await cache.match(MODEL); if (hit) return new Uint8Array(await hit.arrayBuffer()); } catch (e) { cache = null; }
    const res = await fetch(MODEL);
    if (!res.ok) throw new Error('model ' + res.status);
    const total = Number(res.headers.get('content-length')) || 46e6;
    const reader = res.body.getReader(), parts = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      parts.push(value); got += value.length;
      onStatus && onStatus('Stahuji model pro pozadí… ' + Math.min(99, Math.round(got / total * 100)) + ' %');
    }
    const buf = new Uint8Array(got); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
    if (cache) cache.put(MODEL, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } })).catch(() => {});
    return buf;
  }

  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

  async function process(file, onStatus) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const W = Math.round(bmp.width * k), H = Math.round(bmp.height * k);
    const src = canvas(W, H); src.getContext('2d').drawImage(bmp, 0, 0, W, H);
    if (bmp.close) bmp.close();

    onStatus && onStatus('Připravuji odstranění pozadí…');
    const ort = await loadOrt();
    const bytes = await modelBytes(onStatus);
    onStatus && onStatus('Odstraňuji pozadí… (chvilku to trvá)');
    const session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });

    // vstup 1×3×1024×1024, hodnoty 0..1 minus 0,5
    const inp = canvas(S, S), ic = inp.getContext('2d'); ic.drawImage(src, 0, 0, S, S);
    const px = ic.getImageData(0, 0, S, S).data, n = S * S, t = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) { t[i] = px[i * 4] / 255 - 0.5; t[n + i] = px[i * 4 + 1] / 255 - 0.5; t[2 * n + i] = px[i * 4 + 2] / 255 - 0.5; }
    let pred;
    try {
      const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, S, S]) });
      pred = out[session.outputNames[0]].data;
    } finally { session.release && session.release(); }

    // maska do kanálu alfa; slabé okraje pryč, ať nezůstává šedý závoj
    let mi = Infinity, ma = -Infinity;
    for (let i = 0; i < n; i++) { const v = pred[i]; if (v < mi) mi = v; if (v > ma) ma = v; }
    const mc = canvas(S, S), mctx = mc.getContext('2d'), md = mctx.createImageData(S, S), r = 255 / ((ma - mi) || 1);
    for (let i = 0; i < n; i++) { const v = (pred[i] - mi) * r / 255; md.data[i * 4 + 3] = Math.max(0, Math.min(1, (v - 0.3) / 0.4)) * 255; }
    mctx.putImageData(md, 0, 0);
    const cut = canvas(W, H), cc = cut.getContext('2d');
    cc.drawImage(mc, 0, 0, W, H);
    cc.globalCompositeOperation = 'source-in'; cc.drawImage(src, 0, 0);

    // ořez na stroj (ignoruje skoro průhledné pixely)
    const a = cc.getImageData(0, 0, W, H).data; let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (a[(y * W + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0 || (x1 - x0) * (y1 - y0) < W * H * 0.02) throw new Error('empty');   // model nic nenašel

    const out = canvas(OUT_W, OUT_H), oc = out.getContext('2d');
    oc.fillStyle = '#fff'; oc.fillRect(0, 0, OUT_W, OUT_H);
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, sc = Math.min(OUT_W * (1 - 2 * PAD) / bw, OUT_H * (1 - 2 * PAD) / bh);
    const dw = bw * sc, dh = bh * sc;
    oc.imageSmoothingQuality = 'high';
    oc.drawImage(cut, x0, y0, bw, bh, (OUT_W - dw) / 2, (OUT_H - dh) / 2, dw, dh);
    return await new Promise((ok, bad) => out.toBlob(b => b ? ok(b) : bad(new Error('blob')), 'image/jpeg', 0.85));
  }

  window.gymRmbg = { process };
})();
