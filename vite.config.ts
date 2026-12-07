import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// Относительные пути: сборка работает и на GitHub Pages (подпапка), и локально.
// LAB_DIR разрешает dev-серверу отдавать эталонные видео для lab.html; в сборку они не попадают.
export default defineConfig({
  base: './',
  // Модель 3D-Айгерим: автотесты читают её скелет через import ...glb?inline.
  assetsInclude: ['**/*.glb'],
  // three.js для 3D-Айгерим грузится отдельным файлом и только когда она нужна, поэтому он крупный.
  build: { chunkSizeWarningLimit: 800 },
  server: {
    fs: { allow: ['.', ...(process.env.LAB_DIR ? [resolve(process.env.LAB_DIR)] : [])] },
  },
})
