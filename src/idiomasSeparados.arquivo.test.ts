import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scriptDoIdioma, siglasSeparadas } from '../scripts/idiomas-separados.mjs';
import { erroDeSintaxe } from '../scripts/tizen-guardas.mjs';
import { de } from './i18n/de';
import { en } from './i18n/en';
import { es } from './i18n/es';

// Ambiente node, e não jsdom: o esbuild (via Vite) recusa o TextEncoder do jsdom.
describe('assets/idioma-<sigla>.js, o arquivo que vai no pacote da TV', () => {
    it('cabe no Chromium 69 e entrega a tabela inteira', async () => {
        const tabelas: Record<string, unknown> = { de, en, es };
        for (const sigla of siglasSeparadas()) {
            const codigo = await scriptDoIdioma(sigla, readFileSync(join(process.cwd(), 'src', 'i18n', `${sigla}.ts`), 'utf-8'));
            expect(erroDeSintaxe(codigo)).toBeNull();
            const janela: { __NEOSTREAM_TEXTOS__?: Record<string, unknown> } = {};
            new Function('window', codigo)(janela);
            expect(janela.__NEOSTREAM_TEXTOS__).toEqual({ [sigla]: tabelas[sigla] });
        }
    });
});
