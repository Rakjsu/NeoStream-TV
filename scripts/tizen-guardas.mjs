// Conferências do empacotamento Tizen que não dependem do disco: ficam aqui,
// separadas do build-tizen.mjs, para o vitest poder exercitá-las com texto.

import { X509Certificate } from 'node:crypto';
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

export const DIAS_DE_AVISO = 30;

/**
 * Validade do certificado de AUTOR embutido numa assinatura do Tizen
 * (author-signature.xml). Devolve null se o arquivo não tem certificado legível.
 */
export function validadeDoCertificado(xmlDaAssinatura, agora = new Date()) {
    const m = xmlDaAssinatura.match(/<X509Certificate>([\s\S]*?)<\/X509Certificate>/);
    if (!m) return null;
    let validoAte;
    try {
        const base64 = m[1].replace(/\s+/g, '');
        validoAte = new Date(new X509Certificate(Buffer.from(base64, 'base64')).validTo);
    } catch {
        return null;
    }
    if (Number.isNaN(validoAte.getTime())) return null;
    const dias = Math.floor((validoAte.getTime() - agora.getTime()) / 86400000);
    const estado = validoAte <= agora ? 'vencido' : dias < DIAS_DE_AVISO ? 'vencendo' : 'ok';
    return { validoAte, dias, estado };
}

/** Texto do aviso, ou null quando não há o que avisar. */
export function avisoDeCertificado(validade) {
    if (!validade || validade.estado === 'ok') return null;
    const quando = validade.validoAte.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
    const situacao =
        validade.estado === 'vencido'
            ? `VENCEU em ${quando}`
            : `vence em ${quando} (faltam ${validade.dias} dia(s))`;
    return (
        `AVISO: o certificado de autor do ultimo pacote assinado ${situacao}.\n` +
        '  Renove a partir do MESMO author.p12 (nunca crie um autor novo: a TV so aceita\n' +
        '  atualizar por cima com a mesma chave). Passo a passo em docs/CHECKLIST_TIZEN.md.'
    );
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
