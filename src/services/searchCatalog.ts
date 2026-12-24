// Catálogo unificado pra busca global (Fase 4b): canais + filmes + séries
// com cache em memória (a busca abre e fecha toda hora; refetch seria brutal
// numa TV). Ranking simples com normalização de acentos.

import { api, aoLimparCacheDeCatalogo } from './api';
import { kidsFilter } from './kidsFilter';
import { searchNameOf, fuzzyMatches } from './catalogExtras';
import { groupVodVersions, tagsOf, hasTag } from './vodVariants';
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

/** Itens que casam com a consulta, com a nota de cada um, da maior para a menor
 *  (empate fica na ordem da lista). */
function pontuar<T extends { name: string }>(items: T[], query: string): Array<{ item: T; score: number }> {
    const normalizedQuery = normalizeText(query);
    if (normalizedQuery.length < 2) return [];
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
    return scored;
}

/** Como searchIn, mas diz quantos resultados ficaram de fora do teto. */
export function searchGroup<T extends { name: string }>(items: T[], query: string, limit: number): { items: T[]; mais: number } {
    const scored = pontuar(items, query);
    return { items: scored.slice(0, limit).map(entry => entry.item), mais: Math.max(0, scored.length - limit) };
}

/**
 * Busca de filmes por nome de QUALQUER versão, mostrando uma por título:
 * 'duna' acha a melhor; 'duna dub' acha a dublada (e é ela que toca).
 * `pedidas` traz os stream_id cuja versão foi pedida pela consulta (só parte
 * das versões do grupo casou, ou a consulta nomeia a etiqueta dela): é a que
 * a tela abre, em vez de retomar a versão em que a pessoa parou.
 */
export function searchMovies(catalog: SearchCatalogData, query: string, limit: number): { items: VODStream[]; mais: number; pedidas: Set<string>; atendem: Map<string, Set<string>> } {
    if (catalog.versionsOf.size === 0) return { ...searchGroup(catalog.movies, query, limit), pedidas: new Set(), atendem: new Map() };
    const scored = pontuar(catalog.allMovies, query);
    // Ordem dos grupos = ordem do melhor resultado; a versão mostrada é a de
    // maior nota entre as que casaram. Palavra solta casa pedaço de outra
    // ('leg' em 'legado'), então a ordem do grupo só desempata.
    const porGrupo = new Map<string, Array<{ item: VODStream; score: number }>>();
    const ordem: string[] = [];
    for (const entry of scored) {
        const id = String(entry.item.stream_id);
        const grupo = catalog.groupOf.get(id) ?? id;
        const lista = porGrupo.get(grupo);
        if (lista) lista.push(entry);
        else { porGrupo.set(grupo, [entry]); ordem.push(grupo); }
    }
    const etiquetasDaConsulta = tagsOf(query);
    const pedidas = new Set<string>();
    // Por versão pedida: todas as versões que atendem ao pedido (quem parou
    // numa delas continua nela, em vez de ganhar a primeira da lista)
    const atendem = new Map<string, Set<string>>();
    const grupos = ordem.map(grupo => {
        const lista = porGrupo.get(grupo)!;
        const versoes = catalog.versionsOf.get(grupo);
        // Etiqueta que TODAS as versões têm ('duna 4k' com 4K DUB e 4K LEG,
        // 'sub zero') não distingue nenhuma: a consulta vale como sem etiqueta
        const etiquetas = versoes && versoes.every(v => etiquetasDaConsulta.every(t => hasTag(v.name || '', t)))
            ? [] : etiquetasDaConsulta;
        // Sem etiqueta e com todas as versões casando, a nota não distingue
        // versão ('[4K] Duna' x 'Duna DUB'): vale a ordem do grupo
        if (versoes && etiquetas.length === 0 && lista.length === versoes.length) return versoes[0];
        const topo = lista[0].score;
        let candidatas = lista.filter(e => e.score === topo).map(e => e.item);
        // Empate (nome com etiqueta entre colchetes): a que tem a etiqueta pedida
        if (etiquetas.length > 0) {
            const comEtiqueta = candidatas.filter(v => etiquetas.every(t => hasTag(v.name || '', t)));
            if (comEtiqueta.length > 0) candidatas = comEtiqueta;
        }
        let escolhida = candidatas[0];
        if (versoes && candidatas.length > 1) {
            const posicao = (v: VODStream) => versoes.findIndex(x => String(x.stream_id) === String(v.stream_id));
            escolhida = candidatas.reduce((a, b) => (posicao(b) < posicao(a) ? b : a));
        }
        if (versoes && (lista.length < versoes.length
            || (etiquetas.length > 0 && etiquetas.every(t => hasTag(escolhida.name || '', t))))) {
            const id = String(escolhida.stream_id);
            pedidas.add(id);
            const comTodas = etiquetas.length > 0
                ? lista.map(e => e.item).filter(v => etiquetas.every(t => hasTag(v.name || '', t)))
                : [];
            atendem.set(id, new Set((comTodas.length > 0 ? comTodas : candidatas).map(v => String(v.stream_id))));
        }
        return escolhida;
    });
    return { items: grupos.slice(0, limit), mais: Math.max(0, grupos.length - limit), pedidas, atendem };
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
