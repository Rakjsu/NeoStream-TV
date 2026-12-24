// EPG sob demanda via get_short_epg do Xtream (leve — por canal), com cache.
// Estratégia da matriz de paridade: nada de xmltv.php inteiro numa TV de 1GB.
// Os campos title/description vêm em base64 (UTF-8).

import { api, aoLimparCacheDeCatalogo } from './api';

export interface EpgProgram {
    title: string;
    description: string;
    /** epoch em ms */
    start: number;
    /** epoch em ms */
    end: number;
    /** o provedor tem este programa no arquivo (catch-up)? */
    hasArchive?: boolean;
}

// Ajuste de fuso do EPG (item 15): provedores erram o fuso dos timestamps.
// Persistido por playlist ativa; aplicado em TODO parse.
import { playlistService } from './playlistService';

const EPG_OFFSET_PREFIX = 'neostream_epg_offset_';

export const epgOffset = {
    key(): string {
        return EPG_OFFSET_PREFIX + (playlistService.getActiveId() || 'default');
    },
    get(): number {
        const raw = Number(localStorage.getItem(this.key()));
        return Number.isFinite(raw) ? Math.max(-12, Math.min(12, raw)) : 0;
    },
    set(hours: number): void {
        try {
            const clamped = Math.max(-12, Math.min(12, Math.round(hours)));
            if (clamped === 0) localStorage.removeItem(this.key());
            else localStorage.setItem(this.key(), String(clamped));
        } catch { /* quota */ }
        cache.clear();
        dayCache.clear();
    },
};

export interface ChannelEpg {
    now: EpgProgram | null;
    next: EpgProgram | null;
    programs: EpgProgram[];
}

interface ShortEpgListing {
    title?: string;
    description?: string;
    start_timestamp?: string | number;
    stop_timestamp?: string | number;
    start?: string;
    end?: string;
    stop?: string;
    has_archive?: number | string;
}

interface ShortEpgResponse {
    epg_listings?: ShortEpgListing[];
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX = 80; // teto de canais em memória (TV com pouca RAM)

// `limit` faz parte da identidade da entrada: o painel de jogos pede 40
// programas e o cache respondia com os 6 da ficha do canal — sem erro, sem
// aviso, só eventos faltando.
const cache = new Map<number, { at: number; limit: number; data: ChannelEpg }>();
// Agenda do dia (get_simple_data_table) — mais pesada, TTL maior, cap menor
const DAY_TTL_MS = 10 * 60 * 1000;
const dayCache = new Map<number, { at: number; programs: EpgProgram[] }>();
// Dedupe de requisições em voo: ficha + player pedem o MESMO canal no mesmo
// ciclo (playChannel seta os dois estados juntos) — sem isso são 2 fetches.
// A chave leva o `limit`, como o cache: sem ele o painel de jogos (12) herdava
// a resposta curta da ficha (6) que ainda estava no ar e a gravava no cache.
const inflight = new Map<string, Promise<ChannelEpg>>();
// Idem pra agenda do dia: o guia pede o mesmo canal de novo a cada rodada da
// faixa, e o pedido anterior ainda está no ar (só o que JÁ chegou ia pro cache).
const dayInflight = new Map<number, Promise<EpgProgram[]>>();
// Sobe a cada clearCache. Resposta que saiu pra rede numa geração e voltou
// noutra (troca de conta no meio) é da conta ANTERIOR: devolve a quem pediu,
// mas não grava — senão o cache recém-limpo nascia com o EPG do provedor velho.
let geracao = 0;

function decodeBase64Utf8(value: string): string {
    try {
        const bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0));
        return new TextDecoder('utf-8').decode(bytes);
    } catch {
        return value;
    }
}

function toMs(listing: ShortEpgListing, field: 'start' | 'stop'): number {
    const ts = field === 'start' ? listing.start_timestamp : listing.stop_timestamp;
    const numeric = Number(ts);
    if (numeric > 0) return numeric * 1000;
    // Fallback pro formato "YYYY-MM-DD HH:MM:SS". Sem sufixo de fuso, o
    // Date.parse interpreta no fuso da TV — e painel na Europa atendendo
    // usuário no Brasil é combinação comuníssima em IPTV, o que deslocava a
    // agenda inteira em horas. O app JÁ conhece o offset do provedor (aprendido
    // no login pelo par time_now/timestamp_now): lê como UTC e aplica.
    const raw = field === 'start' ? listing.start : (listing.end || listing.stop);
    if (raw) {
        const comoUtc = Date.parse(raw.replace(' ', 'T') + 'Z');
        if (!Number.isNaN(comoUtc)) return comoUtc - api.getProviderOffsetMs();
        const local = Date.parse(raw.replace(' ', 'T'));
        if (!Number.isNaN(local)) return local;
    }
    return 0;
}

function parseListings(data: ShortEpgResponse): EpgProgram[] {
    const listings = Array.isArray(data?.epg_listings) ? data.epg_listings : [];
    const offsetMs = epgOffset.get() * 3600 * 1000;
    return listings
        .map(listing => ({
            title: listing.title ? decodeBase64Utf8(listing.title) : '',
            description: listing.description ? decodeBase64Utf8(listing.description) : '',
            start: toMs(listing, 'start') + offsetMs,
            end: toMs(listing, 'stop') + offsetMs,
            // Ausente fica undefined: consumidores tratam "desconhecido" como
            // reproduzível quando o CANAL tem tv_archive (forks XUI omitem o campo)
            hasArchive: listing.has_archive === undefined ? undefined : Number(listing.has_archive) > 0,
        }))
        .filter(p => p.title && p.start > 0 && p.end > p.start)
        .sort((a, b) => a.start - b.start);
}

function classify(programs: EpgProgram[]): ChannelEpg {
    const now = Date.now();
    const current = programs.find(p => p.start <= now && p.end > now) || null;
    const upcoming = programs.find(p => p.start > now) || null;
    return { now: current, next: upcoming, programs };
}

export const epgService = {
    /** EPG do canal (agora/a seguir). Cache de 5 min; erro devolve vazio. */
    async getChannelEpg(streamId: number, limit = 6): Promise<ChannelEpg> {
        const cached = cache.get(streamId);
        if (cached && cached.limit >= limit && Date.now() - cached.at < CACHE_TTL_MS) {
            // Reclassifica com o relógio atual (o "agora" muda sem refetch).
            return classify(cached.data.programs);
        }

        const chave = `${streamId}|${limit}`;
        const pending = inflight.get(chave);
        if (pending) return pending;

        const minhaGeracao = geracao;
        const request = (async (): Promise<ChannelEpg> => {
            try {
                const data = (await api.getShortEpg(streamId, limit)) as ShortEpgResponse;
                const programs = parseListings(data);
                const result = classify(programs);
                if (minhaGeracao !== geracao) return result;

                if (cache.size >= CACHE_MAX) {
                    let oldestKey: number | null = null;
                    let oldestAt = Infinity;
                    for (const [key, entry] of cache) {
                        if (entry.at < oldestAt) { oldestAt = entry.at; oldestKey = key; }
                    }
                    if (oldestKey !== null) cache.delete(oldestKey);
                }
                cache.set(streamId, { at: Date.now(), limit, data: result });
                return result;
            } catch {
                return { now: null, next: null, programs: [] };
            } finally {
                // Depois de um clearCache o slot pode ser de um pedido da
                // conta nova pro mesmo id: esse não é nosso pra apagar.
                if (minhaGeracao === geracao) inflight.delete(chave);
            }
        })();

        inflight.set(chave, request);
        return request;
    },

    /**
     * Agenda completa do canal (passado + futuro), com has_archive.
     * Erro de rede REJEITA (e não entra no cache): devolver [] era igual a um
     * canal sem EPG, e a grade gravava o tropeço como "Sem programação".
     */
    async getDayEpg(streamId: number): Promise<EpgProgram[]> {
        const cached = dayCache.get(streamId);
        if (cached && Date.now() - cached.at < DAY_TTL_MS) return cached.programs;
        const pending = dayInflight.get(streamId);
        if (pending) return pending;
        const minhaGeracao = geracao;
        const request = (async (): Promise<EpgProgram[]> => {
            try {
                const data = (await api.getSimpleDataTable(streamId)) as ShortEpgResponse;
                const programs = parseListings(data);
                if (minhaGeracao !== geracao) return programs;
                if (dayCache.size >= 20) {
                    const oldest = [...dayCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
                    if (oldest) dayCache.delete(oldest[0]);
                }
                dayCache.set(streamId, { at: Date.now(), programs });
                return programs;
            } finally {
                // Depois de um clearCache o slot pode ser da conta nova
                if (minhaGeracao === geracao) dayInflight.delete(streamId);
            }
        })();
        dayInflight.set(streamId, request);
        return request;
    },

    /** Percentual decorrido do programa atual (0-100) ou null. */
    progressPct(program: EpgProgram | null): number | null {
        if (!program) return null;
        const total = program.end - program.start;
        if (total <= 0) return null;
        const pct = ((Date.now() - program.start) / total) * 100;
        return Math.max(0, Math.min(100, pct));
    },

    clearCache(): void {
        geracao++;
        cache.clear();
        dayCache.clear();
        // Em voo também: o dedupe entregaria à conta nova a promessa da velha.
        inflight.clear();
        dayInflight.clear();
    },
};

// Sai junto com o catálogo (logout, troca de conta). O cache é chaveado SÓ
// pelo stream_id, e ids Xtream começam em 1 em todo provedor: sem isto a
// grade da conta nova mostrava os programas da anterior por até 10 minutos.
aoLimparCacheDeCatalogo(() => epgService.clearCache());
