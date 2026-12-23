// Certificado de autor e limpeza do pacote anterior. Só node:*, sem acorn,
// para o package-tizen.mjs poder importar daqui.

import { X509Certificate } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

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

/**
 * Aviso sobre o certificado do ÚLTIMO pacote assinado. O build apaga o
 * tizen/.buildResult (que é onde o Tizen grava a assinatura), então a validade
 * é guardada numa cópia em .sign/ (fora do git) antes disso; sem ela, só o
 * primeiro build depois de empacotar avisaria. Nunca lança: avisar é cortesia.
 */
export function avisoDoUltimoPacote(raiz, agora = new Date()) {
    const viva = join(raiz, 'tizen', '.buildResult', 'author-signature.xml');
    const copia = join(raiz, '.sign', 'ultimo-author-signature.xml');
    try {
        if (existsSync(viva)) {
            mkdirSync(dirname(copia), { recursive: true });
            copyFileSync(viva, copia);
        }
        const arquivo = existsSync(viva) ? viva : existsSync(copia) ? copia : null;
        if (!arquivo) return null;
        return avisoDeCertificado(validadeDoCertificado(readFileSync(arquivo, 'utf8'), agora));
    } catch {
        return null;
    }
}

/**
 * Apaga o que um empacotamento ANTERIOR deixou: o .buildResult (cópia do
 * tizen/ de outro dia), as assinaturas (cobrem arquivos que o build de hoje
 * não gera) e o .wgt de destino. Roda ANTES do build: se tsc ou vite falharem,
 * o `install` não encontra um pacote velho que parece o de hoje.
 */
export function limparPacoteVelho(raiz) {
    const tizenDir = join(raiz, 'tizen');
    rmSync(join(tizenDir, '.buildResult'), { recursive: true, force: true });
    rmSync(join(raiz, 'build-tizen', 'NeoStreamTV.wgt'), { force: true });
    if (!existsSync(tizenDir)) return;
    for (const nome of readdirSync(tizenDir)) {
        if (/^(author-signature|signature\d*)\.xml$/.test(nome)) rmSync(join(tizenDir, nome), { force: true });
    }
}
