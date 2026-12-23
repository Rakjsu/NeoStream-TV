// Janela de arquivo (catch-up) do canal (T056).
//
// O painel Xtream informa em `tv_archive_duration` quantos DIAS o canal
// guarda de programas passados. Sem ler o campo, o guia carimbava "⏮ Replay"
// em tudo que o EPG trouxe, e o OK num programa de anteontem abria o player
// numa URL de timeshift que o provedor já apagou — erro genérico de player.
//
// 0/ausente/lixo = DESCONHECIDO, e desconhecido NÃO bloqueia: o catálogo
// servido do cache (stale-while-revalidate) chega sem o campo, e bloquear ali
// apagava todo replay até o fetch real voltar. Nesse caso vale o que o app já
// fazia (confiar em tv_archive + has_archive).

const DIA_MS = 86_400_000;

/** Teto de dias que a grade anda pra trás (painel com "365" não vira um ano de toques). */
const TETO_DIAS_GRADE = 7;

type ComDuracao = { tv_archive_duration?: number | string | null };

/** Dias de arquivo declarados pelo provedor; 0 = desconhecido. */
export function diasDeArquivo(canal: ComDuracao): number {
    const dias = Number(canal.tv_archive_duration);
    return Number.isFinite(dias) && dias > 0 ? dias : 0;
}

/**
 * O programa ainda está no arquivo do canal? Exige o COMEÇO dentro da janela:
 * o timeshift pede a partir do início, e um programa cujo começo já expirou
 * falha do mesmo jeito. Duração desconhecida nunca bloqueia.
 */
export function dentroDoArquivo(programa: { start: number }, canal: ComDuracao, agora: number): boolean {
    const dias = diasDeArquivo(canal);
    if (dias === 0) return true;
    return programa.start >= agora - dias * DIA_MS;
}

/** Aviso honesto no lugar do erro do player. */
export function avisoArquivoExpirado(dias: number): string {
    return dias === 1
        ? 'Este canal guarda só 1 dia de programas passados.'
        : `Este canal guarda só ${dias} dias de programas passados.`;
}

/**
 * Quantos dias a grade deixa voltar: o maior arquivo entre os canais (quem
 * guarda 3 dias precisa alcançá-los), nunca menos que o 1 dia de antes (canal
 * sem o campo continua como era) e no máximo TETO_DIAS_GRADE.
 */
export function diasAtrasDaGrade(canais: ReadonlyArray<ComDuracao>): number {
    let maior = 1;
    for (const canal of canais) {
        const dias = diasDeArquivo(canal);
        if (dias > maior) maior = dias;
    }
    return Math.min(TETO_DIAS_GRADE, Math.ceil(maior));
}
