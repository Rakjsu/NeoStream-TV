// Cada idioma fora o português num arquivo próprio do pacote da TV.
//
// O bundle da Tizen é um IIFE único (inlineDynamicImports), então `import()`
// não separa nada: os quatro idiomas iriam dentro do index.js, e a TV pagaria o
// parse de três tabelas que ninguém escolheu. Aqui o carregador da web é
// trocado pelo da TV e cada tabela sai como assets/idioma-<sigla>.js, um
// <script> comum que se pendura em window.__NEOSTREAM_TEXTOS__.

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PASTA = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'i18n');

/** Siglas com tabela em src/i18n, fora o português (que vai no index.js). */
export function siglasSeparadas(pasta = PASTA) {
    return readdirSync(pasta).map(nome => /^([a-z]{2})\.ts$/.exec(nome)?.[1]).filter(sigla => sigla && sigla !== 'pt').sort();
}

/** O <script> de um idioma, a partir do texto de src/i18n/<sigla>.ts. */
export async function scriptDoIdioma(sigla, fonte) {
    // Só aqui: quem quer a lista de siglas (build-tizen.mjs) não carrega o Vite
    const { transformWithEsbuild } = await import('vite');
    const { code } = await transformWithEsbuild(fonte, `${sigla}.ts`, {
        loader: 'ts',
        format: 'iife',
        globalName: '__t',
        target: 'chrome69',
        minify: true,
        charset: 'utf8',
        sourcemap: false,
        footer: `(window.__NEOSTREAM_TEXTOS__=window.__NEOSTREAM_TEXTOS__||{}).${sigla}=__t.${sigla};`,
    });
    return `(function(){${code}})();\n`;
}

export function idiomasSeparados() {
    return {
        name: 'neostream-idiomas-separados',
        enforce: 'pre',
        resolveId(origem, quemImporta) {
            if (origem === './carregarTabela' && quemImporta?.replace(/\\/g, '/').endsWith('/src/i18n/index.ts')) {
                return join(PASTA, 'carregarTabela.tizen.ts');
            }
            return null;
        },
        async generateBundle() {
            for (const sigla of siglasSeparadas()) {
                const source = await scriptDoIdioma(sigla, readFileSync(join(PASTA, `${sigla}.ts`), 'utf8'));
                this.emitFile({ type: 'asset', fileName: `assets/idioma-${sigla}.js`, source });
            }
        },
    };
}
