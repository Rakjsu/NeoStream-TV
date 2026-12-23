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
    it('o repeat() do CSS tem as mesmas colunas que o D-pad usa', () => {
        const m = /grid-template-columns:\s*repeat\((\d+),/.exec(regra('.channels-grid'));
        expect(m, '.channels-grid sem repeat(N, ...)').not.toBeNull();
        expect(Number(m![1])).toBe(COLUNAS_DA_GRADE);
    });

    it('a coluna tem piso 0: nome comprido corta com reticências em vez de alargar a coluna', () => {
        expect(regra('.channels-grid')).toMatch(/repeat\(\d+,\s*minmax\(0,\s*1fr\)\)/);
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
    const pastas: string[] = [];
    afterEach(() => { for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true }); });

    function rodar(css: string) {
        const pasta = mkdtempSync(join(tmpdir(), 'check-css-'));
        pastas.push(pasta);
        // O script lê os dois arquivos de fallback da pasta conferida
        for (const nome of ['flex-gap-fallback.css', 'aspect-ratio-fallback.css']) {
            copyFileSync(join(RAIZ, 'src', nome), join(pasta, nome));
        }
        writeFileSync(join(pasta, 'grade.css'), css);
        return spawnSync(process.execPath, [join(RAIZ, 'scripts', 'check-tizen-css.mjs'), pasta], { encoding: 'utf8' });
    }

    it('reprova .channels-grid com 1fr cru e aprova com minmax(0, 1fr)', () => {
        const ruim = rodar('.channels-grid {\n    display: grid;\n    grid-template-columns: repeat(6, 1fr);\n}\n');
        expect(ruim.status).toBe(1);
        expect(ruim.stderr).toContain('grade.css:3');

        const boa = rodar('.channels-grid {\n    display: grid;\n    grid-template-columns: repeat(6, minmax(0, 1fr));\n}\n');
        expect(boa.status).toBe(0);
    });

    it('não acusa grades que usam 1fr de propósito (.quick-grid)', () => {
        const ok = rodar('.quick-grid {\n    display: grid;\n    grid-template-columns: repeat(4, 1fr);\n}\n');
        expect(ok.status).toBe(0);
    });
});
