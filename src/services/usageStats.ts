// Estatísticas de uso (port lite do usageStatsService do desktop):
// sessões agregadas por dia e por conteúdo em localStorage.
// Registrado pelos players via hook useWatchSession.

import { scopedKey } from './profileScope';

// Estatística de uso é por perfil (item 54): a retrospectiva do Kids
// não pode contar as horas de quem assiste no perfil principal
const KEY = () => scopedKey('neostream_usage_stats');
const MAX_DAYS = 60;
const MAX_TOP = 100;
const MIN_SESSION_SECONDS = 15;

export type UsageKind = 'live' | 'movie' | 'series';

interface UsageData {
    days: Record<string, Partial<Record<UsageKind, number>>>;
    top: Record<string, number>; // "kind|name" → segundos
    // "kind|name" → último dia visto. Mapa à parte e opcional: o formato
    // antigo (só `top`) continua valendo, entrada sem data conta como a mais
    // velha
    seen: Record<string, string>;
}

function read(): UsageData {
    try {
        const parsed = JSON.parse(localStorage.getItem(KEY()) || '{}');
        return { days: parsed.days || {}, top: parsed.top || {}, seen: parsed.seen || {} };
    } catch {
        return { days: {}, top: {}, seen: {} };
    }
}

function write(data: UsageData): void {
    try {
        localStorage.setItem(KEY(), JSON.stringify(data));
    } catch {
        // Quota cheia — melhor perder estatística do que quebrar o app
    }
}

/** Data local YYYY-MM-DD (toISOString mudaria o dia em UTC±X). */
function localDay(ms: number): string {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** `manter`: a entrada recém-gravada, que o corte nunca pode levar. */
function prune(data: UsageData, manter: string): void {
    const dayKeys = Object.keys(data.days).sort();
    while (dayKeys.length > MAX_DAYS) {
        delete data.days[dayKeys.shift() as string];
    }
    const topEntries = Object.entries(data.top);
    if (topEntries.length > MAX_TOP) {
        // Sai primeiro o que não é visto há mais tempo (sem data = o mais
        // velho; empate, o de menos segundos). Cortar pelo MENOR TEMPO matava
        // o título novo na própria gravação: ele entra com 60 s, é o menor de
        // todos e nunca chegava a acumular.
        const descartaveis = topEntries
            .filter(([key]) => key !== manter)
            .sort((a, b) => {
                const da = data.seen[a[0]] || '';
                const db = data.seen[b[0]] || '';
                return da < db ? -1 : da > db ? 1 : a[1] - b[1];
            });
        for (const [key] of descartaveis.slice(0, topEntries.length - MAX_TOP)) {
            delete data.top[key];
        }
    }
    for (const key of Object.keys(data.seen)) {
        if (data.top[key] === undefined) delete data.seen[key];
    }
}

export interface UsageSummary {
    totalSeconds: number;
    byKind: Record<UsageKind, number>;
    topItems: Array<{ kind: UsageKind; name: string; seconds: number }>;
    last7Seconds: number;
}

export const usageStats = {
    /**
     * @param continuacao trecho de uma sessão que JÁ entrou na conta. O piso de
     * 15 s existe pra descartar blip de zapping, não pra comer o rabo de uma
     * sessão longa: sem esta distinção, uma sessão de 74 s gravaria 60.
     */
    record(kind: UsageKind, name: string, seconds: number, continuacao = false): void {
        if (seconds < (continuacao ? 1 : MIN_SESSION_SECONDS)) return;
        const data = read();
        const day = localDay(Date.now());
        const dayBucket = data.days[day] || (data.days[day] = {});
        dayBucket[kind] = (dayBucket[kind] || 0) + Math.round(seconds);
        const topKey = `${kind}|${name}`;
        data.top[topKey] = (data.top[topKey] || 0) + Math.round(seconds);
        data.seen[topKey] = day;
        prune(data, topKey);
        write(data);
    },

    summary(topLimit = 5): UsageSummary {
        const data = read();
        const byKind: Record<UsageKind, number> = { live: 0, movie: 0, series: 0 };
        let totalSeconds = 0;
        let last7Seconds = 0;
        const cutoff = localDay(Date.now() - 6 * 24 * 60 * 60 * 1000);
        for (const [day, buckets] of Object.entries(data.days)) {
            for (const kind of ['live', 'movie', 'series'] as UsageKind[]) {
                const seconds = buckets[kind] || 0;
                byKind[kind] += seconds;
                totalSeconds += seconds;
                if (day >= cutoff) last7Seconds += seconds;
            }
        }
        const topItems = Object.entries(data.top)
            .map(([key, seconds]) => {
                const sep = key.indexOf('|');
                return { kind: key.slice(0, sep) as UsageKind, name: key.slice(sep + 1), seconds };
            })
            .sort((a, b) => b.seconds - a.seconds)
            .slice(0, topLimit);
        return { totalSeconds, byKind, topItems, last7Seconds };
    },

    clear(): void {
        try {
            localStorage.removeItem(KEY());
        } catch {
            // sem drama
        }
    },
};
