// Conferências do empacotamento Tizen que não dependem do disco: ficam aqui,
// separadas do build-tizen.mjs, para o vitest poder exercitá-las com texto.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'acorn';

/** O Chromium 69 (Tizen 5.5) entende tudo do ES2019; ?. e ?? são do Chrome 80. */
export const ECMA_DA_TV = 2019;

/**
 * O JS cabe no Chromium 69? Devolve null se sim, ou onde o parser tropeçou.
 * Roda no que o build GEROU, não no código-fonte: é o único jeito de pegar um
 * `?.` que escapou porque o alvo do Vite foi trocado em silêncio.
 */
export function erroDeSintaxe(codigo) {
    try {
        parse(codigo, { ecmaVersion: ECMA_DA_TV, sourceType: 'script' });
        return null;
    } catch (erro) {
        const { line, column } = erro.loc ?? {};
        return { mensagem: String(erro.message).replace(/\s*\(\d+:\d+\)$/, ''), linha: line, coluna: column };
    }
}

/** Corpo de cada <script> sem src: o index.html do Tizen é escrito à mão. */
export function scriptsInline(html) {
    const achados = [];
    for (const m of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
        if (/\ssrc\s*=/i.test(m[1] ?? '')) continue;
        if (m[2].trim() === '') continue;
        // Linha do <script> no HTML, para a mensagem apontar o lugar certo.
        const linhaInicial = html.slice(0, m.index).split('\n').length;
        achados.push({ codigo: m[2], linhaInicial });
    }
    return achados;
}

/**
 * Sintaxe de TUDO o que irá para a TV: os .js de uma pasta (assets) e os
 * <script> escritos à mão no index.html. Devolve uma mensagem por problema.
 */
export function errosDeSintaxeDoPacote(pastaAssets, html) {
    const alvos = readdirSync(pastaAssets)
        .filter(nome => nome.endsWith('.js'))
        .map(nome => ({ nome: `tizen/assets/${nome}`, codigo: readFileSync(join(pastaAssets, nome), 'utf8'), linhaInicial: 1 }));
    scriptsInline(html).forEach(({ codigo, linhaInicial }, i) =>
        alvos.push({ nome: `tizen/index.html (script inline ${i + 1})`, codigo, linhaInicial })
    );
    const erros = [];
    for (const alvo of alvos) {
        const erro = erroDeSintaxe(alvo.codigo);
        if (erro) {
            erros.push(`${alvo.nome} nao e JavaScript ES${ECMA_DA_TV}: ${erro.mensagem} (linha ${erro.linha + alvo.linhaInicial - 1}, coluna ${erro.coluna})`);
        }
    }
    return { lidos: alvos.length, erros };
}

/** Linhas "arquivo  antes → depois (+delta)" para o que mudou em relação ao baseline. */
export function diferencaDeBaseline(atual, baseline) {
    const nomes = [...new Set([...Object.keys(atual), ...Object.keys(baseline)])].sort();
    const linhas = [];
    for (const nome of nomes) {
        const antes = baseline[nome];
        const depois = atual[nome];
        if (antes === depois) continue;
        if (antes === undefined) linhas.push(`${nome}: novo, ${depois} bytes`);
        else if (depois === undefined) linhas.push(`${nome}: removido (eram ${antes} bytes)`);
        else {
            const delta = depois - antes;
            linhas.push(`${nome}: ${antes} -> ${depois} bytes (${delta > 0 ? '+' : ''}${delta})`);
        }
    }
    return linhas;
}
