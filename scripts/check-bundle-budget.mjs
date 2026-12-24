// Orçamento de tamanho do bundle.
//
// Numa TV de 2019 (1 GB de RAM, CPU de celular de 2015) o custo de um bundle
// grande não é a rede: é o tempo de PARSE e a memória do heap. O app já saiu
// uma vez com 31 KB de polyfill órfão e uma vez com o bundle inteiro num
// arquivo só, e nenhuma das duas coisas apareceu em lugar nenhum — build
// verde, navegador rápido, TV lenta.
//
// O teto abaixo é o tamanho de HOJE arredondado pra cima. Ele não existe pra
// ser bonito: existe pra que um `npm i <coisa-grande>` apareça no CI como uma
// falha, e não daqui a três meses como "a TV ficou lenta".
//
//   node scripts/check-bundle-budget.mjs [dist-tizen/assets]
//   node scripts/check-bundle-budget.mjs --gravar-baseline   (grava os bytes de hoje)
//
// Além do teto, o script compara cada arquivo com scripts/bundle-baseline.json
// (bytes exatos, versionado) e imprime a diferença: é como se vê QUEM cresceu
// sem depender de anotação à mão aqui embaixo. A diferença nunca reprova; só o
// teto reprova. Regrave o baseline quando o crescimento for aceito.

import { readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import { diferencaDeBaseline } from './tizen-guardas.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const gravarBaseline = args.includes('--gravar-baseline');
const pastaArg = args.find(a => !a.startsWith('--'));
const alvo = join(root, pastaArg || join('dist-tizen', 'assets'));
const caminhoBaseline = join(root, 'scripts', 'bundle-baseline.json');

/**
 * Tetos em KB (tamanho real do arquivo, que é o que a TV lê do disco;
 * o .wgt é instalado descompactado).
 */
// Medido em 21/08/2026: index.js 980 KB, polyfills.js 119 KB, style.css 141 KB.
// Os tetos são esses valores com ~5% de folga — apertado de propósito.
const ORCAMENTO = {
    /** Soma de todo JS. */
    jsTotal: 1145,
    /**
     * O maior arquivo isolado — é ele que trava a thread principal no parse.
     *
     * 1030 → 1036 (e jsTotal 1150 → 1155) em 25/09/2026, leva T4 da TV: a main
     * media 1054840 bytes, sem folga, e quatro itens da leva cabem juntos aqui —
     * janela da grade de Filmes (T020, ~0,6 KB), cache de boot de Filmes e
     * Séries (T118, ~3 KB), reconexão de filme/episódio (T121, ~0,5 KB) e o
     * aviso de série sem episódio (T135, ~0,7 KB). Medido com os quatro juntos:
     * index.js 1060047 bytes (1035,2 KB), JS total 1153,7 KB. Os quatro PRs
     * levam ESTE MESMO trecho, pra entrarem em qualquer ordem sem conflito.
     *
     * 1036 → 1038 (e jsTotal 1155 → 1157) no mesmo dia, pro par que ficou do
     * re-run da leva: barra A-Z e CH± em Séries (T023, ~1,3 KB) e a sinopse
     * inteira da ficha (T115, ~0,9 KB). Medido com os dois juntos: index.js
     * 1062195 bytes (1037,3 KB). Os dois PRs levam este mesmo trecho.
     *
     * 1038 → 1075 (e jsTotal 1157 → 1145) ao acertar o alvo do build (item 82):
     * o plugin-legacy ignorava o Chromium 69 e mandava ~64 KB de remendo para
     * Chrome 64/Safari 12 (o JS total caiu de 1156 para ~1092 KB). O teto NAO
     * volta aos ~5% de folga da regra original de proposito: vem em seguida uma
     * leva de cerca de 90 correcoes, que somam por volta de 25 KB ao index.js,
     * e subir o teto a cada PR esconde quem cresceu. Quem cresce agora ve a
     * diferenca contra o baseline impressa abaixo.
     *
     * 1075 → 1105 (e jsTotal 1145 → 1175) em 23/12/2026, na reta final da mesma
     * leva. A main mede 1068 KB (total 1136) e as frentes que faltam somam mais
     * do que a folga: dados separados por provedor (~9 KB), 'Quem está
     * assistindo?' e Guia de Voz (~6 KB), ocultos no Kids e busca (~6 KB) e a
     * reconexão do player refeita com a tela dela (estimativa de ~12 KB). Um
     * aumento só, com o motivo aqui, em vez de um por PR. Se precisar de espaço
     * de novo, o maior bloco é o hls.js: ele traz DRM, CMCD e interstitials, que
     * o app não usa — cortar isso vale mais do que subir este número outra vez.
     *
     * 1105 → 1050 (e jsTotal 1175 → 1120) logo depois: o corte foi feito
     * (scripts/hls-enxuto.mjs) e o index.js caiu de 1084 para 998 KB. A folga que
     * sobra é para o que ainda falta da mesma leva: provedores, player e catálogo.
     *
     * 1050 → 1075 (e jsTotal 1120 → 1145) em 24/12/2026, com a interface inteira
     * em quatro idiomas (PR 96): +34 KB no index.js, que são os nomes das 922
     * chaves (na tabela e em cada chamada) mais as frases curtas que viraram
     * plural. Inglês, espanhol e alemão somam 130 KB e NÃO entram aqui: ver
     * `idioma`, abaixo.
     */
    maiorJs: 1075,
    /**
     * O maior arquivo de idioma (assets/idioma-<sigla>.js). Fica FORA do JS total:
     * a TV lê no máximo um deles, o do idioma escolhido, e o português já vai no
     * index.js (scripts/idiomas-separados.mjs).
     */
    idioma: 60,
    /** Todo o CSS. */
    cssTotal: 160,
};

if (!existsSync(alvo)) {
    console.error(`Sem build para conferir: ${alvo}`);
    console.error('Rode `npm run build:tizen` antes.');
    process.exit(1);
}

const kb = bytes => Math.round(bytes / 1024);
const arquivos = readdirSync(alvo)
    .filter(nome => /\.(js|css)$/.test(nome))
    .map(nome => {
        const caminho = join(alvo, nome);
        const size = statSync(caminho).size;
        return { nome, size, gzip: gzipSync(readFileSync(caminho)).length };
    })
    .sort((a, b) => b.size - a.size);

const js = arquivos.filter(f => f.nome.endsWith('.js'));
const css = arquivos.filter(f => f.nome.endsWith('.css'));
const idiomas = js.filter(f => /^idioma-/.test(f.nome));
const somaJs = js.filter(f => !idiomas.includes(f)).reduce((total, f) => total + f.size, 0);
const somaCss = css.reduce((total, f) => total + f.size, 0);
const maiorJs = js.length > 0 ? js[0].size : 0;

console.log(`\nBundle em ${process.argv[2] || 'dist-tizen/assets'}:`);
for (const f of arquivos) {
    console.log(`  ${String(kb(f.size)).padStart(5)} KB  (${String(kb(f.gzip)).padStart(4)} KB gz)  ${f.nome}`);
}

const medidas = [
    { rotulo: 'JS total', valor: kb(somaJs), teto: ORCAMENTO.jsTotal },
    { rotulo: 'maior JS', valor: kb(maiorJs), teto: ORCAMENTO.maiorJs },
    { rotulo: 'idioma', valor: kb(idiomas.length > 0 ? idiomas[0].size : 0), teto: ORCAMENTO.idioma },
    { rotulo: 'CSS total', valor: kb(somaCss), teto: ORCAMENTO.cssTotal },
];

if (gravarBaseline) {
    const bytes = Object.fromEntries(arquivos.map(f => [f.nome, f.size]).sort((a, b) => a[0].localeCompare(b[0])));
    writeFileSync(caminhoBaseline, JSON.stringify(bytes, null, 4) + '\n', 'utf8');
    console.log(`\nBaseline gravado em scripts/bundle-baseline.json (${arquivos.length} arquivos).`);
} else if (existsSync(caminhoBaseline)) {
    const baseline = JSON.parse(readFileSync(caminhoBaseline, 'utf8'));
    const atual = Object.fromEntries(arquivos.map(f => [f.nome, f.size]));
    const diferenca = diferencaDeBaseline(atual, baseline);
    console.log('\nContra o baseline (scripts/bundle-baseline.json):');
    if (diferenca.length === 0) console.log('  igual ao baseline.');
    for (const linha of diferenca) console.log(`  ${linha}`);
}

console.log('');
let estourou = false;
for (const m of medidas) {
    const folga = m.teto - m.valor;
    const marca = folga < 0 ? 'ESTOUROU' : `folga ${folga} KB`;
    console.log(`  ${m.rotulo.padEnd(10)} ${String(m.valor).padStart(5)} KB / ${m.teto} KB  ${marca}`);
    if (folga < 0) estourou = true;
}

if (estourou) {
    console.error('\nO orçamento de bundle estourou.');
    console.error('Se o crescimento for legítimo, suba o teto em scripts/check-bundle-budget.mjs');
    console.error('DE PROPÓSITO e no mesmo commit — é isso que torna o aumento visível.\n');
    process.exit(1);
}
console.log('\nDentro do orçamento.\n');
