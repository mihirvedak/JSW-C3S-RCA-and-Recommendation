import react from '@vitejs/plugin-react'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { constants as zc, brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib'
import { defineConfig, loadEnv } from 'vite'
import type { ProxyOptions } from 'vite'

const DEFAULT_CONNECTOR = 'https://connector.iosense.io'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = env.IOSENSE_CONNECTOR_URL || DEFAULT_CONNECTOR

  // Hostnames allowed to reach the dev server. Vite rejects anything else by default
  // (DNS-rebinding protection), which blocks access through a proxied hostname. A
  // leading dot allows a domain and all its subdomains.
  const allowedHosts = (env.VITE_ALLOWED_HOSTS ?? '.iocompute.ai')
    .split(',')
    .map((h) => h.trim())
    .filter(Boolean)

  // The connector sends no CORS headers for a browser origin, so /api is proxied
  // straight through to it. The Authorization header the app sets is forwarded
  // unchanged.
  // Each proxied answer is logged (status, bytes, seconds) so a failing device-data request can be
  // read from the server log without a browser: `[proxy] GET /api/... -> 200 0 B 31.2 s` is a
  // response the connector or a gateway cut off.
  const proxy: Record<string, ProxyOptions> = {
    '/api': {
      target,
      changeOrigin: true,
      secure: true,
      // No proxy-side timeouts: a week of minute data can take the connector tens of seconds.
      timeout: 0,
      proxyTimeout: 0,
      configure(p) {
        const started = new WeakMap<object, number>()
        p.on('proxyReq', (_proxyReq, req) => {
          started.set(req, Date.now())
        })
        // IOSENSE_LOG_BODIES=1 also prints the first 400 characters of each device-data answer, to see
        // the shape the connector returns for a device (values, strings, timestamps only, a refusal).
        const logBodies = env.IOSENSE_LOG_BODIES === '1'
        // IOSENSE_DUMP_DIR=<dir> also writes each insight answer, inflated and whole, to <dir>: the
        // insight's schema can then be read field by field. Insight results carry no credentials.
        const dumpDir = env.IOSENSE_DUMP_DIR || ''
        if (dumpDir) mkdirSync(dumpDir, { recursive: true })
        // The connector compresses its answers; the snippet is taken after inflating the first 64 KB.
        const inflateHead = (buf: Buffer, encoding: string | undefined): string => {
          try {
            const out =
              encoding === 'gzip'
                ? gunzipSync(buf, { finishFlush: zc.Z_SYNC_FLUSH })
                : encoding === 'br'
                  ? brotliDecompressSync(buf, { finishFlush: zc.BROTLI_OPERATION_FLUSH })
                  : encoding === 'deflate'
                    ? inflateSync(buf, { finishFlush: zc.Z_SYNC_FLUSH })
                    : buf
            return out.toString('utf8', 0, Math.min(out.length, 600))
          } catch (err) {
            return `(could not inflate ${encoding}: ${err instanceof Error ? err.message : String(err)})`
          }
        }
        const inflateAll = (buf: Buffer, encoding: string): Buffer =>
          encoding === 'gzip' ? gunzipSync(buf) : encoding === 'br' ? brotliDecompressSync(buf) : encoding === 'deflate' ? inflateSync(buf) : buf
        p.on('proxyRes', (proxyRes, req) => {
          let bytes = 0
          const head: Buffer[] = []
          const whole: Buffer[] = []
          // Insight answers, and device answers except the dense DCS devices (ABB…, ~10 MB a day each).
          const dump =
            dumpDir !== '' &&
            (/insightResult/.test(req.url ?? '') || (/deviceData\/(lastDP|getDataByStEt)/.test(req.url ?? '') && !/getDataByStEt\/ABB/.test(req.url ?? '')))
          let kept = 0
          proxyRes.on('data', (c: Buffer) => {
            bytes += c.length
            if (dump) whole.push(c)
            if (logBodies && kept < 65536) {
              head.push(c)
              kept += c.length
            }
          })
          proxyRes.on('end', () => {
            const secs = ((Date.now() - (started.get(req) ?? Date.now())) / 1000).toFixed(1)
            const enc = String(proxyRes.headers['content-encoding'] ?? 'identity')
            console.log(`[proxy] ${req.method} ${req.url} -> ${proxyRes.statusCode} ${bytes} B ${secs} s ${enc}`)
            if (dump) {
              try {
                const kind = /insightResult/.test(req.url ?? '') ? 'insight' : 'device'
                const file = join(dumpDir, `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.json`)
                writeFileSync(file, inflateAll(Buffer.concat(whole), enc))
                // Each answer with its request, so a session can be replayed: url, method, request body.
                writeFileSync(`${file}.req`, JSON.stringify({ url: req.url, method: req.method, body: (req as { body?: unknown }).body ?? null }))
                console.log(`[proxy-dump] ${req.url} -> ${file}`)
              } catch (err) {
                console.log(`[proxy-dump] failed: ${err instanceof Error ? err.message : String(err)}`)
              }
            }
            if (logBodies && /deviceData|insightResult/.test(req.url ?? '')) {
              console.log(`[proxy-body] ${req.url} :: ${inflateHead(Buffer.concat(head), enc).replace(/\s+/g, ' ')}`)
            }
          })
        })
        p.on('error', (err, req) => {
          console.log(`[proxy] ${req.method} ${req.url} -> ERROR ${err.message}`)
        })
      },
    },
  }

  return {
    // Relative asset paths: the static build works wherever the deployer serves it. Pages are chosen
    // in the query string (?page=settings), so no server rewrite is needed either.
    base: './',
    plugins: [react()],
    server: { allowedHosts, proxy },
    // `vite preview` does NOT inherit `server.proxy` — it needs its own. Without this
    // the preview server treats /api as a static path and answers any non-GET with
    // 405 Method Not Allowed, which looks like an API fault but never leaves the box.
    preview: { allowedHosts, proxy },
  }
})
