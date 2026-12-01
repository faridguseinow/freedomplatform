import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Библиотеки — в отдельные файлы: они редко меняются и остаются в кеше между обновлениями приложения.
const vendorChunks: Array<[string, string[]]> = [
  ['react', ['react', 'react-dom', 'react-router', 'react-router-dom', 'scheduler']],
  ['supabase', ['@supabase']],
  ['query', ['@tanstack']],
  ['forms', ['react-hook-form', '@hookform', 'zod']],
  ['icons', ['lucide-react']],
  ['i18n', ['i18next', 'react-i18next']],
  ['ui-utils', ['tailwind-merge', 'clsx']],
]

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const match = id.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/)
          if (!match) return undefined
          const packageName = match[1]
          for (const [chunk, packages] of vendorChunks) {
            if (packages.some((name) => packageName === name || packageName.startsWith(`${name}/`))) return chunk
          }
          return undefined
        },
      },
    },
  },
})
