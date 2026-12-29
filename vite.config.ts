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

// The web server gives out files with this prefix only after a provider sign-in (deploy/nginx.conf).
const GATED = 'assets/key-[name]-[hash]'

export default defineConfig({
  plugins: [vue(), devLogPlugin()],
  // Maps decode the positions in error reports. They are not linked from the bundle, and the web
  // server must not serve them.
  // licenses.md lists the licences of the bundled packages; the footer links to it.
  build: {
    sourcemap: 'hidden',
    license: { fileName: 'licenses.md' },
    rolldownOptions: {
      output: {
        chunkFileNames: (chunk) =>
          chunk.name === 'prompts' ? `${GATED}.js` : 'assets/[name]-[hash].js',
      },
    },
  },
  // The embedding worker with its ONNX runtime is the other gated part.
  worker: {
    rolldownOptions: {
      output: {
        entryFileNames: `${GATED}.js`,
        chunkFileNames: `${GATED}.js`,
        assetFileNames: `${GATED}[extname]`,
      },
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
