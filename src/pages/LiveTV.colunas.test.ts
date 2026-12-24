// @vitest-environment jsdom
//
// A grade de canais: as colunas do CSS e as do D-pad são o mesmo número (T018),
// a coluna não cresce com o nome (item 08) e a página não soma a margem do menu
// lateral duas vezes (item 72).
//
// O jsdom não faz layout: o que se confere aqui é a REGRA que a TV vai aplicar
// (a medição em navegador real, com nomes de 45 letras, está no PR).
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync, mkdtempSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { COLUNAS_DA_GRADE } from './liveTvGrade';

const RAIZ = process.cwd();
const CSS = readFileSync(join(RAIZ, 'src', 'pages', 'LiveTV.css'), 'utf8');

function regra(seletor: string): string {
    const m = new RegExp(`(^|\\n)${seletor.replace('.', '\\.')}\\s*\\{([^}]*)\\}`).exec(CSS);
    if (!m) throw new Error(`não achei a regra ${seletor} em LiveTV.css`);
    return m[2];
}

describe('grade de canais — colunas', () => {
    it('o CSS lê o número de colunas da variável que o LiveTV.tsx preenche com a constante do D-pad', () => {
        expect(regra('.channels-grid')).toMatch(/grid-template-columns:\s*repeat\(var\(--ns-colunas-grade\),/);
        // Nenhum número solto: um 6 esquecido no CSS voltaria a descasar do D-pad
        expect(regra('.channels-grid')).not.toMatch(/repeat\(\d/);
        expect(COLUNAS_DA_GRADE).toBe(5);
    });

    it('a coluna tem piso 0: nome comprido corta com reticências em vez de alargar a coluna', () => {
        expect(regra('.channels-grid')).toMatch(/repeat\((?:\d+|var\(--ns-colunas-grade\)),\s*minmax\(0,\s*1fr\)\)/);
        expect(regra('.channel-card')).toMatch(/min-width:\s*0\b/);
    });
});

describe('item 72 — a margem do menu lateral é só do .app-content', () => {
    it('LiveTV.css não empurra a página, a carga nem o erro mais 80 px', () => {
        expect(CSS).not.toMatch(/margin-left:\s*80px/);
        document.head.innerHTML = `<style>${CSS}</style>`;
        document.body.innerHTML = `
            <div class="livetv-page"></div>
            <div class="livetv-loading-container"></div>
            <div class="livetv-error-container"></div>`;
        for (const classe of ['livetv-page', 'livetv-loading-container', 'livetv-error-container']) {
            const margem = getComputedStyle(document.querySelector(`.${classe}`)!).marginLeft;
            expect(['', '0', '0px'], `.${classe} margin-left`).toContain(margem);
        }
    });
});

describe('check:css recusa repeat(N, 1fr) em grade de cards', () => {
    let pasta = '';
    afterEach(() => { if (pasta) rmSync(pasta, { recursive: true, force: true }); });

    // Um processo só, com os três casos lado a lado (dois spawnSync seguidos
    // estouravam o prazo com a suíte inteira rodando em paralelo)
    it('só o 1fr cru de .channels-grid é acusado; minmax(0, 1fr) e .quick-grid passam', () => {
        pasta = mkdtempSync(join(tmpdir(), 'check-css-'));
        // O script lê os dois arquivos de fallback da pasta conferida
        for (const nome of ['flex-gap-fallback.css', 'aspect-ratio-fallback.css']) {
            copyFileSync(join(RAIZ, 'src', nome), join(pasta, nome));
        }
        const grade = (seletor: string, coluna: string) =>
            `${seletor} {\n    display: grid;\n    grid-template-columns: repeat(6, ${coluna});\n}\n`;
        writeFileSync(join(pasta, 'ruim.css'), grade('.channels-grid', '1fr'));
        writeFileSync(join(pasta, 'boa.css'), grade('.channels-grid', 'minmax(0, 1fr)'));
        writeFileSync(join(pasta, 'proposital.css'), grade('.quick-grid', '1fr'));

        const r = spawnSync(process.execPath, [join(RAIZ, 'scripts', 'check-tizen-css.mjs'), pasta], { encoding: 'utf8' });
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('ruim.css:3');
        expect(r.stderr).not.toContain('boa.css');
        expect(r.stderr).not.toContain('proposital.css');
    }, 30_000);
});
