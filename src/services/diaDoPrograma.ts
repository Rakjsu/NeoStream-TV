// Quando um programa acontece, em palavras de quem olha a TV: a hora sozinha
// faz o programa de sábado parecer o de hoje (agenda do canal, lembretes).

const DIAS_DA_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

function doisDigitos(n: number): string {
    return n.toString().padStart(2, '0');
}

/** Dias de calendário (no fuso da TV) entre `agora` e `ms`: 0 hoje, 1 amanhã, -1 ontem. */
function diasDeDiferenca(ms: number, agora: number): number {
    const dia = new Date(ms);
    const hoje = new Date(agora);
    const a = Date.UTC(dia.getFullYear(), dia.getMonth(), dia.getDate());
    const b = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
    return Math.round((a - b) / 86_400_000);
}

function hora(ms: number): string {
    const d = new Date(ms);
    return `${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`;
}

/** "21:00" hoje; "27/09 21:00" em outro dia — só a hora faria sábado parecer hoje. */
export function quando(startMs: number, agora: number): string {
    if (diasDeDiferenca(startMs, agora) === 0) return hora(startMs);
    const d = new Date(startMs);
    return `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)} ${hora(startMs)}`;
}

/** Título do dia numa lista: "Hoje", "Amanhã", "Ontem" ou "sáb 27/09". */
export function rotuloDoDia(ms: number, agora: number): string {
    const diff = diasDeDiferenca(ms, agora);
    if (diff === 0) return 'Hoje';
    if (diff === 1) return 'Amanhã';
    if (diff === -1) return 'Ontem';
    const d = new Date(ms);
    return `${DIAS_DA_SEMANA[d.getDay()]} ${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)}`;
}

/** Para a mensagem do lembrete: "hoje 21:00", "amanhã 21:00", "sáb 27/09 21:00". */
export function quandoPorExtenso(startMs: number, agora: number): string {
    const diff = diasDeDiferenca(startMs, agora);
    if (diff === 0) return `hoje ${hora(startMs)}`;
    if (diff === 1) return `amanhã ${hora(startMs)}`;
    return `${rotuloDoDia(startMs, agora).toLowerCase()} ${hora(startMs)}`;
}

/** Chave do dia local ("2026-12-23"), pra agrupar programas por dia. */
export function chaveDoDia(ms: number): string {
    const d = new Date(ms);
    return `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;
}
