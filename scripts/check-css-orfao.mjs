// Guarda de CSS órfão: classe declarada numa folha e que nenhum TS/TSX cita.
//
// O bundle de CSS é um arquivo único, com teto de tamanho (check-bundle-budget),
// e regra morta é pior que peso: quem for ajustar a tela de erro acha
// `.retry-button` na folha, mexe, e nada muda na TV. Esta checagem barra o
// próximo painel antigo deixado para trás.
//
// Dois defeitos acusados:
//  1. classe sem NENHUMA citação em .ts/.tsx/index.html (fora dos testes);
//  2. classe de folha de TELA (src/pages/X.css) que só outra TELA usa. A folha
//     é global no bundle e entra depois: ela repinta a classe da outra tela
//     (o botão Assistir da TV ao vivo saiu roxo pela folha de Séries).
//
// Classe montada por template (`aspect-${x}`) não aparece inteira no código:
// entra por prefixo em PREFIXOS_DINAMICOS. Qualquer outra exceção entra em
// EXCECOES com o motivo, e a lista só deve encolher.
//
//   node scripts/check-css-orfao.mjs [pasta-src]

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, relative, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = process.argv[2] ? resolve(process.argv[2]) : join(root, 'src');

/** Classes cujo nome é montado por template: casam pelo começo. */
export const PREFIXOS_DINAMICOS = [
    'aspect-', // liveExtras.ts: `aspect-${modo}`
    'sub-',    // playerPrefs.ts: `sub-${tamanho}`
];

/** Classe → motivo. Só encolhe. */
export const EXCECOES = {};

function arquivos(dir, ext) {
    return readdirSync(dir).flatMap(nome => {
        const caminho = join(dir, nome);
        if (statSync(caminho).isDirectory()) return arquivos(caminho, ext);
        return ext.some(e => nome.endsWith(e)) ? [caminho] : [];
    });
}

const ehTeste = c => /\.test\.(ts|tsx)$/.test(c) || c.includes(`${join(srcDir, 'testing')}`);

/** Os literais entre aspas/crases do código (junto, com espaço), sem comentários. */
export function soTextos(codigo) {
    const sem = codigo.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
    const achados = sem.match(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g) ?? [];
    return achados.join('\n');
}

/** Classes que o seletor declara (sem comentário, sem @keyframes, sem número). */
function classesDe(css) {
    const limpo = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const achadas = new Map();
    // só o que fica antes de `{`: seletores. Pula valores (`0.5`, urls).
    const re = /([^{}]+)\{/g;
    let m;
    while ((m = re.exec(limpo))) {
        const seletor = m[1];
        if (/^\s*@(keyframes|-webkit-keyframes|font-face|media|supports)/.test(seletor.trim())) {
            // @media/@supports: o prefixo `@...` sai e o resto do bloco continua casando no laço
            if (!/^\s*@(media|supports)/.test(seletor.trim())) continue;
        }
        if (/^\s*(from|to|\d+%)/.test(seletor.trim())) continue;
        for (const c of seletor.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) {
            const linha = limpo.slice(0, m.index).split('\n').length;
            if (!achadas.has(c[1])) achadas.set(c[1], linha);
        }
    }
    return achadas;
}

export function conferir(src) {
    const css = arquivos(src, ['.css']);
    const codigo = arquivos(src, ['.ts', '.tsx']).filter(c => !ehTeste(c));
    const index = join(src, '..', 'index.html');
    // Só o que está entre aspas ou crases, sem comentário: a palavra solta
    // (`const watched = ...`) não é classe. Uma `.watched` morta passava porque
    // outra parte do código tinha uma variável com esse nome.
    const textos = codigo.map(c => ({ c, t: soTextos(readFileSync(c, 'utf8')) }));
    if (existsSync(index)) textos.push({ c: index, t: readFileSync(index, 'utf8') });

    const usa = (t, nome) => new RegExp(`(?<![\\w-])${nome.replace(/[-]/g, '\\-')}(?![\\w-])`).test(t);
    const erros = [];

    for (const arq of css) {
        const curto = relative(join(src, '..'), arq).replace(/\\/g, '/');
        const ehTela = /[\\/]pages[\\/][^\\/]+\.css$/.test(arq);
        const dona = ehTela ? arq.replace(/\.css$/, '.tsx') : null;
        for (const [nome, linha] of classesDe(readFileSync(arq, 'utf8'))) {
            if (EXCECOES[nome]) continue;
            if (PREFIXOS_DINAMICOS.some(p => nome.startsWith(p))) continue;
            const usos = textos.filter(x => usa(x.t, nome));
            if (usos.length === 0) {
                erros.push(`${curto}:${linha}  .${nome} não aparece em nenhum texto entre aspas ou crases de TS/TSX\n      → apague a regra (e a do flex-gap-fallback.css, se houver)`);
                continue;
            }
            if (dona && existsSync(dona) && !usos.some(x => x.c === dona)) {
                const fora = usos.every(x => /[\\/]pages[\\/]/.test(x.c));
                if (fora) {
                    erros.push(`${curto}:${linha}  .${nome} só é usada por outra tela (${usos.map(x => basename(x.c)).join(', ')})\n      → a folha é global e vence a da tela dona; apague ou prefixe na folha certa`);
                }
            }
        }
    }
    return erros;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const erros = conferir(srcDir);
    console.log('CSS órfão conferido.');
    if (erros.length) {
        console.error(`\n${erros.length} classe(s) órfã(s):\n`);
        for (const e of erros) console.error(`  ${e}\n`);
        process.exit(1);
    }
    console.log('Nenhuma classe órfã.');
}
