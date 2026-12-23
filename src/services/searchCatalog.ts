// Catálogo unificado pra busca global (Fase 4b): canais + filmes + séries
// com cache em memória (a busca abre e fecha toda hora; refetch seria brutal
// numa TV). Ranking simples com normalização de acentos.

import { api, aoLimparCacheDeCatalogo } from './api';
import { kidsFilter } from './kidsFilter';
import { searchNameOf, fuzzyMatches } from './catalogExtras';
import type { LiveStream, VODStream, Series } from '../types';

const CACHE_TTL_MS = 5 * 60 * 1000;

export interface SearchCatalogData {
    channels: LiveStream[];
    movies: VODStream[];
    series: Series[];
}

let cache: { at: number; kids: boolean; data: SearchCatalogData } | null = null;
let inflight: Promise<SearchCatalogData> | null = null;
// Relógio que solta o catálogo vencido: sem ele a entrada só saía quando alguém
// buscava de novo, e numa noite de TV ao vivo as listas ficavam na memória.
let expiraTimer: ReturnType<typeof setTimeout> | null = null;

export function normalizeText(value: string): string {
    return value
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .trim();
}

export async function loadSearchCatalog(): Promise<SearchCatalogData> {
    const kids = kidsFilter.isKidsActive();
    if (cache) {
        if (cache.kids === kids && Date.now() - cache.at < CACHE_TTL_MS) return cache.data;
        // Vencida ou de outro perfil: soltar. Este cache guarda o catálogo
        // INTEIRO — e as mesmas instâncias que o cache do api.ts, porque o
        // kidsFilter devolve o array original com o modo infantil desligado.
        cache = null;
    }
    if (inflight) return inflight;

    inflight = (async () => {
        try {
            const [channels, movies, series, liveCats, vodCats, seriesCats] = await Promise.all([
                api.getLiveStreams(),
                api.getVODStreams(),
                api.getSeries(),
                api.getLiveCategories(),
                api.getVodCategories(),
                api.getSeriesCategories(),
            ]);
            const data: SearchCatalogData = {
                channels: kidsFilter.apply(channels, liveCats).items,
                movies: kidsFilter.apply(movies, vodCats).items,
                series: kidsFilter.apply(series, seriesCats).items,
            };
            const entrada = { at: Date.now(), kids, data };
            cache = entrada;
            if (expiraTimer) clearTimeout(expiraTimer);
            expiraTimer = setTimeout(() => {
                if (cache === entrada) cache = null;
                expiraTimer = null;
            }, CACHE_TTL_MS);
            return data;
        } finally {
            inflight = null;
        }
    })();
    return inflight;
}

const SCORE_PALAVRAS = 0.5;
const SCORE_TYPO = 0.25;

/** Palavras da consulta sem pontuação: 'homem-aranha:' vira ['homem', 'aranha']. */
function palavrasDaConsulta(query: string): string[] {
    return query.replace(/[^a-z0-9]+/g, ' ').split(' ').filter(Boolean);
}

/** Todas as palavras presentes, em qualquer ordem e com pontuação no meio.
 *  Palavra de 1 letra ('x' de 'x men') só vale como palavra inteira. */
function temTodasAsPalavras(normalizedName: string, palavras: string[]): boolean {
    if (palavras.length === 0) return false;
    let inteiras: string[] | null = null;
    for (const palavra of palavras) {
        if (palavra.length > 1) {
            if (!normalizedName.includes(palavra)) return false;
        } else {
            inteiras = inteiras || normalizedName.split(/[^a-z0-9]+/);
            if (!inteiras.includes(palavra)) return false;
        }
    }
    return true;
}

/** Score: começa com o termo = 3 · palavra começa = 2 · contém = 1 ·
 *  todas as palavras soltas = 0,5 · nada = 0 */
function scoreName(normalizedName: string, query: string): number {
    if (!normalizedName.includes(query)) {
        return temTodasAsPalavras(normalizedName, palavrasDaConsulta(query)) ? SCORE_PALAVRAS : 0;
    }
    if (normalizedName.startsWith(query)) return 3;
    if (normalizedName.includes(' ' + query)) return 2;
    return 1;
}

export function searchIn<T extends { name: string }>(items: T[], query: string, limit: number): T[] {
    const normalizedQuery = normalizeText(query);
    if (normalizedQuery.length < 2) return [];
    const scored: Array<{ item: T; score: number }> = [];
    for (const item of items) {
        // Nome normalizado UMA vez por item (T042), no MESMO cache por objeto
        // da busca de Filmes/Séries (T019): antes cada letra renormalizava as
        // três listas inteiras, e só a consulta muda entre uma tecla e outra.
        const score = scoreName(searchNameOf(item), normalizedQuery);
        if (score > 0) scored.push({ item, score });
    }
    // Erro de digitação só quando nada casou: o fuzzy inteiro a cada letra custa
    // ~8x mais que a regra acima em 40 mil nomes.
    if (scored.length === 0) {
        for (const item of items) {
            if (fuzzyMatches(searchNameOf(item), normalizedQuery)) scored.push({ item, score: SCORE_TYPO });
        }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map(entry => entry.item);
}

export function clearSearchCatalogCache(): void {
    cache = null;
    if (expiraTimer) clearTimeout(expiraTimer);
    expiraTimer = null;
}

// Sai junto com o catalogo do api (logout, troca de provedor): sao as MESMAS
// instancias de lista, e antes disto ninguem chamava este clear em lugar nenhum.
aoLimparCacheDeCatalogo(clearSearchCatalogCache);
