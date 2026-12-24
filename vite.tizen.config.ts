import { execSync } from 'node:child_process'
import { defineConfig } from 'vite'
import pkg from './package.json'
import react from '@vitejs/plugin-react'
import legacy from '@vitejs/plugin-legacy'
import { hlsEnxuto } from './scripts/hls-enxuto.mjs'
import { idiomasSeparados } from './scripts/idiomas-separados.mjs'

// Identifica O build que esta na TV (item T092): SHA curto do git + data e hora
// LOCAIS de quem builda (UTC viraria 'amanha' a noite, e o checklist manda
// conferir que e o de hoje). A hora separa dois builds do mesmo commit no dia.
// Sem git (ZIP baixado, CI sem historico), cai em 'dev'.
function buildId() {
  const d = new Date()
  const dois = (n: number) => String(n).padStart(2, '0')
  const data = `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())} ${dois(d.getHours())}:${dois(d.getMinutes())}`
  try {
    const sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
    return sha ? `${sha} ${data}` : 'dev'
  } catch {
    return 'dev'
  }
}

// Samsung Tizen build: legacy browser support and a single app bundle.
export default defineConfig({
  // Versao exposta no bundle: a tela de diagnostico (item 59) precisa
  // dizer qual build esta rodando na TV
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_ID__: JSON.stringify(buildId()),
    __BUILD_TARGET__: JSON.stringify('tizen'),
  },
  plugins: [
    react(),
    hlsEnxuto(),
    idiomasSeparados(),
    legacy({
      // O alvo real e o Chromium 69 do Tizen 5.5 (config.xml). Sem
      // renderLegacyChunks, `targets` nao e lido: quem vale e `modernTargets`,
      // e sem ele o plugin sobrescreve o build.target pelo padrao dele
      // (Chrome 64, Firefox 67, Safari 12, Edge 79) e manda ~64 KB de remendo
      // pra navegador que nao e a TV. O build.target NAO se declara abaixo
      // de proposito: o plugin o troca por este, e declarar os dois so faz
      // o aviso "overrode build.target" sair em todo build.
      // O que o 69 NAO tem e sintaxe nova (?. e ?? sao do Chrome 80), e disso
      // o esbuild cuida transpilando.
      modernTargets: ['chrome >= 69'],
      // UM bundle so. Com renderLegacyChunks o .wgt levava DUAS copias do app
      // inteiro (moderna + legacy, ~1 MB cada) porque o par module/nomodule
      // existe pra atender navegadores diferentes — e aqui o alvo e um so.
      renderLegacyChunks: false,
      // Sem os chunks legacy, os polyfills de BIBLIOTECA passam a ser
      // responsabilidade daqui: Object.fromEntries e do Chrome 73 e o codigo
      // usa (progressService). Sintaxe (?. e ?? sao do Chrome 80) quem resolve
      // e o esbuild, pelo modernTargets acima.
      modernPolyfills: true,
    }),
  ],
  base: './',
  build: {
    outDir: 'dist-tizen',
    minify: 'terser',
    cssCodeSplit: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        format: 'iife',
        inlineDynamicImports: true,
        entryFileNames: 'assets/[name].js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name].[ext]',
      },
    },
    terserOptions: {
      compress: {
        drop_console: false,
      },
    },
  },
})
