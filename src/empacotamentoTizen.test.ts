import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    diferencaDeBaseline,
    erroDeSintaxe,
    errosDeSintaxeDoPacote,
    scriptsInline,
} from '../scripts/tizen-guardas.mjs';
import {
    avisoDeCertificado,
    avisoDoUltimoPacote,
    limparPacoteVelho,
    validadeDoCertificado,
} from '../scripts/tizen-pacote.mjs';
import { siglasSeparadas } from '../scripts/idiomas-separados.mjs';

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
// Outro certificado de teste, já vencido (1/1/2025): a chave privada foi descartada.
const CERTIFICADO_VENCIDO = 'MIIDBTCCAe2gAwIBAgIUYvdm5agCGp6PzB1RxkwYPCEUVoowDQYJKoZIhvcNAQELBQAwEjEQMA4GA1UEAwwHVmVuY2lkbzAeFw0yNDAxMDEwMDAwMDBaFw0yNTAxMDEwMDAwMDBaMBIxEDAOBgNVBAMMB1ZlbmNpZG8wggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCtN8Lr910yLSQRsIO97InF+x6lgm/1n8x5teHonhBJ93ylNTjgdhPzNQjLXSiZRIG1gV05pt8r8fD4FClMIp+iQEV8ZFlQyou7sRAsa2wyAWE2GfjcfLisrwnOhWPBOsq4Tw6o/BBLafLApUsJlcO/aZDBQNrq5kAaLTR8HVRURV+R6bU8vIH5N8EX/X5SDSzTfjdj0NVpq3G+T7iSRdCmBzdTMl4hiluwBb4ivLr61cV01D0/pav78SysYYC3aiBJSd3nOT2nF+qkfly1nLGVXl6XDPnWMMOXtKjK5fIUYgYZWI6dyrlC/+QPpSd2QI8pE9hdfPZ5yMlg94aBfA8VAgMBAAGjUzBRMB0GA1UdDgQWBBQa+QlwuuD6frNeffNYsEefy+CXeDAfBgNVHSMEGDAWgBQa+QlwuuD6frNeffNYsEefy+CXeDAPBgNVHRMBAf8EBTADAQH/MA0GCSqGSIb3DQEBCwUAA4IBAQBnxe3zYvIuZLVhn8vTWVJ23huOCsDEN91+Pqly0aaSPYJbhXm2YhlCPXuFmFIygo0WA9FVJxsSnoFpOHz5G7S6W6XmAZpV/gVF5VSvpfN5YoKRw/UOPn78CkmDIpFeJ3ePsYdIC17NlUf18HK7wGixhbTvf9Amtwd/INHi3yQAodAJY/44zFPPwkWjilC4uuM7opxxjJjPerNpg/yVgxFJmK6HMkOW6/mL5mxVRhcVZ265TMzjGhh09nFReCLD9oW0mjLVirsHlo+BVNc0kkpxiubKdPR1c4UmHXfmnFIuBCGOKwz5fUInrdzdw9DQOcjoSpRe6YDH+gagi6MrPqN1';
const ASSINATURA_VENCIDA = `<Signature><KeyInfo><X509Data><X509Certificate>${CERTIFICADO_VENCIDO}</X509Certificate></X509Data></KeyInfo></Signature>`;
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
        const idiomas = siglasSeparadas().map(sigla => `idioma-${sigla}.js`);
        expect(Object.keys(baseline).sort()).toEqual([...idiomas, 'index.js', 'polyfills.js', 'style.css']);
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

// ---- scripts rodados de verdade, numa pasta descartável ----
// Fica dentro de node_modules/ (ignorado pelo git) para o `import 'acorn'` dos
// scripts copiados achar a dependência subindo as pastas.

const pastasTemporarias: string[] = [];
afterEach(() => {
    for (const pasta of pastasTemporarias.splice(0)) rmSync(pasta, { recursive: true, force: true });
});

function projetoTemporario(): string {
    const base = join(RAIZ, 'node_modules', '.teste-empacotamento');
    mkdirSync(base, { recursive: true });
    const raiz = mkdtempSync(join(base, 'p-'));
    pastasTemporarias.push(raiz);
    mkdirSync(join(raiz, 'scripts'));
    mkdirSync(join(raiz, 'tizen', '.buildResult'), { recursive: true });
    mkdirSync(join(raiz, 'build-tizen'));
    for (const nome of ['build-tizen.mjs', 'idiomas-separados.mjs', 'package-tizen.mjs', 'tizen-guardas.mjs', 'tizen-pacote.mjs', 'tizen-polyfills.mjs']) {
        copyFileSync(join(RAIZ, 'scripts', nome), join(raiz, 'scripts', nome));
    }
    writeFileSync(join(raiz, 'package.json'), '{"version":"1.0.0"}');
    writeFileSync(join(raiz, 'tizen', 'config.xml'), '<widget version="1.0.0"></widget>');
    writeFileSync(join(raiz, 'tizen', 'index.html'), '<html></html>');
    return raiz;
}

/** Programa falso que só sai com o código dado, no lugar de npx/tizen. */
function programaFalso(pasta: string, nome: string, corpoNode: string): string {
    writeFileSync(join(pasta, `${nome}.impl.mjs`), corpoNode);
    const impl = join(pasta, `${nome}.impl.mjs`);
    if (process.platform === 'win32') {
        const caminho = join(pasta, `${nome}.cmd`);
        writeFileSync(caminho, `@node "${impl}" %*\r\n`);
        return caminho;
    }
    const caminho = join(pasta, nome);
    writeFileSync(caminho, `#!/bin/sh\nexec node "${impl}" "$@"\n`);
    chmodSync(caminho, 0o755);
    return caminho;
}

function rodar(raiz: string, script: string, env: Record<string, string> = {}) {
    const chavePath = Object.keys(process.env).find(k => k.toLowerCase() === 'path') ?? 'PATH';
    const r = spawnSync(process.execPath, [join(raiz, 'scripts', script)], {
        cwd: raiz,
        encoding: 'utf8',
        env: { ...process.env, [chavePath]: `${join(raiz, 'falsos')}${delimiter}${process.env[chavePath] ?? ''}`, ...env },
    });
    return { status: r.status, saida: `${r.stdout}\n${r.stderr}` };
}

describe('o aviso de certificado sobrevive à limpeza do build', () => {
    it('avisoDoUltimoPacote lembra da assinatura mesmo depois de o .buildResult sumir', () => {
        const raiz = projetoTemporario();
        writeFileSync(join(raiz, 'tizen', '.buildResult', 'author-signature.xml'), ASSINATURA_VENCIDA);
        expect(avisoDoUltimoPacote(raiz)).toMatch(/VENCEU/);
        limparPacoteVelho(raiz);
        expect(existsSync(join(raiz, 'tizen', '.buildResult'))).toBe(false);
        expect(avisoDoUltimoPacote(raiz)).toMatch(/VENCEU/);
    });

    it('sem nenhuma assinatura (CI, quem nunca empacotou) não há aviso nem erro', () => {
        expect(avisoDoUltimoPacote(projetoTemporario())).toBeNull();
    });

    it('limparPacoteVelho apaga o .buildResult, as assinaturas e o .wgt, e deixa o resto', () => {
        const raiz = projetoTemporario();
        writeFileSync(join(raiz, 'tizen', '.buildResult', 'index.html'), 'velho');
        writeFileSync(join(raiz, 'tizen', 'author-signature.xml'), 'x');
        writeFileSync(join(raiz, 'tizen', 'signature1.xml'), 'x');
        writeFileSync(join(raiz, 'build-tizen', 'NeoStreamTV.wgt'), 'velho');
        writeFileSync(join(raiz, 'build-tizen', 'outra-coisa.txt'), 'do dono');
        limparPacoteVelho(raiz);
        expect(existsSync(join(raiz, 'tizen', '.buildResult'))).toBe(false);
        expect(existsSync(join(raiz, 'tizen', 'author-signature.xml'))).toBe(false);
        expect(existsSync(join(raiz, 'tizen', 'signature1.xml'))).toBe(false);
        expect(existsSync(join(raiz, 'build-tizen', 'NeoStreamTV.wgt'))).toBe(false);
        expect(existsSync(join(raiz, 'build-tizen', 'outra-coisa.txt'))).toBe(true);
        expect(existsSync(join(raiz, 'tizen', 'index.html'))).toBe(true);
    });
});

describe('errosDeSintaxeDoPacote lê o que vai para a TV', () => {
    it('acusa ?. num .js gerado e num script inline, com arquivo e linha', () => {
        const raiz = projetoTemporario();
        const assets = join(raiz, 'tizen', 'assets');
        mkdirSync(assets);
        writeFileSync(join(assets, 'index.js'), 'var a = 1;\nvar b = a?.c;');
        writeFileSync(join(assets, 'bom.js'), 'var ok = 1;');
        const html = '<html>\n<script>\nvar x = y ?? 1;\n</script></html>';
        const { lidos, erros } = errosDeSintaxeDoPacote(assets, html);
        expect(lidos).toBe(3);
        expect(erros).toHaveLength(2);
        expect(erros.join('\n')).toMatch(/tizen\/assets\/index\.js.*linha 2/);
        expect(erros.join('\n')).toMatch(/script inline 1.*linha 3/);
    });
});

describe('npm run build:tizen (build-tizen.mjs)', { timeout: 60_000 }, () => {
    it('com o tsc quebrado: apaga o pacote velho, avisa o certificado vencido, e avisa de novo no build seguinte', () => {
        const raiz = projetoTemporario();
        mkdirSync(join(raiz, 'falsos'));
        programaFalso(join(raiz, 'falsos'), 'npx', 'process.exit(1);');
        const wgt = join(raiz, 'build-tizen', 'NeoStreamTV.wgt');
        writeFileSync(wgt, 'velho');
        writeFileSync(join(raiz, 'tizen', '.buildResult', 'author-signature.xml'), ASSINATURA_VENCIDA);
        writeFileSync(join(raiz, 'tizen', 'author-signature.xml'), 'fossil');

        const primeiro = rodar(raiz, 'build-tizen.mjs');
        expect(primeiro.status).not.toBe(0);
        expect(primeiro.saida).toMatch(/VENCEU/);
        expect(existsSync(wgt)).toBe(false);
        expect(existsSync(join(raiz, 'tizen', '.buildResult'))).toBe(false);
        expect(existsSync(join(raiz, 'tizen', 'author-signature.xml'))).toBe(false);

        // O .buildResult já foi apagado pelo build anterior: o aviso vem da cópia.
        const segundo = rodar(raiz, 'build-tizen.mjs');
        expect(segundo.saida).toMatch(/VENCEU/);
    });

    it('sem assinatura nenhuma (CI) não avisa nada, e o erro do tsc é só do tsc', () => {
        const raiz = projetoTemporario();
        rmSync(join(raiz, 'tizen', '.buildResult'), { recursive: true });
        mkdirSync(join(raiz, 'falsos'));
        programaFalso(join(raiz, 'falsos'), 'npx', 'process.exit(1);');
        const r = rodar(raiz, 'build-tizen.mjs');
        expect(r.saida).not.toMatch(/AVISO/);
    });
});

describe('npm run package:tizen (package-tizen.mjs)', { timeout: 60_000 }, () => {
    const FALSO_TIZEN = `
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [cmd, ...resto] = process.argv.slice(2).map(a => a.replace(/"/g, ''));
const raiz = process.env.RAIZ_FALSA;
if (cmd === 'build-web') {
    mkdirSync(join(raiz, 'tizen', '.buildResult'), { recursive: true });
}
if (cmd === 'package') {
    const saida = resto[resto.indexOf('-o') + 1];
    mkdirSync(saida, { recursive: true });
    writeFileSync(join(saida, 'NeoStreamTV.wgt'), 'novo');
    writeFileSync(join(raiz, 'tizen', '.buildResult', 'author-signature.xml'), process.env.ASSINATURA_FALSA);
}
`;

    function preparar(buildFalha: boolean) {
        const raiz = projetoTemporario();
        mkdirSync(join(raiz, 'falsos'));
        // O build "verdadeiro" é trocado por um que só sai com 0 ou 1.
        writeFileSync(join(raiz, 'scripts', 'build-tizen.mjs'), `process.exit(${buildFalha ? 1 : 0});`);
        const tizen = programaFalso(join(raiz, 'falsos'), 'tizen', FALSO_TIZEN);
        writeFileSync(join(raiz, 'build-tizen', 'NeoStreamTV.wgt'), 'velho');
        return { raiz, env: { TIZEN_CLI: tizen, RAIZ_FALSA: raiz, ASSINATURA_FALSA: ASSINATURA_VENCIDA } };
    }

    it('para no primeiro erro e não deixa o .wgt velho para o install achar', () => {
        const { raiz, env } = preparar(true);
        const r = rodar(raiz, 'package-tizen.mjs', env);
        expect(r.status).toBe(1);
        expect(r.saida).toMatch(/Nada foi empacotado/);
        expect(existsSync(join(raiz, 'build-tizen', 'NeoStreamTV.wgt'))).toBe(false);
    });

    it('depois de assinar, confere o certificado do pacote que acabou de sair', () => {
        const { raiz, env } = preparar(false);
        const r = rodar(raiz, 'package-tizen.mjs', env);
        expect(r.status).toBe(0);
        expect(readFileSync(join(raiz, 'build-tizen', 'NeoStreamTV.wgt'), 'utf8')).toBe('novo');
        expect(r.saida).toMatch(/VENCEU/);
        expect(r.saida).toMatch(/Instalar: & /);
    });
});
