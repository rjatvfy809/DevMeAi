import { fileURLToPath, URL } from 'node:url'
import fs from 'node:fs/promises'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

function devLogPlugin(): Plugin {
  const logDir = fileURLToPath(new URL('./logs', import.meta.url))
  const logFile = path.join(logDir, 'devmeai.log')

  return {
    name: 'devmeai-disk-logger',
    configureServer(server) {
      server.middlewares.use('/api/dev-log', (req, res, next) => {
        if (req.method !== 'POST') {
          next()
          return
        }
        let raw = ''
        req.on('data', (chunk) => {
          raw += chunk
          if (raw.length > 2_000_000) req.destroy()
        })
        req.on('end', async () => {
          try {
            await fs.mkdir(logDir, { recursive: true })
            const line = `${raw.trim()}\n`
            await fs.appendFile(logFile, line, 'utf8')
            res.statusCode = 204
            res.end()
          } catch {
            res.statusCode = 500
            res.end()
          }
        })
      })
    },
  }
}

export default defineConfig({
  plugins: [vue(), devLogPlugin()],
  // Maps decode the positions in error reports. They are not linked from the bundle, and the web
  // server must not serve them.
  // licenses.md lists the licences of the bundled packages; the footer links to it.
  build: { sourcemap: 'hidden', license: { fileName: 'licenses.md' } },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
