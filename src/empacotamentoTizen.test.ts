import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    avisoDeCertificado,
    diferencaDeBaseline,
    erroDeSintaxe,
    scriptsInline,
    validadeDoCertificado,
} from '../scripts/tizen-guardas.mjs';

/**
 * Conferências do empacotamento Tizen (scripts/tizen-guardas.mjs): o build-tizen
 * e o check-bundle-budget as chamam com o que o build gerou. Aqui entram texto e
 * um certificado de teste (público, gerado só para isto, vale até 20/12/2036).
 */

const RAIZ = process.cwd();
const ler = (...partes: string[]) => readFileSync(join(RAIZ, ...partes), 'utf-8').replace(/\r\n/g, '\n');

const CERTIFICADO_DE_TESTE =
    'MIIDATCCAemgAwIBAgIUGrskhn4Qs7akSWwj85U9zkOsrkgwDQYJKoZIhvcNAQELBQAwEDEOMAwGA1UEAwwFVGVzdGUwHhcNMjYxMjIzMjAyNTU2WhcNMzYxMjIwMjAyNTU2WjAQMQ4wDAYDVQQDDAVUZXN0ZTCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAOpfP34k+C8u1ivYzF63lt6vHZgNgRMiTkCdfy2QLQX/DpnJfgD9Z3b5Sj5SvVS/o8TS+XT5vDeZeM4jSSNo1WGtI+y/o5M2qbtmnNgm/TmkxPDlz+k8PRHjPnbK5oTzfexXR8s7TmNQkLhfU3Ly+xKqmE1Lxcqjei5BmouAl6m6cgxm4gKsZXllgcnPFV4+jzN1fRC+WBIN1x4DZRil9soh64M3x8NnpQdw/sSSIN4VFbCp5t4MkBUCmCi7MCYjl+Ai2JvRWnu3pZED4MZ4LjKWkRUM5IRKTg9wV17yDE8GAyt3E+n1Wf3ZHON1ka6ayOIlW1fK/nSLgqsp6SnJugsCAwEAAaNTMFEwHQYDVR0OBBYEFOjxg+ktc8VtEau/79RHxVVyRgNNMB8GA1UdIwQYMBaAFOjxg+ktc8VtEau/79RHxVVyRgNNMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAABaF9rtH+He4LsFNIG86ajKh0i2MckGmGie80z12xOJroKcuST1ilTpj95x7gt2bkgDuAkL3EBCgUS6TXtq9vPu3L6ld1pvxsHfvZwHrQRgkVLaCDP9KJaB9KPUe5vNBtdqC1qE8z84UYKZTrTCTW1e96UZthAjkSUKr+YRkWryR7Dz5R05g0Y55tTpBKQPyjmsaVrhVf23CdzyTkVcuvcA+nQG9C4qzO8IE9LZadsBwNQna8iZUSkzGlzzGFCFf7MYzJZyPsbluoNBq2s8hsNu/RTArGERSyANftScgat6YaaDGb7AIXPcR1PeRpYnlr9GMxSmP0c7FujjdzpQ+o8=';
const ASSINATURA = `<Signature><KeyInfo><X509Data>\n<X509Certificate>${CERTIFICADO_DE_TESTE.slice(0, 60)}\n${CERTIFICADO_DE_TESTE.slice(60)}</X509Certificate>\n</X509Data></KeyInfo></Signature>`;
const VENCE_EM = new Date('2036-12-20T20:25:56Z');
const dias = (n: number) => new Date(VENCE_EM.getTime() - n * 86400000);

describe('sintaxe que a TV (Chromium 69) lê', () => {
    it('recusa ?. e ?? e diz a linha e a coluna', () => {
        const erro = erroDeSintaxe('var a = 1;\nvar b = a?.c;');
        expect(erro).not.toBeNull();
        expect(erro?.linha).toBe(2);
        expect(erroDeSintaxe('var x = a ?? b;')).not.toBeNull();
    });

    it('aceita o que o Chromium 69 entende, inclusive ES2019 (catch sem variável, spread)', () => {
        const codigo = 'try { f(); } catch { g(); }\nvar o = { ...p, q: 1 }; async function h() { for await (var x of y) {} }';
        expect(erroDeSintaxe(codigo)).toBeNull();
    });

    it('lê os scripts escritos à mão no tizen/index.html, e só os sem src', () => {
        const html = '<script src="./a.js"></script>\n<script>\nvar x = 1;\n</script>\n<script></script>';
        const achados = scriptsInline(html);
        expect(achados).toHaveLength(1);
        expect(achados[0].linhaInicial).toBe(2);
    });

    it('os scripts inline do tizen/index.html de verdade são ES2019', () => {
        for (const { codigo } of scriptsInline(ler('tizen', 'index.html'))) {
            expect(erroDeSintaxe(codigo)).toBeNull();
        }
    });
});

describe('validade do certificado de autor', () => {
    it('lê a data de vencimento do certificado embutido na assinatura', () => {
        const v = validadeDoCertificado(ASSINATURA, dias(400));
        expect(v?.validoAte.toISOString()).toBe(VENCE_EM.toISOString());
        expect(v?.estado).toBe('ok');
        expect(avisoDeCertificado(v)).toBeNull();
    });

    it('avisa a menos de 30 dias e depois de vencido, sem avisar antes disso', () => {
        const vencendo = validadeDoCertificado(ASSINATURA, dias(29));
        expect(vencendo?.estado).toBe('vencendo');
        expect(avisoDeCertificado(vencendo)).toMatch(/faltam 29 dia/);
        expect(validadeDoCertificado(ASSINATURA, dias(31))?.estado).toBe('ok');

        const vencido = validadeDoCertificado(ASSINATURA, new Date(VENCE_EM.getTime() + 1000));
        expect(vencido?.estado).toBe('vencido');
        expect(avisoDeCertificado(vencido)).toMatch(/VENCEU/);
        expect(avisoDeCertificado(vencido)).toMatch(/MESMO author\.p12/);
    });

    it('não quebra com arquivo sem certificado ou com lixo (o build não pode falhar por isso)', () => {
        expect(validadeDoCertificado('<Signature/>')).toBeNull();
        expect(validadeDoCertificado('<X509Certificate>naoebase64</X509Certificate>')).toBeNull();
        expect(avisoDeCertificado(null)).toBeNull();
    });
});

describe('diferença contra o baseline do bundle', () => {
    it('mostra quem cresceu, encolheu, apareceu e sumiu; o que não mudou fica de fora', () => {
        const linhas = diferencaDeBaseline(
            { 'index.js': 1100, 'style.css': 50, 'novo.js': 7 },
            { 'index.js': 1000, 'style.css': 50, 'velho.js': 9 },
        );
        expect(linhas).toEqual([
            'index.js: 1000 -> 1100 bytes (+100)',
            'novo.js: novo, 7 bytes',
            'velho.js: removido (eram 9 bytes)',
        ]);
    });

    it('o baseline versionado cobre os arquivos que o build gera', () => {
        const baseline = JSON.parse(ler('scripts', 'bundle-baseline.json')) as Record<string, number>;
        expect(Object.keys(baseline).sort()).toEqual(['index.js', 'polyfills.js', 'style.css']);
    });
});

describe('o que o repositório público não pode carregar nem esquecer', () => {
    const gitignore = ler('.gitignore').split('\n').map(l => l.trim());

    it('certificados e assinaturas geradas ficam fora do git', () => {
        for (const padrao of ['*.p12', '*.pfx', 'tizen/author-signature.xml', 'tizen/signature*.xml']) {
            expect(gitignore).toContain(padrao);
        }
    });

    it('o build mira o Chromium 69 de verdade (modernTargets), sem build.target que o plugin sobrescreve', () => {
        const config = ler('vite.tizen.config.ts');
        expect(config).toMatch(/modernTargets:\s*\['chrome >= 69'\]/);
        expect(config).not.toMatch(/^\s*target:/m);
    });

    it('há uma receita só para empacotar, e o README ensina a mesma', () => {
        const scripts = (JSON.parse(ler('package.json')) as { scripts: Record<string, string> }).scripts;
        expect(scripts['package:tizen']).toBeTruthy();
        expect(ler('README.md')).toContain('npm run package:tizen');
        expect(ler('README.md')).not.toMatch(/package -t wgt -s NeoStreamTV -o \.\\build-tizen -- \.\\tizen\b/);
    });
});
