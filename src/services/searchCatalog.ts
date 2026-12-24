// Catálogo unificado pra busca global (Fase 4b): canais + filmes + séries
// com cache em memória (a busca abre e fecha toda hora; refetch seria brutal
// numa TV). Ranking simples com normalização de acentos.

import { api, aoLimparCacheDeCatalogo } from './api';
import { kidsFilter } from './kidsFilter';
import { searchNameOf, fuzzyMatches } from './catalogExtras';
import { groupVodVersions } from './vodVariants';
import { hiddenChannels, hiddenCategories } from './liveExtras';
import type { LiveStream, VODStream, Series } from '../types';

const CACHE_TTL_MS = 5 * 60 * 1000;

export interface SearchCatalogData {
    channels: LiveStream[];
    /** Um por título: o melhor de cada grupo de versões */
    movies: VODStream[];
    /** Todas as versões que este perfil enxerga (a busca casa o nome de cada uma) */
    allMovies: VODStream[];
    /** Versões de cada grupo com 2+ versões, chaveadas pelo id do melhor (melhor primeiro) */
    versionsOf: Map<string, VODStream[]>;
    /** id de cada versão -> id do grupo (só para quem está num grupo de 2+) */
    groupOf: Map<string, string>;
    series: Series[];
    /** Ids de TODAS as versões de filme que este perfil enxerga (movies só tem o melhor de cada grupo) */
    movieIds: Set<string>;
}

let cache: { at: number; assinatura: string; data: SearchCatalogData } | null = null;
let inflight: Promise<SearchCatalogData> | null = null;
// Relógio que solta o catálogo vencido: sem ele a entrada só saía quando alguém
// buscava de novo, e numa noite de TV ao vivo as listas ficavam na memória.
let expiraTimer: ReturnType<typeof setTimeout> | null = null;
// Sobe a cada clear: carga que estava em andamento e termina depois dele é de
// outra conta/perfil e não pode gravar o cache.
let geracao = 0;

export function normalizeText(value: string): string {
    return value
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .trim();
}

/** No Kids, o que o adulto ocultou (canais e categorias de TV) também sai da busca. */
function ocultosDoKids(): { canais: Set<number>; categorias: Set<string> } | null {
    return kidsFilter.isKidsActive() ? { canais: hiddenChannels.get(), categorias: hiddenCategories.get() } : null;
}

/** Etiqueta do que este perfil enxerga: o filtro do Kids mais a ocultação do adulto. */
function assinaturaDaBusca(): string {
    const base = kidsFilter.assinatura();
    const ocultos = base ? ocultosDoKids() : null;
    return ocultos
        ? `${base}|${[...ocultos.canais].sort().join(',')}|${[...ocultos.categorias].sort().join(',')}`
        : base;
}

export async function loadSearchCatalog(): Promise<SearchCatalogData> {
    // Quem enxerga o quê: perfil, lista e escolhas do adulto, não só "é Kids"
    const assinatura = assinaturaDaBusca();
    if (cache) {
        if (cache.assinatura === assinatura && Date.now() - cache.at < CACHE_TTL_MS) return cache.data;
        // Vencida ou de outro perfil: soltar. Este cache guarda o catálogo
        // INTEIRO — e as mesmas instâncias que o cache do api.ts, porque o
        // kidsFilter devolve o array original com o modo infantil desligado.
        cache = null;
    }
    if (inflight) return inflight;

    const minhaGeracao = geracao;
    let minha: Promise<SearchCatalogData> | null = null;
    minha = (async () => {
        try {
            const [channels, movies, series, liveCats, vodCats, seriesCats] = await Promise.all([
                api.getLiveStreams(),
                api.getVODStreams(),
                api.getSeries(),
                api.getLiveCategories(),
                api.getVodCategories(),
                api.getSeriesCategories(),
            ]);
            const ocultos = ocultosDoKids();
            const canaisVisiveis = kidsFilter.apply(channels, liveCats).items;
            const filmesVisiveis = kidsFilter.apply(movies, vodCats).items;
            // Uma vez por carga, não por tecla: DUB/LEG/4K do mesmo filme viram
            // um resultado só, com o mesmo id do card em Filmes
            const { groups, versionsOf } = groupVodVersions(filmesVisiveis);
            const groupOf = new Map<string, string>();
            versionsOf.forEach((versoes, grupo) => versoes.forEach(v => groupOf.set(String(v.stream_id), grupo)));
            const data: SearchCatalogData = {
                movieIds: new Set(filmesVisiveis.map(m => String(m.stream_id))),
                channels: ocultos
                    ? canaisVisiveis.filter(c => !ocultos.canais.has(c.stream_id) && !ocultos.categorias.has(c.category_id))
                    : canaisVisiveis,
                movies: groups,
                allMovies: filmesVisiveis,
                versionsOf,
                groupOf,
                series: kidsFilter.apply(series, seriesCats).items,
            };
            if (minhaGeracao !== geracao || assinaturaDaBusca() !== assinatura) return data;
            const entrada = { at: Date.now(), assinatura, data };
            cache = entrada;
            if (expiraTimer) clearTimeout(expiraTimer);
            expiraTimer = setTimeout(() => {
                if (cache === entrada) cache = null;
                expiraTimer = null;
            }, CACHE_TTL_MS);
            return data;
        } finally {
            if (inflight === minha) inflight = null;
        }
    })();
    inflight = minha;
    return minha;
}

const SCORE_PALAVRAS = 0.5;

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
 *  todas as palavras soltas = 0,5 · nada = 0. `palavras` é a consulta já
 *  quebrada (igual para todos os itens: quebrar por item custava a cada tecla). */
function scoreName(normalizedName: string, query: string, palavras: string[]): number {
    if (!normalizedName.includes(query)) {
        return temTodasAsPalavras(normalizedName, palavras) ? SCORE_PALAVRAS : 0;
    }
    if (normalizedName.startsWith(query)) return 3;
    if (normalizedName.includes(' ' + query)) return 2;
    return 1;
}

export function searchIn<T extends { name: string }>(items: T[], query: string, limit: number): T[] {
    return searchGroup(items, query, limit).items;
}

/** Como searchIn, mas diz quantos resultados ficaram de fora do teto. */
export function searchGroup<T extends { name: string }>(items: T[], query: string, limit: number): { items: T[]; mais: number } {
    const normalizedQuery = normalizeText(query);
    if (normalizedQuery.length < 2) return { items: [], mais: 0 };
    const palavras = palavrasDaConsulta(normalizedQuery);
    const scored: Array<{ item: T; score: number }> = [];
    for (const item of items) {
        // Nome normalizado UMA vez por item (T042), no MESMO cache por objeto
        // da busca de Filmes/Séries (T019): antes cada letra renormalizava as
        // três listas inteiras, e só a consulta muda entre uma tecla e outra.
        const score = scoreName(searchNameOf(item), normalizedQuery, palavras);
        if (score > 0) scored.push({ item, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return { items: scored.slice(0, limit).map(entry => entry.item), mais: Math.max(0, scored.length - limit) };
}

/**
 * Busca de filmes por nome de QUALQUER versão, mostrando uma por título:
 * 'duna' acha a melhor; 'duna dub' acha a dublada (e é ela que toca).
 */
export function searchMovies(catalog: SearchCatalogData, query: string, limit: number): { items: VODStream[]; mais: number } {
    if (catalog.versionsOf.size === 0) return searchGroup(catalog.movies, query, limit);
    const { items: achados } = searchGroup(catalog.allMovies, query, Infinity);
    // Ordem dos grupos = ordem do melhor resultado; a versão mostrada é a
    // melhor entre as que casaram
    const casados = new Map<string, Set<string>>();
    const ordem: VODStream[] = [];
    for (const filme of achados) {
        const id = String(filme.stream_id);
        const grupo = catalog.groupOf.get(id) ?? id;
        const set = casados.get(grupo);
        if (set) set.add(id);
        else { casados.set(grupo, new Set([id])); ordem.push(filme); }
    }
    const grupos = ordem.map(primeiro => {
        const grupo = catalog.groupOf.get(String(primeiro.stream_id));
        const set = grupo ? casados.get(grupo) : undefined;
        return (grupo && set && catalog.versionsOf.get(grupo)?.find(v => set.has(String(v.stream_id)))) || primeiro;
    });
    return { items: grupos.slice(0, limit), mais: Math.max(0, grupos.length - limit) };
}

/** Palpite para erro de digitação ('vingadres'). Fica FORA do searchIn de
 *  propósito: a tela busca canais, filmes e séries em listas separadas, e o
 *  palpite só pode entrar quando NENHUMA das três achou algo — senão ele fica
 *  acima do resultado certo. Só para consulta de uma palavra: com várias, o
 *  fuzzy não corrige digitação e desfaria a regra da palavra inteira ('x men').
 *  Custa uma passada na lista inteira, por isso só roda quando tudo veio vazio. */
export function searchTypo<T extends { name: string }>(items: T[], query: string, limit: number): T[] {
    const normalizedQuery = normalizeText(query);
    if (normalizedQuery.length < 2 || palavrasDaConsulta(normalizedQuery).length !== 1) return [];
    const found: T[] = [];
    for (const item of items) {
        // Sem pontuação: 'vingadores:' colado no ':' ficaria a 2 letras de 'vingadres'.
        if (fuzzyMatches(searchNameOf(item).replace(/[^a-z0-9]+/g, ' '), normalizedQuery)) {
            found.push(item);
            if (found.length >= limit) break;
        }
    }
    return found;
}

export function clearSearchCatalogCache(): void {
    cache = null;
    inflight = null;
    geracao++;
    if (expiraTimer) clearTimeout(expiraTimer);
    expiraTimer = null;
}

// Sai junto com o catalogo do api (logout, troca de provedor): sao as MESMAS
// instancias de lista, e antes disto ninguem chamava este clear em lugar nenhum.
aoLimparCacheDeCatalogo(clearSearchCatalogCache);
