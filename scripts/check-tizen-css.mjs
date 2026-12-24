// Guarda de compatibilidade do CSS, travado no Chromium 69.
//
// O tizen/config.xml declara required_version="5.5", e Tizen 5.5 é Chromium 69.
// Três vezes seguidas o app foi pra TV com CSS que aquele motor simplesmente
// ignora — `inset` (47 usos), `gap` em flexbox (102 regras) e `aspect-ratio`
// (8 usos) —, e nenhuma das três apareceu no navegador do desenvolvimento nem
// quebrou o build. Só na TV, como layout torto e caixa preta.
//
// São dois tipos de checagem:
//
//  1. PROIBIDO — o recurso não tem compensação possível e sai do código.
//  2. COMPENSÁVEL — o recurso é o jeito CERTO de escrever e funciona nas TVs
//     novas; ele fica, desde que o seletor apareça no arquivo de fallback
//     correspondente. É aqui que mora o valor real: nada impede alguém de
//     acrescentar um `gap` novo daqui a três meses, e sem esta checagem o
//     fallback silenciosamente deixaria de cobrir o app.
//
// .css e o bloco <style> do tizen/index.html (T091): é a tela de erro do boot,
// a única que aparece quando nenhuma outra folha carregou.
// Só .css (e esse bloco). A metade da família que mora no TSX (atributo de HTML que o 69
// ignora, como `loading="lazy"`) fica no eslint.config.js, ao lado do compat:
// lá a checagem casa na árvore sintática e não confunde comentário com código (T038).
//
//   node scripts/check-tizen-css.mjs

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// Um argumento troca a pasta conferida (o teste da própria guarda usa uma
// pasta de mentira, com um CSS ruim de propósito)
const srcDir = process.argv[2] ? resolve(process.argv[2]) : join(root, 'src');

/** Versão do Chromium que a TV mais velha suportada roda. */
const CHROMIUM_ALVO = 69;

/**
 * Sem compensação: sai do código. `desde` é a versão do Chrome em que o
 * recurso chegou — está aqui pro erro poder explicar o porquê.
 */
const PROIBIDOS = [
    {
        nome: 'inset',
        desde: 87,
        regex: /(^|[;{\s])inset\s*:/,
        saida: 'use as 4 longhand: top / right / bottom / left',
    },
    {
        nome: 'clamp()',
        desde: 79,
        regex: /:\s*[^;{}]*\bclamp\(/,
        saida: 'use um valor fixo, ou min-width/max-width',
    },
    {
        nome: 'min()/max() em valor',
        desde: 79,
        regex: /:\s*[^;{}]*[\s(]m(in|ax)\(\s*[^;{}]*,/,
        saida: 'use min-width/max-width, que são propriedades e não funções',
    },
    {
        nome: ':is()',
        desde: 88,
        regex: /:is\(/,
        saida: 'escreva os seletores separados por vírgula',
    },
    {
        nome: ':where()',
        desde: 88,
        regex: /:where\(/,
        saida: 'escreva os seletores separados por vírgula',
    },
    {
        nome: 'content-visibility',
        desde: 85,
        regex: /(^|[;{\s])content-visibility\s*:/,
        saida: 'remova — não há equivalente; o ganho não existe em TV velha',
    },
    {
        nome: 'color-mix()',
        desde: 111,
        regex: /color-mix\(/,
        saida: 'calcule a cor final e escreva o hex',
    },
    {
        nome: 'text-wrap',
        desde: 114,
        regex: /(^|[;{\s])text-wrap\s*:/,
        saida: 'remova — é só refinamento tipográfico',
    },
    {
        nome: ':has()',
        desde: 105,
        regex: /:has\(/,
        saida: 'decida no React e ponha uma classe no pai',
    },
    {
        nome: '@container',
        desde: 105,
        regex: /@container/,
        saida: 'use media query, ou decida o tamanho no componente',
    },
    {
        nome: 'unidade de viewport dinâmica (dvh/svh/lvh)',
        desde: 108,
        regex: /:\s*[^;{}]*\d(dvh|svh|lvh|dvw|svw|lvw)\b/,
        saida: 'use vh/vw — a TV não tem barra de navegador que some',
    },
    {
        nome: 'propriedade lógica (inline/block)',
        desde: 87,
        regex: /(^|[;{\s])(inset|margin|padding|border)-(inline|block)(-(start|end))?\s*:|(^|[;{\s])(inline|block)-size\s*:/,
        saida: 'use a versão física: top/right/bottom/left, width/height',
    },
    {
        nome: '@layer',
        desde: 99,
        regex: /@layer/,
        saida: 'ordene as regras à mão — a cascata do 69 não conhece camadas',
    },
    {
        nome: ':focus-visible',
        desde: 86,
        regex: /:focus-visible/,
        saida: 'este app pinta o foco por classe (.tv-focused); use ela, senão o foco SOME na TV',
    },
    {
        nome: 'accent-color',
        desde: 93,
        regex: /(^|[;{\s])accent-color\s*:/,
        saida: 'estilize o controle você mesmo',
    },
    {
        nome: '::backdrop',
        desde: 37,
        regex: /::backdrop/,
        saida: 'o <dialog> nativo não é usado no app; pinte um fundo próprio',
        // (fica na lista porque `dialog` + `::backdrop` é o reflexo de quem
        // vem do navegador moderno, e no Tizen o showModal simplesmente falha)
    },
];

/**
 * Grades de CARDS (filmes, séries, canais). `repeat(N, 1fr)` vale
 * `minmax(auto, 1fr)`: a coluna nunca fica menor que o conteúdo, e o título
 * `nowrap` de um card alarga a dele — capas de alturas diferentes e a 6ª
 * coluna fora da tela, no Chromium de qualquer idade. Outras grades (.quick-grid,
 * .home-stats) usam `1fr` de propósito e ficam de fora.
 */
const GRADE_DE_CARDS = /\.(movies|series|channels|cards)-grid\b/;
const COLUNAS_SEM_PISO = /grid-template-columns\s*:\s*repeat\(\s*\d+\s*,\s*1fr\s*\)/;

/** Arquivos que EXISTEM para compensar a falta de suporte. */
const FALLBACKS = {
    gap: 'flex-gap-fallback.css',
    aspectRatio: 'aspect-ratio-fallback.css',
};

function arquivosCss(dir) {
    return readdirSync(dir).flatMap(nome => {
        const caminho = join(dir, nome);
        if (statSync(caminho).isDirectory()) return arquivosCss(caminho);
        return nome.endsWith('.css') ? [caminho] : [];
    });
}

/** O fallback cobre este seletor? Basta a primeira alternativa da lista. */
function cobre(textoFallback, seletor, prefixo) {
    return seletor.split(',').some(parte => {
        const alvo = parte.trim();
        return alvo && textoFallback.includes(`${prefixo}${alvo}`);
    });
}

/**
 * Só o conteúdo dos blocos <style> de um HTML; o resto vira linha em branco,
 * para a linha do erro continuar sendo a do arquivo.
 */
function linhasDosBlocosStyle(html) {
    let dentro = false;
    return html.split('\n').map(linha => {
        let texto = '';
        let resto = linha;
        while (resto !== '') {
            if (dentro) {
                const fim = resto.search(/<\/style>/i);
                texto += fim === -1 ? resto : resto.slice(0, fim);
                dentro = fim === -1;
                resto = fim === -1 ? '' : resto.slice(fim + '</style>'.length);
            } else {
                const ini = resto.search(/<style[^>]*>/i);
                if (ini === -1) break;
                dentro = true;
                resto = resto.slice(ini).replace(/^<style[^>]*>/i, '');
            }
        }
        return texto;
    });
}

const erros = [];
const lista = arquivosCss(srcDir);
// Fica ao lado da pasta conferida (src/ → tizen/index.html)
const htmlDoBoot = join(srcDir, '..', 'tizen', 'index.html');
const fontes = lista.map(caminho => ({ caminho, linhas: readFileSync(caminho, 'utf8').split('\n') }));
if (existsSync(htmlDoBoot)) {
    fontes.push({ caminho: htmlDoBoot, linhas: linhasDosBlocosStyle(readFileSync(htmlDoBoot, 'utf8')) });
}
const gapFallback = readFileSync(join(srcDir, FALLBACKS.gap), 'utf8');
const arFallback = readFileSync(join(srcDir, FALLBACKS.aspectRatio), 'utf8');
const ehFallbackFile = caminho => Object.values(FALLBACKS).some(nome => caminho.endsWith(nome));

for (const { caminho, linhas } of fontes) {
    const curto = relative(root, caminho).replace(/\\/g, '/');
    const ehFallback = ehFallbackFile(caminho);
    // A tela de boot aparece quando o app NÃO carregou: a classe no-flex-gap é
    // posta pelo App e as folhas de fallback vêm no pacote, então ali nenhum
    // fallback vale
    const ehBoot = caminho === htmlDoBoot;

    // Dentro de um @supports o recurso moderno é intencional: o navegador bom
    // usa e a TV cai na regra alternativa.
    let profundidadeSupports = 0;
    let chavesNoSupports = 0;

    let seletor = '';
    let temFlex = false;
    let linhaGap = null;
    let linhaAspect = null;
    let linhaBackdrop = null;
    let temFundo = false;

    linhas.forEach((linha, i) => {
        const num = i + 1;
        const texto = linha.replace(/\/\*.*?\*\//g, '');

        if (/@supports/.test(texto)) {
            profundidadeSupports++;
            chavesNoSupports = 0;
        }
        if (profundidadeSupports > 0) {
            chavesNoSupports += (texto.match(/\{/g) || []).length;
            chavesNoSupports -= (texto.match(/\}/g) || []).length;
            if (chavesNoSupports <= 0) profundidadeSupports = 0;
        }
        const conferir = !ehFallback && profundidadeSupports === 0;

        if (conferir) {
            for (const proibido of PROIBIDOS) {
                if (proibido.regex.test(texto)) {
                    erros.push(
                        `${curto}:${num}  ${proibido.nome} chegou no Chrome ${proibido.desde}, `
                        + `a TV roda ${CHROMIUM_ALVO}\n      → ${proibido.saida}\n      ${linha.trim()}`
                    );
                }
            }
        }

        if (!ehFallback && COLUNAS_SEM_PISO.test(texto) && GRADE_DE_CARDS.test(seletor)) {
            erros.push(
                `${curto}:${num}  repeat(N, 1fr) em grade de cards: a coluna cresce até caber o título\n`
                + `      → use repeat(N, minmax(0, 1fr)); as reticências do título passam a funcionar\n      ${linha.trim()}`
            );
        }

        // ---- rastreio de regra, pros compensáveis ----
        const abre = texto.match(/^([^{}]*[^{}\s])\s*\{\s*$/);
        if (abre) {
            seletor = abre[1].trim();
            temFlex = false;
            linhaGap = null;
            linhaAspect = null;
            linhaBackdrop = null;
            temFundo = false;
        }
        if (/display\s*:\s*(inline-)?flex/.test(texto)) temFlex = true;
        // gap: 0 não separa nada — não precisa de compensação
        if (/(^|[;{\s])(gap|row-gap|column-gap)\s*:/.test(texto)
            && !/:\s*0(px|rem|em|%)?\s*(;|$)/.test(texto)) linhaGap = num;
        if (/(^|[;{\s])aspect-ratio\s*:/.test(texto)) linhaAspect = num;
        // `backdrop-filter` chegou no Chrome 76: no 69 ele nao embaca NADA. Isso
        // so e aceitavel se a regra pinta um fundo proprio — senao o elemento
        // fica transparente e o texto cai em cima da arte de fundo.
        if (/(^|[;{\s])(-webkit-)?backdrop-filter\s*:/.test(texto) && linhaBackdrop === null) linhaBackdrop = num;
        if (/(^|[;{\s])background(-color|-image)?\s*:/.test(texto)
            && !/:\s*(none|transparent|inherit|initial|unset)\s*(;|$)/.test(texto)) temFundo = true;

        if (/\}/.test(texto) && seletor) {
            // `gap` em GRID funciona desde o Chrome 66; só flex precisa disto
            if (conferir && temFlex && linhaGap !== null
                && (ehBoot || !cobre(gapFallback, seletor, '.no-flex-gap '))) {
                erros.push(
                    `${curto}:${linhaGap}  gap em flexbox sem fallback (chegou no Chrome 84, `
                    + `a TV roda ${CHROMIUM_ALVO})\n      → `
                    + (ehBoot
                        ? 'use margin: o fallback não carrega nesta tela'
                        : `acrescente \`html.no-flex-gap ${seletor.split(',')[0].trim()}\` em src/${FALLBACKS.gap}`)
                );
            }
            if (conferir && linhaBackdrop !== null && !temFundo) {
                erros.push(
                    `${curto}:${linhaBackdrop}  backdrop-filter sem fundo proprio (chegou no Chrome 76, `
                    + `a TV roda ${CHROMIUM_ALVO})
      → a regra \`${seletor.split(',')[0].trim()}\` precisa de um `
                    + `\`background\` opaco o bastante pro texto ler sem o desfoque`
                );
            }
            if (conferir && linhaAspect !== null && (ehBoot || !cobre(arFallback, seletor, ''))) {
                erros.push(
                    `${curto}:${linhaAspect}  aspect-ratio sem fallback (chegou no Chrome 88, `
                    + `a TV roda ${CHROMIUM_ALVO})\n      → `
                    + (ehBoot
                        ? 'use altura explícita: o fallback não carrega nesta tela'
                        : `acrescente \`${seletor.split(',')[0].trim()}\` com altura explícita em src/${FALLBACKS.aspectRatio}`)
                );
            }
            seletor = '';
            temFlex = false;
            linhaGap = null;
            linhaAspect = null;
        }
    });
}

// ---- @keyframes com o mesmo nome e conteúdo diferente ----
// O nome é global no bundle e vale a ÚLTIMA definição: o logo das boas-vindas
// piscava inteiro porque o `pulse` do player (opacidade) vencia o da tela, e o
// ponto da categoria ativa encolhia pela mesma razão. Cópia IDÊNTICA não faz mal
// (spin, shimmer, fadeIn); o que o guarda barra é a que DIFERE.
function corpoDoKeyframes(texto, abre) {
    let fundo = 1;
    let i = abre;
    while (fundo > 0 && i < texto.length) {
        if (texto[i] === '{') fundo++;
        else if (texto[i] === '}') fundo--;
        i++;
    }
    return texto.slice(abre, i - 1).replace(/\s+/g, '');
}
const keyframes = new Map();
for (const caminho of lista) {
    const curto = relative(root, caminho).replace(/\\/g, '/');
    const texto = readFileSync(caminho, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of texto.matchAll(/@(?:-webkit-)?keyframes\s+([\w-]+)\s*\{/g)) {
        const corpo = corpoDoKeyframes(texto, m.index + m[0].length);
        if (!keyframes.has(m[1])) keyframes.set(m[1], []);
        keyframes.get(m[1]).push({ curto, corpo });
    }
}
for (const [nome, defs] of keyframes) {
    if (new Set(defs.map(d => d.corpo)).size > 1) {
        erros.push(
            `@keyframes ${nome} definido com conteúdo diferente em ${defs.map(d => d.curto).join(', ')}\n`
            + '      → o nome é global no bundle e vale o último: dê a cada tela o seu (ex.: welcomeLogoPulse)'
        );
    }
}

console.log(`CSS conferido contra Chromium ${CHROMIUM_ALVO}: ${fontes.length} arquivo(s).`);
if (erros.length > 0) {
    console.error(`\n${erros.length} problema(s) de compatibilidade:\n`);
    for (const erro of erros) console.error(`  ${erro}\n`);
    console.error('Estes recursos NÃO quebram o build e NÃO aparecem no navegador —');
    console.error('eles só somem na TV, como layout torto. Por isso a checagem existe.\n');
    process.exit(1);
}
console.log('Nenhum recurso fora do alcance da TV.');
