import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'

// Lets the app save recordings, snapshots and drawings into the recordings folder
// while running on your computer. The live site downloads them instead.
function saveFiles(): Plugin {
  return {
    name: 'save-files',
    configureServer(server) {
      server.middlewares.use('/api/save', (req, res) => {
        const url = new URL(req.url ?? '', 'http://localhost')
        const name = path.basename(url.searchParams.get('name') ?? 'file')
        const folder = path.join(server.config.root, 'recordings')
        fs.mkdirSync(folder, { recursive: true })

        const chunks: Buffer[] = []
        req.on('data', (chunk) => chunks.push(chunk))
        req.on('end', () => {
          fs.writeFileSync(path.join(folder, name), Buffer.concat(chunks))
          res.end('saved')
        })
      })
    },
  }
}

export default defineConfig(({ command }) => ({
  // The live site is at hatimbhaijee.co.tz/gesture-studio/, so the built files load from there.
  base: command === 'build' ? '/gesture-studio/' : '/',
  plugins: [react(), saveFiles()],
  server: {
    watch: { ignored: ['**/recordings/**'] },
  },
}))
