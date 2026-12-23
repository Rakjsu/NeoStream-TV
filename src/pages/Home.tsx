// Home Page - Matching NeoStream Desktop

import { useState, useEffect, useRef } from 'react';
import { api } from '../services/api';
import type { VODStream, Series } from '../types';
import { useTVNavigation } from '../hooks/useTVNavigation';
import { useFocusZone } from '../contexts/FocusContext';
import { progressService, type MovieProgress, type SeriesProgress } from '../services/progressService';
import { storage } from '../services/storage';
import { categoryAffinity, scoreRecommendations, spinRoulette, newEpisodes, normalizeSearch, searchNameOf } from '../services/catalogExtras';
import { usageStats } from '../services/usageStats';
import { amostraAleatoria, maioresPor } from '../services/homeRanking';
import { kidsFilter } from '../services/kidsFilter';
import { ContentDetailModal } from '../components/ContentDetailModal';
import { MoviePlayer } from '../components/MoviePlayer';
import { SeriesQueuePlayer } from '../components/SeriesQueuePlayer';
import { HomeHeader } from '../components/HomeHeader';
import { montarFilaOuAviso, DURACAO_DO_AVISO_DE_SERIE_MS, type EpisodeQueue, type ContextoDoPlay } from '../services/seriesPlayback';
import './Home.css';
import { accountService } from '../services/accountService';

type ContinueItem =
    | { kind: 'movie'; progress: MovieProgress }
    | { kind: 'series'; progress: SeriesProgress };

interface PlayableMovie {
    id: string;
    name: string;
    poster?: string;
    container?: string;
}

interface HomeProps {
    onNavigate?: (page: string) => void;
    /** Voltar na Home é o pedido de saída — a cadeia inteira vive no App. */
    onRequestExit: () => void;
    /** Qualquer movimento no controle cancela o aviso de saída. */
    onCancelExit: () => void;
}

interface ContentCounts {
    live: number;
    vod: number;
    series: number;
}

export function Home({ onNavigate , onRequestExit, onCancelExit}: HomeProps) {
    const { focusZone, setFocusZone } = useFocusZone();
    const [loading, setLoading] = useState(true);
    const [counts, setCounts] = useState<ContentCounts>({ live: 0, vod: 0, series: 0 });
    const [recentMovies, setRecentMovies] = useState<VODStream[]>([]);
    const [recentSeries, setRecentSeries] = useState<Series[]>([]);
    const [recommendations, setRecommendations] = useState<(VODStream | Series)[]>([]);
    // "Porque você assistiu X" (item 27): semente EXPLÍCITA e nomeada, ao
    // contrário da fileira de recomendações, que é afinidade anônima
    const [seedRow, setSeedRow] = useState<{ nome: string; itens: (VODStream | Series)[] } | null>(null);
    // Foco por ID de seção: as seções condicionais (continue/newepisodes)
    // entram ASSINCRONAMENTE e deslocariam um índice posicional
    const [focusedSectionId, setFocusedSectionId] = useState('stats');
    const [focusedItem, setFocusedItem] = useState(0);

    // Continuar assistindo (fileira some no perfil Kids: o progresso é
    // global do aparelho e pode conter títulos adultos)
    const [kidsActive] = useState(() => kidsFilter.isKidsActive());
    const [continueItems, setContinueItems] = useState<ContinueItem[]>(() =>
        kidsFilter.isKidsActive() ? [] : progressService.getContinueWatching()
    );
    // OK num pôster abria a página Filmes inteira, no topo, sem o item
    // selecionado — o usuário perdia o que tinha achado. O clique no card
    // (ponteiro do controle, mouse) continuou fazendo isso até o T038: os
    // dois caminhos abrem a ficha, e o cliqueIgualAoOk.test cobra a paridade
    const [detailItem, setDetailItem] = useState<VODStream | Series | null>(null);
    // A Home engolia qualquer falha e mostrava "0 canais / 0 filmes / 0
    // séries" sem uma palavra: o usuário concluía que a lista tinha sido
    // cancelada, não que a rede tinha caído
    const [loadError, setLoadError] = useState('');
    const [playingMovie, setPlayingMovie] = useState<PlayableMovie | null>(null);
    const [seriesQueue, setSeriesQueue] = useState<EpisodeQueue | null>(null);
    // T135: OK num card de série do Continuar Assistindo que não achou o que
    // tocar (painel sem episódio, rede caída). Aqui não há ficha aberta pra
    // mostrar o motivo — sem isto o OK simplesmente não respondia.
    const [avisoSerie, setAvisoSerie] = useState('');
    // T44: OK num card de série baixa a lista de episódios (até 30 s). Nesse
    // tempo a tela dizia nada e aceitava outro OK: a lista chegava e abria um
    // 2º player por cima do que a pessoa tinha aberto. `abrindoSerie` é o nome
    // mostrado; o número do pedido descarta a resposta que chega depois de o
    // pedido ter sido cancelado (Voltar); o ref barra OK e setas na espera.
    const [abrindoSerie, setAbrindoSerie] = useState('');
    const pedidoDaSerieRef = useRef(0);
    const esperandoSerieRef = useRef(false);
    const cancelarAberturaDaSerie = () => {
        pedidoDaSerieRef.current++;
        esperandoSerieRef.current = false;
        setAbrindoSerie('');
    };

    // Top 10 pelos mais assistidos locais (item 33)
    const [topItems, setTopItems] = useState<Array<VODStream | Series>>([]);

    // Novos episódios de séries seguidas + roleta 🎲
    const [newEpisodesList, setNewEpisodesList] = useState<Series[]>([]);
    const rouletteRef = useRef<{ pool: VODStream[]; affinity: Map<string, number> } | null>(null);
    // Card da fileira "Continuar Assistindo" que foi pro player (T132): na
    // volta a fileira se REORDENA (o recém-assistido vai pra frente) e o foco
    // tem de ir junto com ele, não ficar no índice antigo
    const tocadoDaFileiraRef = useRef<string | null>(null);

    // O aviso some sozinho; o timer morre com ele ou com a Home (T135)
    useEffect(() => {
        if (!avisoSerie) return;
        const timer = setTimeout(() => setAvisoSerie(''), DURACAO_DO_AVISO_DE_SERIE_MS);
        return () => clearTimeout(timer);
    }, [avisoSerie]);

    // Fetch data
    useEffect(() => {
        async function fetchData() {
            try {
                setLoading(true);
                // Uma lista que falha não derruba as outras duas fileiras; a
                // tela de erro só aparece se as três falharem.
                const falhas: unknown[] = [];
                const tolerar = <T,>(pedido: Promise<T[]>): Promise<T[]> =>
                    pedido.catch(erro => {
                        falhas.push(erro);
                        return [] as T[];
                    });
                let [streams, movies, series] = await Promise.all([
                    tolerar(api.getLiveStreams()),
                    tolerar(api.getVODStreams()),
                    tolerar(api.getSeries())
                ]);
                if (falhas.length === 3) throw falhas[0];
                // Fileiras que chegaram ficam, mas o aviso (e o 🔴 de tentar
                // de novo) não pode sumir: 0 canais calado parece lista cancelada.
                if (falhas.length > 0) {
                    setLoadError(falhas[0] instanceof Error ? falhas[0].message : String(falhas[0]));
                }

                // Gate do perfil Kids: precisa dos nomes das categorias
                if (kidsFilter.isKidsActive()) {
                    const [liveCats, vodCats, seriesCats] = await Promise.all([
                        api.getLiveCategories(),
                        api.getVodCategories(),
                        api.getSeriesCategories()
                    ]);
                    streams = kidsFilter.apply(streams, liveCats).items;
                    movies = kidsFilter.apply(movies, vodCats).items;
                    series = kidsFilter.apply(series, seriesCats).items;
                }

                setCounts({
                    live: streams.length,
                    vod: movies.length,
                    series: series.length
                });

                // Novidades: os 15 mais recentes. Escolha LINEAR, com a chave
                // calculada uma vez por item — o que estava aqui copiava e
                // ordenava o catálogo inteiro, e a das séries ainda construía
                // um `Date` DENTRO do comparador (dois por comparação).
                const sortedMovies = maioresPor(movies, m => parseInt(m.added || '0'), 15);
                const sortedSeries = maioresPor(series, sr => new Date(sr.last_modified || 0).getTime(), 15);

                setRecentMovies(sortedMovies);
                setRecentSeries(sortedSeries);

                // Recomendações por afinidade de categoria (histórico + favoritos);
                // sem histórico, cai no aleatório de antes
                const movieIdsWatched = progressService.getMovieIdsWithProgress();
                const seriesIdsWatched = progressService.getSeriesIdsWithProgress();
                const favorites = storage.getFavorites();
                const favMovieIds = new Set(favorites.filter(f => f.type === 'movie').map(f => f.id));
                const favSeriesIds = new Set(favorites.filter(f => f.type === 'series').map(f => f.id));

                const likedCategoryIds: string[] = [];
                for (const movie of movies) {
                    const id = String(movie.stream_id);
                    if (movieIdsWatched.has(id) || favMovieIds.has(id)) likedCategoryIds.push(movie.category_id);
                }
                for (const s of series) {
                    const id = String(s.series_id);
                    if (seriesIdsWatched.has(id) || favSeriesIds.has(id)) likedCategoryIds.push(s.category_id);
                }
                const affinity = categoryAffinity(likedCategoryIds);

                const unwatchedMovies = movies.filter(m => !movieIdsWatched.has(String(m.stream_id)));
                const unwatchedSeries = series.filter(s => !seriesIdsWatched.has(String(s.series_id)));

                let recommended: (VODStream | Series)[] = [];
                if (affinity.size > 0) {
                    // Pré-filtro pelas categorias com afinidade: evita ordenar
                    // o catálogo inteiro no main thread da TV
                    const affineMovies = unwatchedMovies.filter(m => affinity.has(m.category_id));
                    const affineSeries = unwatchedSeries.filter(s => affinity.has(s.category_id));
                    recommended = [
                        ...scoreRecommendations(affineMovies, affinity).slice(0, 8),
                        ...scoreRecommendations(affineSeries, affinity).slice(0, 7),
                    ];
                }
                if (recommended.length < 5) {
                    // Sorteio por índice. Ordenar o catálogo inteiro com um
                    // comparador aleatório custava três varreduras e nem
                    // embaralhava direito — comparador que muda de resposta
                    // não produz permutação uniforme.
                    recommended = amostraAleatoria(
                        [...amostraAleatoria(movies, 8), ...amostraAleatoria(series, 7)],
                        15,
                    );
                }
                setRecommendations(recommended);

                // Fileira com SEMENTE nomeada (item 27). Resolver a semente
                // contra `movies`/`series` — que já passaram pelo gate kids —
                // é o que impede o título "Porque você assistiu <adulto>" de
                // aparecer num perfil infantil: o progresso não passa por gate
                // nenhum, o catálogo passa.
                const sementes = progressService.getWatchSeeds();
                let fileiraDaSemente: { nome: string; itens: (VODStream | Series)[] } | null = null;
                for (const semente of sementes) {
                    const noCatalogo: VODStream | Series | undefined = semente.kind === 'movie'
                        ? movies.find(m => String(m.stream_id) === semente.id)
                        : series.find(sr => String(sr.series_id) === semente.id);
                    if (!noCatalogo) continue;

                    const categoria = noCatalogo.category_id;
                    const candidatos: (VODStream | Series)[] = [
                        ...unwatchedMovies.filter(m => m.category_id === categoria),
                        ...unwatchedSeries.filter(sr => sr.category_id === categoria),
                    ].filter(item => getId(item) !== getId(noCatalogo));

                    // Menos de 4 não vira fileira: uma linha com dois cards
                    // parece defeito e ainda rouba um degrau do D-pad
                    if (candidatos.length < 4) continue;
                    candidatos.sort((a, b) => (b.rating_5based || 0) - (a.rating_5based || 0));
                    fileiraDaSemente = { nome: semente.name, itens: candidatos.slice(0, 12) };
                    break;
                }
                setSeedRow(fileiraDaSemente);

                // Top 10 (item 33): mais assistidos pelo tempo local, casados
                // com o catálogo por nome normalizado
                // Pede folga: entradas 'live' e sem match no catálogo comem vagas
                const usage = usageStats.summary(40);
                if (usage.topItems.length > 0) {
                    // Casamento INVERTIDO (T034): as ≤ 40 entradas do uso é que
                    // viram chaves, e o catálogo só é conferido contra elas. O
                    // nome de cada título vem do searchNameOf (memo por objeto):
                    // a api devolve os MESMOS objetos a cada volta pra Home, e
                    // o NFD do catálogo inteiro era refeito a cada remontagem.
                    const entradas: Array<[string, string | undefined]> = [];
                    const alvos = new Set<string>();
                    for (const entry of usage.topItems) {
                        if (entry.kind === 'live') continue;
                        // Nome COMPLETO primeiro (é o que foi gravado); só cai
                        // no prefixo pra episódio ("Série - T1 E2")
                        const full = normalizeSearch(entry.name || '');
                        const prefixo = full.includes(' - ') ? full.split(' - ')[0] : undefined;
                        entradas.push([full, prefixo]);
                        alvos.add(full);
                        if (prefixo !== undefined) alvos.add(prefixo);
                    }
                    // Nome repetido no catálogo: o ÚLTIMO vence, e série vence
                    // filme de mesmo nome — a mesma regra do Map de antes
                    const byName = new Map<string, VODStream | Series>();
                    for (const lista of [movies, series]) {
                        for (const item of lista) {
                            const nome = searchNameOf(item);
                            if (alvos.has(nome)) byName.set(nome, item);
                        }
                    }
                    const top: Array<VODStream | Series> = [];
                    for (const [full, prefixo] of entradas) {
                        const found = byName.get(full)
                            || (prefixo !== undefined ? byName.get(prefixo) : undefined);
                        if (found && !top.includes(found)) top.push(found);
                        if (top.length >= 10) break;
                    }
                    setTopItems(top);
                }

                // Pool da roleta 🎲 (filmes não vistos, ponderados pelo gosto)
                rouletteRef.current = { pool: unwatchedMovies, affinity };

                // Novos episódios de séries seguidas (diff de last_modified)
                const followedIds = new Set([...seriesIdsWatched, ...favSeriesIds]);
                const followedSeries = series.filter(s => followedIds.has(String(s.series_id)));
                newEpisodes.seed(followedSeries.map(s => ({
                    seriesId: String(s.series_id),
                    lastModified: s.last_modified || '0',
                })));
                setNewEpisodesList(
                    followedSeries
                        .filter(s => newEpisodes.has(String(s.series_id), s.last_modified || '0'))
                        .slice(0, 15)
                );

            } catch (error) {
                console.error('Failed to fetch data:', error);
                // Mostrar "0 canais / 0 filmes / 0 séries" sem uma palavra
                // fazia o usuário concluir que a lista dele foi cancelada
                setLoadError(error instanceof Error ? error.message : 'Não foi possível falar com o provedor.');
            } finally {
                setLoading(false);
            }
        }

        fetchData();
    }, []);

    // TV Navigation - seções dinâmicas ("continue"/"newepisodes" condicionais)
    // A ORDEM aqui tem que ser a MESMA do DOM, senão ↓ move o foco pra cima na
    // tela. E seção sem item nenhum não pode entrar: o foco sumia por três
    // apertos de ↓ numa playlist só de canais.
    const sections = [
        { id: 'stats', items: 3 },
        ...(continueItems.length > 0 ? [{ id: 'continue', items: continueItems.length }] : []),
        ...(seedRow ? [{ id: 'seed', items: seedRow.itens.length }] : []),
        ...(topItems.length > 0 ? [{ id: 'top10', items: topItems.length }] : []),
        ...(newEpisodesList.length > 0 ? [{ id: 'newepisodes', items: newEpisodesList.length }] : []),
        ...(recommendations.length > 0 ? [{ id: 'recommendations', items: recommendations.length }] : []),
        ...(recentSeries.length > 0 ? [{ id: 'series', items: recentSeries.length }] : []),
        ...(recentMovies.length > 0 ? [{ id: 'movies', items: recentMovies.length }] : []),
        { id: 'quick', items: 6 }
    ];

    const sectionIndex = (id: string) => sections.findIndex(s => s.id === id);
    const focusedSection = Math.max(0, sectionIndex(focusedSectionId));

    const chaveDoContinue = (item: ContinueItem) =>
        item.kind === 'movie' ? `m-${item.progress.id}` : `s-${item.progress.seriesId}`;

    /**
     * Troca a fileira "Continuar Assistindo" e REANCORA o foco se ele está
     * nela (T132). É a ÚNICA fileira da Home que muda depois do fetch, e muda
     * debaixo do foco: na volta do player o filme que acabou sai dela e o que
     * foi só adiantado vai pra frente. O foco segue o card `seguir` se ele
     * ficou; senão fica na mesma posição, limitada ao novo fim (o índice cru
     * além do fim deixava a Home sem realce e o OK sem efeito); e, se a
     * fileira sumiu, desce pra seção que ocupa o lugar dela, em vez de cair
     * nos contadores do topo (onde o OK abre a TV ao Vivo).
     */
    const reancorarContinue = (restantes: ContinueItem[], seguir: string | null = null) => {
        setContinueItems(restantes);
        if (focusedSectionId !== 'continue') return;
        if (restantes.length === 0) {
            setFocusedSectionId(sections[focusedSection + 1]?.id ?? 'stats');
            setFocusedItem(0);
            return;
        }
        const alvo = seguir === null ? -1 : restantes.findIndex(item => chaveDoContinue(item) === seguir);
        setFocusedItem(alvo >= 0 ? alvo : Math.min(focusedItem, restantes.length - 1));
    };

    /** Volta do player (filme ou série): relê a fileira e reancora o foco. */
    const refreshContinue = () => {
        const seguir = tocadoDaFileiraRef.current;
        tocadoDaFileiraRef.current = null;
        reancorarContinue(kidsActive ? [] : progressService.getContinueWatching(), seguir);
    };

    // 🔴 na fileira "Continuar Assistindo" tira o card focado (T029). Antes
    // não havia tecla nenhuma pra isso: o filme largado aos 4 minutos ficava
    // na primeira fileira da primeira tela até o LRU de 50 expulsá-lo. Um
    // toque, como o 🔴 de Favoritos e Minha Lista — e aqui nem é remoção:
    // só ESCONDE (ver progressService.hideFromContinueWatching), o ponto de
    // retomada fica, e assistir de novo traz o card de volta.
    const tirarDaFileira = () => {
        const item = continueItems[focusedItem];
        if (!item) return;
        progressService.hideFromContinueWatching(
            item.kind,
            item.kind === 'movie' ? item.progress.id : item.progress.seriesId
        );
        // A fileira some → o foco vai pra seção seguinte; senão fica na mesma
        // posição, agora no card seguinte
        reancorarContinue(progressService.getContinueWatching());
    };

    // Roleta 🎲: filme não visto, ponderado pelas categorias que o usuário curte
    const surpriseMe = () => {
        const data = rouletteRef.current;
        if (!data || data.pool.length === 0) return;
        // Refiltra na hora do sorteio: o pool do fetch pode conter um filme
        // que o usuário acabou de assistir nesta mesma sessão
        const watched = progressService.getMovieIdsWithProgress();
        const pool = data.pool.filter(m => !watched.has(String(m.stream_id)));
        const pick = spinRoulette(pool.length > 0 ? pool : data.pool, data.affinity);
        if (pick) {
            setPlayingMovie({
                id: String(pick.stream_id),
                name: pick.name,
                poster: pick.stream_icon || pick.cover,
                container: pick.container_extension,
            });
        }
    };

    /** Abre a ficha do título (mesmo caminho de Filmes, Séries e Favoritos). */
    const openDetail = (item: VODStream | Series) => {
        cancelarAberturaDaSerie();
        setDetailItem(item);
    };

    /**
     * Monta a fila de episódios a partir da ficha e começa a tocar. Sem fila,
     * devolve o aviso — a ficha continua aberta e o mostra (T135).
     */
    const playSeriesFromDetail = async (serie: Series, season?: number, episode?: number, ctx?: ContextoDoPlay) => {
        const { fila, aviso } = await montarFilaOuAviso(
            String(serie.series_id),
            serie.name,
            serie.cover || '',
            // Sem default (T133): um `?? 1` aqui virava "T1 E1" para série
            // sem T1, e temporada sem episódio caía no 1º da SÉRIE, não no
            // da temporada. Sem valor, o buildEpisodeQueue já resolve.
            season,
            episode,
            ctx?.info
        );
        if (ctx && !ctx.vale()) return null;
        if (!fila) return aviso;
        setSeriesQueue(fila);
        setDetailItem(null);
        return null;
    };

    const playContinueItem = async (item: ContinueItem) => {
        if (esperandoSerieRef.current) return;
        if (item.kind === 'movie') {
            tocadoDaFileiraRef.current = chaveDoContinue(item);
            setPlayingMovie(item.progress);
        } else {
            setAvisoSerie('');
            const pedido = ++pedidoDaSerieRef.current;
            esperandoSerieRef.current = true;
            setAbrindoSerie(item.progress.seriesName);
            const { fila, aviso } = await montarFilaOuAviso(
                item.progress.seriesId,
                item.progress.seriesName,
                item.progress.poster,
                // Concluído: abre no próximo episódio, não no que já foi visto
                (item.progress.completed ? item.progress.proximo : undefined)?.season ?? item.progress.season,
                (item.progress.completed ? item.progress.proximo : undefined)?.episode ?? item.progress.episode
            );
            // Voltar (ou outra abertura) cancelou enquanto a lista vinha
            if (pedido !== pedidoDaSerieRef.current) return;
            esperandoSerieRef.current = false;
            setAbrindoSerie('');
            if (!fila) {
                setAvisoSerie(aviso);
                return;
            }
            tocadoDaFileiraRef.current = chaveDoContinue(item);
            setSeriesQueue(fila);
        }
    };

    const handleNavigate = (direction: 'up' | 'down' | 'left' | 'right') => {
        // Esperando a série abrir só o Voltar vale: ← abriria o menu lateral
        // e, quando o player surgisse, as setas mexeriam nos dois
        if (esperandoSerieRef.current) return;
        onCancelExit(); // mexeu no controle: não estava saindo
        if (direction === 'up') {
            setFocusedSectionId(sections[Math.max(0, focusedSection - 1)].id);
            setFocusedItem(0);
        } else if (direction === 'down') {
            setFocusedSectionId(sections[Math.min(sections.length - 1, focusedSection + 1)].id);
            setFocusedItem(0);
        } else if (direction === 'left') {
            if (focusedItem === 0) {
                // At first item - move focus to Sidebar
                setFocusZone('sidebar');
            } else {
                setFocusedItem(prev => Math.max(0, prev - 1));
            }
        } else if (direction === 'right') {
            const maxItems = sections[focusedSection]?.items || 0;
            setFocusedItem(prev => Math.min(maxItems - 1, prev + 1));
        }
    };

    const handleEnter = () => {
        if (esperandoSerieRef.current) return;
        const section = sections.find(s => s.id === focusedSectionId) || sections[0];
        if (section?.id === 'stats') {
            const pages = ['live', 'movies', 'series'];
            onNavigate?.(pages[focusedItem] || 'live');
        } else if (section?.id === 'continue') {
            const item = continueItems[focusedItem];
            if (item) void playContinueItem(item);
        } else if (section?.id === 'top10') {
            const item = topItems[focusedItem];
            if (item) openDetail(item);
        } else if (section?.id === 'newepisodes') {
            const s = newEpisodesList[focusedItem];
            if (s) {
                // Marca como visto (o selo some) e abre a ficha da série
                newEpisodes.markSeen(String(s.series_id), s.last_modified || '0');
                openDetail(s);
            }
        } else if (section?.id === 'quick') {
            if (focusedItem === 5) {
                surpriseMe();
                return;
            }
            const pages = ['live', 'movies', 'series', 'favorites', 'settings'];
            onNavigate?.(pages[focusedItem] || 'live');
        } else if (section?.id === 'movies') {
            const item = recentMovies[focusedItem];
            if (item) openDetail(item);
        } else if (section?.id === 'seed') {
            const item = seedRow?.itens[focusedItem];
            if (item) openDetail(item);
        } else if (section?.id === 'recommendations') {
            const item = recommendations[focusedItem];
            if (item) openDetail(item);
        } else if (section?.id === 'series') {
            const item = recentSeries[focusedItem];
            if (item) openDetail(item);
        }
    };

    // Aviso de validade da lista (item 68). Adiável: 🔴 some por 24h — a Home
    // é a primeira tela do app e um aviso que não some vira ruído permanente.
    const [expiryWarning, setExpiryWarning] = useState(() =>
        accountService.shouldWarnExpiry() ? accountService.daysUntilExpiry() : null
    );

    // Only enable navigation when content is focused and no player is open
    useTVNavigation({
        onNavigate: handleNavigate,
        onEnter: handleEnter,
        onAction: (action) => {
            if (action !== 'red' || esperandoSerieRef.current) return;
            // Os dois avisos podem aparecer JUNTOS (a validade vem do login
            // anterior, a falha de rede é deste mount). O 🔴 adia o de
            // validade primeiro — recarregar a página descartaria o adiamento
            // e o usuário veria o mesmo aviso de novo logo em seguida.
            if (expiryWarning !== null) {
                accountService.snoozeExpiry();
                setExpiryWarning(null);
                return;
            }
            if (loadError) {
                window.location.reload();
                return;
            }
            // Só quando nenhum aviso reclama o 🔴 — a dica na tela é sempre
            // a de quem vai atender a tecla
            if (sections[focusedSection]?.id === 'continue') tirarDaFileira();
        },
        onBack: () => {
            // Na espera, Voltar cancela a abertura em vez de pedir para sair
            if (esperandoSerieRef.current) cancelarAberturaDaSerie();
            else onRequestExit();
        },
        enabled: focusZone === 'content' && !detailItem && !playingMovie && !seriesQueue,
    });

    // Auto-scroll to focused section when it changes
    useEffect(() => {
        const element = document.getElementById(`home-${focusedSectionId}`);
        if (element) {
            element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }, [focusedSectionId]);

    // ...e a fileira rola na HORIZONTAL junto com o item focado. Sem isso, do
    // 10º pôster em diante o destaque saía pela direita e a tela ficava
    // imóvel — parecia que o app tinha travado.
    useEffect(() => {
        const secao = document.getElementById(`home-${focusedSectionId}`);
        const fileira = secao?.querySelector('.content-row');
        const card = fileira?.children[focusedItem] as HTMLElement | undefined;
        card?.scrollIntoView({ block: 'nearest', inline: 'center' });
    }, [focusedSectionId, focusedItem]);

    // Helper to get cover image
    const getCover = (item: VODStream | Series) => {
        if ('stream_id' in item) {
            // VODStream - use stream_icon as primary
            return item.stream_icon || item.cover || '';
        }
        // Series - use cover
        return item.cover || '';
    };

    const getName = (item: VODStream | Series) => {
        return item.name;
    };

    const getId = (item: VODStream | Series) => {
        return 'stream_id' in item ? item.stream_id : item.series_id;
    };

    return (
        <div className="home-page">
            {/* Background decorations */}
            <div className="home-bg-decoration home-bg-decoration-1" />
            <div className="home-bg-decoration home-bg-decoration-2" />

            {/* Validade da lista (item 68) */}
            {expiryWarning !== null && (
                <div className={`home-expiry ${expiryWarning < 0 ? 'expired' : ''}`}>
                    <span className="home-expiry-text">
                        {expiryWarning < 0
                            ? '⚠️ Sua lista venceu — fale com o provedor pra renovar.'
                            : expiryWarning === 0
                                ? '⚠️ Sua lista vence hoje.'
                                : `⚠️ Sua lista vence em ${expiryWarning} dia(s).`}
                    </span>
                    <span className="home-expiry-hint">🔴 lembrar depois</span>
                </div>
            )}

            {/* Header — o relógio vive no próprio componente (T117): o tique
                do minuto não re-renderiza as fileiras */}
            <HomeHeader />

            {loadError && (
                <div className="home-load-error">
                    <span className="home-load-error-text">⚠️ {loadError}</span>
                    <span className="home-load-error-hint">
                        {expiryWarning !== null ? '🔴 adia o aviso acima' : '🔴 tentar de novo'}
                    </span>
                </div>
            )}

            {/* Stats Cards */}
            <section id="home-stats" className="home-stats">
                <button
                    className={`stat-card stat-card-live ${focusedSection === 0 && focusedItem === 0 ? 'tv-focused' : ''}`}
                    onClick={() => onNavigate?.('live')}
                >
                    <div className="stat-icon">📺</div>
                    <div className="stat-value">{loading ? '...' : counts.live.toLocaleString()}</div>
                    <div className="stat-label">Canais</div>
                </button>

                <button
                    className={`stat-card stat-card-vod ${focusedSection === 0 && focusedItem === 1 ? 'tv-focused' : ''}`}
                    onClick={() => onNavigate?.('movies')}
                >
                    <div className="stat-icon">🎬</div>
                    <div className="stat-value">{loading ? '...' : counts.vod.toLocaleString()}</div>
                    <div className="stat-label">Filmes</div>
                </button>

                <button
                    className={`stat-card stat-card-series ${focusedSection === 0 && focusedItem === 2 ? 'tv-focused' : ''}`}
                    onClick={() => onNavigate?.('series')}
                >
                    <div className="stat-icon">📺</div>
                    <div className="stat-value">{loading ? '...' : counts.series.toLocaleString()}</div>
                    <div className="stat-label">Séries</div>
                </button>
            </section>

            {/* Content Rows - Matching Original App */}
            <section className="home-content">
                {/* Continue Watching */}
                {continueItems.length > 0 && (
                    <div id="home-continue" className="content-section">
                        <h2 className="section-title">
                            ▶ Continuar Assistindo
                            {focusedSection === sectionIndex('continue') && expiryWarning === null && !loadError && (
                                <span className="section-hint">🔴 tirar da fileira</span>
                            )}
                        </h2>
                        <div className="content-row">
                            {continueItems.map((item, index) => {
                                const isMovie = item.kind === 'movie';
                                const title = isMovie ? item.progress.name : item.progress.seriesName;
                                // Episódio concluído: o card aponta o PRÓXIMO, com a barra
                                // zerada (a de 95% diria "quase no fim" de um episódio novo)
                                const proximo = !isMovie && item.progress.completed ? item.progress.proximo : undefined;
                                const subtitle = isMovie
                                    ? null
                                    : proximo
                                        ? `Próximo: T${proximo.season} E${proximo.episode}`
                                        : `T${item.progress.season} E${item.progress.episode}`;
                                const pct = !proximo && item.progress.duration > 0
                                    ? Math.min(100, (item.progress.time / item.progress.duration) * 100)
                                    : 0;
                                const key = isMovie ? `m-${item.progress.id}` : `s-${item.progress.seriesId}`;
                                return (
                                    <button
                                        key={key}
                                        className={`content-card ${focusedSection === sectionIndex('continue') && focusedItem === index ? 'tv-focused' : ''}`}
                                        onClick={() => void playContinueItem(item)}
                                    >
                                        <div className="card-image card-image-poster">
                                            <img decoding="async"
                                                src={item.progress.poster || ''}
                                                alt={title}
                                                onError={(e) => { (e.target as HTMLImageElement).src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 150"><rect fill="%231a1a2e" width="100" height="150"/><text x="50" y="80" text-anchor="middle" fill="%23666" font-size="40">🎬</text></svg>'; }}
                                            />
                                            <div className="continue-progress">
                                                <div className="continue-progress-fill" style={{ width: `${pct}%` }} />
                                            </div>
                                        </div>
                                        <div className={subtitle ? 'card-title continue-serie' : 'card-title'}>
                                            {subtitle ? <span className="continue-nome">{title}</span> : title}
                                            {subtitle && (
                                                <span className="continue-episode">
                                                    <span className="continue-sep"> · </span>{subtitle}
                                                </span>
                                            )}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* Porque você assistiu X (item 27). A condição aqui é a MESMA
                    do array `sections`: seção que existe no DOM e não existe na
                    lista de foco vira uma fileira que o D-pad nunca alcança. */}
                {seedRow && (
                    <div id="home-seed" className="content-section">
                        <h2 className="section-title">▶ Porque você assistiu {seedRow.nome}</h2>
                        <div className="content-row">
                            {seedRow.itens.map((item, index) => (
                                <button
                                    key={getId(item)}
                                    className={`content-card ${focusedSection === sectionIndex('seed') && focusedItem === index ? 'tv-focused' : ''}`}
                                    onClick={() => openDetail(item)}
                                >
                                    <div className="card-image card-image-poster">
                                        <img decoding="async"
                                            src={getCover(item)}
                                            alt={getName(item)}
                                            onError={(e) => { (e.target as HTMLImageElement).src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 150"><rect fill="%231a1a2e" width="100" height="150"/><text x="50" y="80" text-anchor="middle" fill="%23666" font-size="40">🎬</text></svg>'; }}
                                        />
                                    </div>
                                    <div className="card-title">{getName(item)}</div>
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {/* Top 10 (item 33) */}
                {topItems.length > 0 && (
                    <div id="home-top10" className="content-section">
                        <h2 className="section-title">🔟 Top 10 do seu aparelho</h2>
                        <div className="content-row">
                            {topItems.map((item, index) => (
                                <button
                                    key={getId(item)}
                                    className={`content-card top10-card ${focusedSection === sectionIndex('top10') && focusedItem === index ? 'tv-focused' : ''}`}
                                    onClick={() => openDetail(item)}
                                >
                                    <span className="top10-rank">{index + 1}</span>
                                    <div className="card-image card-image-poster">
                                        <img decoding="async"
                                            src={getCover(item)}
                                            alt={getName(item)}
                                            onError={(e) => { (e.target as HTMLImageElement).src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 150"><rect fill="%231a1a2e" width="100" height="150"/></svg>'; }}
                                        />
                                    </div>
                                    <div className="card-title">{getName(item)}</div>
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {/* Novos episódios de séries seguidas */}
                {newEpisodesList.length > 0 && (
                    <div id="home-newepisodes" className="content-section">
                        <h2 className="section-title">🆕 Novos Episódios</h2>
                        <div className="content-row">
                            {newEpisodesList.map((s, index) => (
                                <button
                                    key={s.series_id}
                                    className={`content-card ${focusedSection === sectionIndex('newepisodes') && focusedItem === index ? 'tv-focused' : ''}`}
                                    onClick={() => {
                                        newEpisodes.markSeen(String(s.series_id), s.last_modified || '0');
                                        openDetail(s);
                                    }}
                                >
                                    <div className="card-image card-image-poster">
                                        <img decoding="async"
                                            src={s.cover}
                                            alt={s.name}
                                            onError={(e) => { (e.target as HTMLImageElement).src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 150"><rect fill="%231a1a2e" width="100" height="150"/><text x="50" y="80" text-anchor="middle" fill="%23666" font-size="40">📺</text></svg>'; }}
                                        />
                                        <div className="new-episodes-badge">NOVOS EPS</div>
                                    </div>
                                    <div className="card-title">{s.name}</div>
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {/* Recommendations — condicional IGUAL ao array `sections`.
                    Sem isto, uma playlist sem recomendações desenhava o título
                    "Recomendados Para Você" com uma fileira vazia embaixo. */}
                {recommendations.length > 0 && (
                <div id="home-recommendations" className="content-section">
                    <h2 className="section-title">💡 Recomendados Para Você</h2>
                    <div className="content-row">
                        {recommendations.map((item, index) => (
                            <button
                                key={getId(item)}
                                className={`content-card ${focusedSection === sectionIndex('recommendations') && focusedItem === index ? 'tv-focused' : ''}`}
                                onClick={() => openDetail(item)}
                            >
                                <div className="card-image card-image-poster">
                                    <img decoding="async"
                                        src={getCover(item)}
                                        alt={getName(item)}
                                        onError={(e) => { (e.target as HTMLImageElement).src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 150"><rect fill="%231a1a2e" width="100" height="150"/><text x="50" y="80" text-anchor="middle" fill="%23666" font-size="40">🎬</text></svg>'; }}
                                    />
                                </div>
                                <div className="card-title">{getName(item)}</div>
                            </button>
                        ))}
                    </div>
                </div>
                )}

                {/* Recent Series — condicional IGUAL ao array `sections` */}
                {recentSeries.length > 0 && (
                <div id="home-series" className="content-section">
                    <h2 className="section-title">🆕 Séries Recentes</h2>
                    <div className="content-row">
                        {recentSeries.map((series, index) => (
                            <button
                                key={series.series_id}
                                className={`content-card ${focusedSection === sectionIndex('series') && focusedItem === index ? 'tv-focused' : ''}`}
                                onClick={() => openDetail(series)}
                            >
                                <div className="card-image card-image-poster">
                                    <img decoding="async"
                                        src={series.cover}
                                        alt={series.name}
                                        onError={(e) => { (e.target as HTMLImageElement).src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 150"><rect fill="%231a1a2e" width="100" height="150"/><text x="50" y="80" text-anchor="middle" fill="%23666" font-size="40">📺</text></svg>'; }}
                                    />
                                </div>
                                <div className="card-title">{series.name}</div>
                            </button>
                        ))}
                    </div>
                </div>

                )}

                {/* Recent Movies — condicional IGUAL ao array `sections` */}
                {recentMovies.length > 0 && (
                <div id="home-movies" className="content-section">
                    <h2 className="section-title">🎬 Filmes Recentes</h2>
                    <div className="content-row">
                        {recentMovies.map((movie, index) => (
                            <button
                                key={movie.stream_id}
                                className={`content-card ${focusedSection === sectionIndex('movies') && focusedItem === index ? 'tv-focused' : ''}`}
                                onClick={() => openDetail(movie)}
                            >
                                <div className="card-image card-image-poster">
                                    <img decoding="async"
                                        src={movie.stream_icon || movie.cover}
                                        alt={movie.name}
                                        onError={(e) => { (e.target as HTMLImageElement).src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 150"><rect fill="%231a1a2e" width="100" height="150"/><text x="50" y="80" text-anchor="middle" fill="%23666" font-size="40">🎬</text></svg>'; }}
                                    />
                                </div>
                                <div className="card-title">{movie.name}</div>
                            </button>
                        ))}
                    </div>
                </div>
                )}
            </section>

            {/* Quick Access */}
            <section id="home-quick" className="home-quick-access">
                <h2 className="section-title">⚡ Acesso Rápido</h2>
                <div className="quick-grid">
                    <button
                        className={`quick-item ${focusedSection === sectionIndex('quick') && focusedItem === 0 ? 'tv-focused' : ''}`}
                        onClick={() => onNavigate?.('live')}
                    >
                        <span className="quick-icon">🔴</span>
                        <span className="quick-label">TV ao Vivo</span>
                    </button>
                    <button
                        className={`quick-item ${focusedSection === sectionIndex('quick') && focusedItem === 1 ? 'tv-focused' : ''}`}
                        onClick={() => onNavigate?.('movies')}
                    >
                        <span className="quick-icon">🎥</span>
                        <span className="quick-label">Filmes</span>
                    </button>
                    <button
                        className={`quick-item ${focusedSection === sectionIndex('quick') && focusedItem === 2 ? 'tv-focused' : ''}`}
                        onClick={() => onNavigate?.('series')}
                    >
                        <span className="quick-icon">📺</span>
                        <span className="quick-label">Séries</span>
                    </button>
                    <button
                        className={`quick-item ${focusedSection === sectionIndex('quick') && focusedItem === 3 ? 'tv-focused' : ''}`}
                        onClick={() => onNavigate?.('favorites')}
                    >
                        <span className="quick-icon">❤️</span>
                        <span className="quick-label">Favoritos</span>
                    </button>
                    <button
                        className={`quick-item ${focusedSection === sectionIndex('quick') && focusedItem === 4 ? 'tv-focused' : ''}`}
                        onClick={() => onNavigate?.('settings')}
                    >
                        <span className="quick-icon">⚙️</span>
                        <span className="quick-label">Configurações</span>
                    </button>
                    <button
                        className={`quick-item ${focusedSection === sectionIndex('quick') && focusedItem === 5 ? 'tv-focused' : ''}`}
                        onClick={surpriseMe}
                    >
                        <span className="quick-icon">🎲</span>
                        <span className="quick-label">Surpreenda-me</span>
                    </button>
                </div>
            </section>

            {/* Footer */}
            <footer className="home-footer">
                <span>NeoStream TV</span>
                <span>v1.0.0</span>
            </footer>

            {/* Continue Watching: Movie Player */}
            {detailItem && (
                <ContentDetailModal
                    isOpen={true}
                    onClose={() => setDetailItem(null)}
                    contentId={String('stream_id' in detailItem ? detailItem.stream_id : detailItem.series_id)}
                    contentType={'stream_id' in detailItem ? 'movie' : 'series'}
                    contentData={{
                        name: detailItem.name,
                        cover: 'stream_id' in detailItem
                            ? (detailItem.stream_icon || detailItem.cover || '')
                            : (detailItem.cover || ''),
                        plot: detailItem.plot,
                        genre: detailItem.genre,
                        rating: detailItem.rating,
                        release_date: detailItem.release_date,
                        container_extension: 'stream_id' in detailItem ? detailItem.container_extension : undefined,
                    }}
                    onPlay={(season, episode, ctx) => {
                        if ('stream_id' in detailItem) {
                            setPlayingMovie({
                                id: String(detailItem.stream_id),
                                name: detailItem.name,
                                poster: detailItem.stream_icon || detailItem.cover || '',
                                container: detailItem.container_extension,
                            } as PlayableMovie);
                            setDetailItem(null);
                        } else {
                            return playSeriesFromDetail(detailItem, season, episode, ctx);
                        }
                    }}
                />
            )}

            {playingMovie && (
                <MoviePlayer
                    movieId={playingMovie.id}
                    title={playingMovie.name}
                    poster={playingMovie.poster}
                    container={playingMovie.container}
                    onClose={() => {
                        setPlayingMovie(null);
                        refreshContinue();
                    }}
                />
            )}

            {/* T135: o card de série do Continuar Assistindo não achou o que tocar */}
            {avisoSerie && (
                <div className="home-aviso-serie" role="alert">⚠️ {avisoSerie}</div>
            )}
            {abrindoSerie && (
                <div className="home-aviso-serie" role="status">Abrindo {abrindoSerie}... (Voltar cancela)</div>
            )}

            {/* Continue Watching: Series Player */}
            {seriesQueue && (
                <SeriesQueuePlayer
                    queue={seriesQueue}
                    onClose={() => {
                        setSeriesQueue(null);
                        refreshContinue();
                    }}
                />
            )}
        </div>
    );
}
