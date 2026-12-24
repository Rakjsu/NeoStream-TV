// Quando um programa acontece, em palavras de quem olha a TV: a hora sozinha
// faz o programa de sábado parecer o de hoje (agenda do canal, lembretes).
// Os textos saem de tt() na HORA de montar: numa constante ficariam presos ao
// idioma do boot.

import { tt, type TranslationKey } from '../i18n';

const DIAS_DA_SEMANA: readonly TranslationKey[] = [
    'aovivo_dia_0', 'aovivo_dia_1', 'aovivo_dia_2', 'aovivo_dia_3', 'aovivo_dia_4', 'aovivo_dia_5', 'aovivo_dia_6',
];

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

/** "27/09" (a ordem e o separador mudam por idioma). */
function dataCurta(d: Date): string {
    return tt('aovivo_data_curta', { d: doisDigitos(d.getDate()), m: doisDigitos(d.getMonth() + 1) });
}

/** "21:00" hoje; "27/09 21:00" em outro dia — só a hora faria sábado parecer hoje. */
export function quando(startMs: number, agora: number): string {
    if (diasDeDiferenca(startMs, agora) === 0) return hora(startMs);
    return `${dataCurta(new Date(startMs))} ${hora(startMs)}`;
}

/** "sáb 27/09": dia da semana e data. */
function diaEData(ms: number): string {
    const d = new Date(ms);
    return `${tt(DIAS_DA_SEMANA[d.getDay()])} ${dataCurta(d)}`;
}

/** Título do dia numa lista: "Hoje", "Amanhã", "Ontem" ou "sáb 27/09". */
export function rotuloDoDia(ms: number, agora: number): string {
    const diff = diasDeDiferenca(ms, agora);
    if (diff === 0) return tt('epg_today');
    if (diff === 1) return tt('aovivo_amanha');
    if (diff === -1) return tt('aovivo_ontem');
    return diaEData(ms);
}

/** Para a mensagem do lembrete: "hoje 21:00", "amanhã 21:00", "sáb 27/09 21:00". */
export function quandoPorExtenso(startMs: number, agora: number): string {
    const diff = diasDeDiferenca(startMs, agora);
    if (diff === 0) return `${tt('aovivo_hoje_min')} ${hora(startMs)}`;
    if (diff === 1) return `${tt('aovivo_amanha_min')} ${hora(startMs)}`;
    if (diff === -1) return `${tt('aovivo_ontem_min')} ${hora(startMs)}`;
    return `${diaEData(startMs)} ${hora(startMs)}`;
}

/** Chave do dia local ("2026-12-23"), pra agrupar programas por dia. */
export function chaveDoDia(ms: number): string {
    const d = new Date(ms);
    return `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;
}
