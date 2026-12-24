// T091 — o <style> do tizen/index.html é a tela que aparece quando tudo falha
// (a do boot), e era a única folha de estilo fora do check:css: um `inset` ali
// ficava torto ou invisível exatamente quando era a única coisa na tela.
import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const RAIZ = process.cwd();

describe('check:css confere o <style> da tela de boot', () => {
    let raiz = '';
    afterEach(() => { if (raiz) rmSync(raiz, { recursive: true, force: true }); });

    function rodar(html: string, fallbackExtra = '') {
        if (raiz) rmSync(raiz, { recursive: true, force: true });
        raiz = mkdtempSync(join(tmpdir(), 'check-css-boot-'));
        const src = join(raiz, 'src');
        mkdirSync(src);
        mkdirSync(join(raiz, 'tizen'));
        for (const nome of ['flex-gap-fallback.css', 'aspect-ratio-fallback.css']) {
            copyFileSync(join(RAIZ, 'src', nome), join(src, nome));
            if (fallbackExtra) appendFileSync(join(src, nome), fallbackExtra);
        }
        writeFileSync(join(raiz, 'tizen', 'index.html'), html);
        return spawnSync(process.execPath, [join(RAIZ, 'scripts', 'check-tizen-css.mjs'), src], { encoding: 'utf8' });
    }

    it('inset no <style> reprova, na linha dele; os longhand passam', () => {
        const ruim = [
            '<!doctype html>',
            '<html><head>',
            '<style>',
            '  #boot-status {',
            '    position: fixed;',
            '    inset: 0;',
            '  }',
            '</style>',
            '</head><body></body></html>',
        ].join('\n');
        const r = rodar(ruim);
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('index.html:6');
        expect(r.stderr).toContain('inset');

        const boa = ruim.replace('inset: 0;', 'top: 0; right: 0; bottom: 0; left: 0;');
        expect(rodar(boa).status).toBe(0);
    }, 30_000);

    it('gap em flexbox e aspect-ratio reprovam mesmo com regra no fallback: ele não carrega na tela de boot', () => {
        for (const regra of ['gap: 12px;', 'aspect-ratio: 1;']) {
            const html = `<!doctype html>\n<style>\n#boot-status {\n  display: flex;\n  ${regra}\n}\n</style>`;
            const r = rodar(html, '\nhtml.no-flex-gap #boot-status > * { margin-left: 12px; }\n#boot-status { height: 10px; }\n');
            expect(r.status).toBe(1);
            expect(r.stderr).toContain('o fallback não carrega nesta tela');
        }
    }, 30_000);

    it('o tizen/index.html de verdade passa', () => {
        const r = spawnSync(process.execPath, [join(RAIZ, 'scripts', 'check-tizen-css.mjs')], { encoding: 'utf8' });
        expect(r.status).toBe(0);
    }, 30_000);
});
