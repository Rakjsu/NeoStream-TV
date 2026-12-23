import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import compat from 'eslint-plugin-compat'
import { POLYFILLS_DO_BUILD } from './scripts/tizen-polyfills.mjs'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
      // API de navegador nova demais pra TV. O build já cuida da SINTAXE
      // (modernTargets chrome >= 69 no vite.tizen.config.ts) e dos polyfills de LINGUAGEM (modernPolyfills
      // do plugin-legacy); o que ninguém cobria era API de DOM/BOM, que
      // core-js não polifila. `structuredClone`, `Element.replaceChildren` e
      // `navigator.clipboard` compilam, passam no navegador e explodem na TV.
      // O alvo vem do campo `browserslist` do package.json: chrome >= 69.
      compat.configs['flat/recommended'],
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    settings: {
      // O que o build do Tizen entrega polifilado. A lista é CONFERIDA contra o
      // bundle gerado em scripts/build-tizen.mjs — ver scripts/tizen-polyfills.mjs.
      polyfills: POLYFILLS_DO_BUILD,
    },
    rules: {
      // Atributo de HTML que o Chromium 69 descarta calado (T038). O compat
      // acima só olha API de JS e o scripts/check-tizen-css.mjs só lê .css:
      // `loading="lazy"` (Chrome 77) compilava, passava no lint, funcionava no
      // navegador e na TV baixava a imagem na hora — passou sete vezes. Casa
      // na árvore sintática: comentário e texto que só CITAM o atributo não contam.
      'no-restricted-syntax': ['error', ...[
        "JSXAttribute[name.name='loading'] :matches(Literal[value='lazy'], TemplateElement[value.cooked='lazy'])",
        "CallExpression[callee.property.name='setAttribute'][arguments.0.value='loading'][arguments.1.value='lazy']",
        "AssignmentExpression[left.property.name='loading'][right.value='lazy']",
        "Property[key.name='loading'][value.value='lazy']",
      ].map(selector => ({
        selector,
        message: 'loading="lazy" chegou no Chrome 77 e a TV roda 69: lá o atributo é ignorado e a imagem '
          + 'baixa na hora. Use <ImagemPreguicosa> / <PosterPreguicoso> (IntersectionObserver, Chrome 51), '
          + 'ou só tire o atributo se a lista já monta apenas o que está na tela.',
      }))],
    },
  },
  {
    // Os testes rodam em node e jsdom, nunca na TV: cobrar deles a
    // compatibilidade com o Chromium 69 é ruído puro.
    files: ['**/*.test.ts', '**/*.test.tsx', 'src/testing/**'],
    rules: {
      'compat/compat': 'off',
    },
  },
])
