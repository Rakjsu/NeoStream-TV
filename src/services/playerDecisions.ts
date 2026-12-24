// As três decisões do player que não dependem de DOM, de HLS.js nem de tempo.
//
// Elas viviam dentro de handlers de evento (`hls.on(ERROR)`, o `useCallback` do
// backoff, o `MANIFEST_PARSED`), onde nenhuma delas podia ser exercitada sem
// uma TV, um provedor e uma queda de rede na hora certa. Cada uma já causou um
// bug de verdade — e cada uma agora tem teste.

// 'forbidden' (403) e 'codec' (a TV não toca este stream) são definitivos como
// 'notfound', mas cada um com a sua mensagem: citar "404" num 403 despista.
export type StreamErrorCause = 'notfound' | 'forbidden' | 'network' | 'media' | 'codec' | 'fatal';

/** Quantas reconexões antes de desistir e passar pro failover de variante. */
export const MAX_RECONNECT_ATTEMPTS = 4;

/**
 * Que tipo de falha é esta?
 *
 * 404/403 é o provedor dizendo "este canal não existe NESTA url": insistir só
 * gasta os ~30s do backoff antes de tentar a variante seguinte, que é a que
 * pode de fato funcionar.
 */
export function classifyStreamError(
    tipo: 'network' | 'media' | 'other',
    status?: number
): StreamErrorCause {
    if (tipo === 'network') {
        if (status === 403) return 'forbidden';
        return status === 404 ? 'notfound' : 'network';
    }
    if (tipo === 'media') return 'media';
    return 'fatal';
}

/** A causa dispensa tentar de novo? */
export function isTerminalCause(cause: StreamErrorCause | 'stall'): boolean {
    return cause === 'notfound' || cause === 'forbidden' || cause === 'codec';
}

/**
 * Erros de mídia que recuperar não adianta: o codec que o manifesto declara
 * (ou que o buffer recusou) a TV não toca. Insistir repetiria o mesmo erro
 * para sempre; o certo é passar logo para a variante seguinte.
 */
export function ehErroDeCodec(detalhe: string | undefined): boolean {
    return detalhe === 'manifestIncompatibleCodecsError'
        || detalhe === 'bufferIncompatibleCodecsError'
        || detalhe === 'bufferAddCodecError';
}

/**
 * Erro fatal do hls.js -> causa. 404 e 403 só significam "o canal não existe
 * aqui" em erro de REDE; no de mídia o trecho chegou. Qualquer outro tipo
 * fatal (mux, chaves, etc.) é 'fatal'.
 */
export function classificarHls(
    dados: { type?: string; details?: string; response?: { code?: number } | undefined },
    tipos: { NETWORK_ERROR: string; MEDIA_ERROR: string }
): StreamErrorCause {
    if (dados.type === tipos.NETWORK_ERROR) return classifyStreamError('network', dados.response?.code);
    if (dados.type === tipos.MEDIA_ERROR) return ehErroDeCodec(dados.details) ? 'codec' : 'media';
    return 'fatal';
}

/**
 * Erro do próprio <video> — fonte direta (filme/episódio .mp4/.mkv), que não
 * passa pelo hls.js e portanto nunca chega ao `hls.on(ERROR)` (T121).
 *
 * Códigos do MediaError: 1 ABORTED, 2 NETWORK, 3 DECODE, 4 SRC_NOT_SUPPORTED.
 * O 4 é ambíguo no Chromium: é o que ele dá tanto pra arquivo inexistente /
 * formato que a TV não toca quanto pra falha de rede AO ABRIR. Se o mesmo src
 * já chegou a carregar (`jaCarregou`), o arquivo existe e o formato serve —
 * o 4 numa reabertura é rede fora, e vale tentar de novo.
 *
 * `null` = não é falha (1: troca de src ou fechar abortou o download).
 */
export function classifyMediaElementError(
    error: { code: number } | null,
    jaCarregou: boolean
): StreamErrorCause | null {
    const code = error ? error.code : 0;
    if (code === 3) return 'media';
    if (code !== 2 && code !== 4) return null;
    return code === 2 || jaCarregou ? 'network' : 'notfound';
}

/**
 * Espera antes da próxima tentativa: 2s, 4s, 8s, 16s (e trava em 16s).
 * O teto importa — sem ele a quinta tentativa esperaria 32s numa tela que só
 * diz "Reconectando…".
 */
export function reconnectDelayMs(attempt: number): number {
    const n = Math.max(1, Math.floor(attempt));
    return Math.min(16000, 2000 * Math.pow(2, n - 1));
}

export interface NivelDeQualidade {
    index: number;
    /** 0 = o manifesto NÃO declarou RESOLUTION (comum em Xtream) */
    height: number;
}

/**
 * Qual nível travar quando o usuário definiu um teto de qualidade.
 * Devolve `null` para "não trave nada".
 *
 * BUG REAL (R5): a versão antiga filtrava `height <= cap` sobre TODOS os
 * níveis. Como `height === 0` significa "o manifesto não declarou", e não "é
 * minúsculo", qualquer canal sem RESOLUTION declarada era travado na PIOR
 * variante do provedor — e o usuário via 240p num teto de 1080p.
 */
export function chooseCappedLevel(
    levels: readonly NivelDeQualidade[],
    cap: number
): number | null {
    if (cap <= 0) return null;
    const declarados = levels.filter(nivel => nivel.height > 0);
    // Sem NENHUMA altura declarada não há o que comparar: aplicar teto aqui
    // seria escolher às cegas
    if (declarados.length === 0) return null;

    const cabem = declarados.filter(nivel => nivel.height <= cap);
    const escolhido = cabem.length > 0
        // o melhor que cabe
        ? cabem.reduce((melhor, nivel) => (nivel.height > melhor.height ? nivel : melhor))
        // nada cabe: a MENOR das declaradas é o mais perto do que se pediu
        : declarados.reduce((melhor, nivel) => (nivel.height < melhor.height ? nivel : melhor));
    return escolhido.index;
}
