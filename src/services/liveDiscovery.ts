// Descoberta na TV ao vivo (backlog itens 12, 13 e 17):
// - detector de eventos esportivos no EPG ("Jogos de hoje")
// - detecção de canais de rádio (player de áudio leve)
// - ordem manual dos favoritos (zapping do jeito do dono)

import type { EpgProgram } from './epgService';
import type { LiveStream } from '../types';
import { scopedKey } from './profileScope';
import { writeJson } from './safeStorage';
import { variantBaseName } from './channelVariants';

// ---- Jogos de hoje (item 12) ----

// "Flamengo x Vasco", "Brasil vs Argentina", "AO VIVO: Palmeiras"
const MATCH_PATTERNS = [
    /\s+x\s+/i,
    /\s+vs\.?\s+/i,
    /\bao vivo\b/i,
];

const CONFRONTO = MATCH_PATTERNS.slice(0, 2);

const SPORT_CATEGORY_HINTS = ['esporte', 'sport', 'futebol', 'football', 'dazn', 'premiere', 'espn', 'combate'];

export function isSportsCategory(categoryName: string): boolean {
    const lower = categoryName.toLowerCase();
    return SPORT_CATEGORY_HINTS.some(hint => lower.includes(hint));
}

export interface SportsEvent {
    channel: LiveStream;
    program: EpgProgram;
}

/** Programa parece um confronto esportivo? (nome com "x"/"vs"/"ao vivo") */
export function looksLikeMatch(title: string): boolean {
    if (!title || title.length < 6) return false;
    return MATCH_PATTERNS.some(pattern => pattern.test(title));
}

/** Madrugada que ainda conta como "hoje" na TV: o jogo da 0h30 é da rodada de hoje. */
const FIM_DO_DIA_HORA = 5;

const CODEC_SOLTO = /\s+(h\.?26[456]|hevc|avc)\s*$/i;

/**
 * Chave única do canal: tira o codec solto no fim ANTES da qualidade, senão
 * "ESPN FHD H265" vira "espn fhd" e não casa com "ESPN FHD" ("espn").
 */
export function chaveDeCanal(nome: string): string {
    return variantBaseName(nome.replace(CODEC_SOLTO, ''));
}

/** Um canal por chave, preferindo o que não é só a cópia em H265. Mantém a ordem. */
export function umCanalPorChave<T extends { name: string }>(canais: T[]): T[] {
    const porChave = new Map<string, T>();
    for (const canal of canais) {
        const chave = chaveDeCanal(canal.name);
        const atual = porChave.get(chave);
        if (!atual || (CODEC_SOLTO.test(atual.name) && !CODEC_SOLTO.test(canal.name))) porChave.set(chave, canal);
    }
    return Array.from(porChave.values());
}

/**
 * Eventos de HOJE ordenados por horário: o que ainda não acabou e começa até as
 * 5h do dia seguinte. O que começou ontem à noite e segue no ar entra (às 0h10
 * o jogo das 23h30 ainda está passando). O mesmo jogo em canais de qualidade
 * diferente (mesmo título e horário) aparece uma vez só.
 */
export function collectTodaysEvents(
    entries: Array<{ channel: LiveStream; programs: EpgProgram[] }>,
    nowMs: number
): SportsEvent[] {
    const hoje = new Date(nowMs);
    const dayEnd = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + 1, FIM_DO_DIA_HORA).getTime();

    const events: SportsEvent[] = [];
    const vistos = new Set<string>();
    for (const entry of entries) {
        for (const program of entry.programs) {
            if (program.end <= nowMs) continue; // já acabou
            if (program.start >= dayEnd) continue;
            if (!looksLikeMatch(program.title)) continue;
            // Só o confronto ("x"/"vs") identifica a partida entre canais. Título
            // que casou só por "ao vivo" ("Brasileirão - Ao Vivo") pode ser
            // jogo diferente em cada canal: junta apenas o mesmo canal em
            // outra qualidade ou com o codec solto no fim do nome
            const identificaPartida = CONFRONTO.some(p => p.test(program.title));
            const dono = identificaPartida ? '' : chaveDeCanal(entry.channel.name);
            const chave = `${program.title.trim().toLowerCase()}|${program.start}|${dono}`;
            if (vistos.has(chave)) continue;
            vistos.add(chave);
            events.push({ channel: entry.channel, program });
        }
    }
    events.sort((a, b) => a.program.start - b.program.start);
    return events;
}

// ---- Rádio (item 13) ----

// Fronteira de palavra é OBRIGATÓRIA: com substring, " am" casava
// "TV Amazonas", "Band Amapá", "Canal América" — canais de TV comuns
// viravam rádio e o vídeo ficava escondido atrás da tela de áudio.
// O nome é NORMALIZADO antes: sem isso, "américa" casava \bam\b porque
// o "é" acentuado conta como fronteira de palavra no regex ASCII.
const RADIO_NAME_RE = /\b(radio|fm|am)\b/;

function normalizeName(value: string): string {
    return value
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase();
}

/** Canal é de rádio? A CATEGORIA manda; o nome é fallback conservador. */
export function isRadioChannel(channel: LiveStream, categoryName?: string): boolean {
    const category = normalizeName(categoryName || '');
    if (category.includes('radio')) return true;
    // Sem categoria de rádio, só aceita nome com "radio" explícito ou sigla
    // FM/AM isolada — e nunca se o canal tem EPG (sinal de canal de TV).
    if (channel.epg_channel_id) return false;
    return RADIO_NAME_RE.test(normalizeName(channel.name || ''));
}

// ---- Ordem manual dos favoritos (item 17) ----

// Ordem dos favoritos segue o perfil (item 54)
const ORDER_KEY = () => scopedKey('neostream_fav_channel_order');

function readOrder(): number[] {
    try {
        const raw = localStorage.getItem(ORDER_KEY());
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? (parsed as unknown[]).map(Number).filter(Number.isFinite) : [];
    } catch {
        return [];
    }
}

function writeOrder(order: number[]): void {
    // Pelo safeStorage: com a quota cheia poda os caches antes de desistir
    writeJson(ORDER_KEY(), order);
}

export const favoriteOrder = {
    get(): number[] {
        return readOrder();
    },

    /**
     * Aplica a ordem salva; ids desconhecidos (favoritados depois) vão pro
     * fim na ordem original — nunca somem da lista.
     */
    apply<T extends { stream_id: number }>(channels: T[]): T[] {
        const order = readOrder();
        if (order.length === 0) return channels;
        const rank = new Map(order.map((id, index) => [id, index]));
        return [...channels].sort((a, b) => {
            const rankA = rank.get(a.stream_id);
            const rankB = rank.get(b.stream_id);
            if (rankA === undefined && rankB === undefined) return 0;
            if (rankA === undefined) return 1;
            if (rankB === undefined) return -1;
            return rankA - rankB;
        });
    },

    /** Move um canal uma posição pra cima/baixo dentro da lista dada. */
    move(currentIds: number[], streamId: number, direction: -1 | 1): number[] {
        const ids = [...currentIds];
        const index = ids.indexOf(streamId);
        const target = index + direction;
        if (index < 0 || target < 0 || target >= ids.length) return ids;
        [ids[index], ids[target]] = [ids[target], ids[index]];
        writeOrder(ids);
        return ids;
    },

    reset(): void {
        try {
            localStorage.removeItem(ORDER_KEY());
        } catch {
            // sem drama
        }
    },
};
