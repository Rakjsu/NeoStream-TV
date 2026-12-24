// Series Page - Matching NeoStream Desktop Style

import { useState, useEffect, useRef, useMemo } from 'react';
import { api } from '../services/api';
import type { Series as SeriesType, Category } from '../types';
import { useTVNavigation } from '../hooks/useTVNavigation';
import { useJanelaDaGrade } from '../hooks/useJanelaDaGrade';
import { useFocusZone } from '../contexts/FocusContext';
import { mapaDeGeneros, generosDisponiveis, rotuloDoGenero } from '../services/catalogGenres';
import { CategoryMenu, type CategoryMenuHandle } from '../components/CategoryMenu';
import { AnimatedSearchBar, type AnimatedSearchBarHandle } from '../components/AnimatedSearchBar';
import { ContentDetailModal } from '../components/ContentDetailModal';
import { SeriesQueuePlayer } from '../components/SeriesQueuePlayer';
import { montarFilaOuAviso, type EpisodeQueue } from '../services/seriesPlayback';
import {
    catalogSort, sortCatalog, hideWatched, isRecentlyAdded, newEpisodes, SORT_LABELS, type CatalogSort,
    catalogFilters, matchesFilters, normalizeSearch, fuzzyMatches, searchNameOf, DECADES, MIN_RATINGS,
    type CatalogFilters,
} from '../services/catalogExtras';
import { kidsFilter } from '../services/kidsFilter';
import { KidsSemCategoriaAviso } from '../components/KidsSemCategoriaAviso';
import { TituloDaCategoria } from '../components/catalogo/TituloDaCategoria';
import { progressService } from '../services/progressService';
import { storage } from '../services/storage';
import { readCatalog, writeCatalog, dropCatalog, trimSeries, trimCategory, type CachedSeries } from '../services/catalogCache';
import './Series.css';
import { ErrorScreen } from '../components/ErrorScreen';
import { PosterPreguicoso } from '../components/PosterPreguicoso';

/** Letra da barra A-Z: a inicial do nome sem acento, ou '#' (dígito, símbolo). */
function letraDe(item: SeriesType): string {
    const first = searchNameOf(item).charAt(0).toUpperCase();
    return /[A-Z]/.test(first) ? first : '#';
}

export function Series() {
    const { focusZone, setFocusZone } = useFocusZone();
    // Com o foco no menu lateral nada da grade fica aceso: só um anel vale
    const noConteudo = focusZone === 'content';
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [series, setSeries] = useState<SeriesType[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    // true enquanto a grade mostra a lista de ontem (catalogCache, T118)
    const [doCache, setDoCache] = useState(false);
    // Gênero (item 31): extraído do NOME da categoria — ver catalogGenres.ts
    const [genero, setGenero] = useState<string | null>(null);
    const [selectedCategory, setSelectedCategory] = useState<string>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedSeries, setSelectedSeries] = useState<SeriesType | null>(null);
    const [showModal, setShowModal] = useState(false);
    const [seriesQueue, setSeriesQueue] = useState<EpisodeQueue | null>(null);
    const [brokenImages, setBrokenImages] = useState<Set<number>>(new Set());
    const scrollContainerRef = useRef<HTMLDivElement>(null);

    // Ordenação / esconder assistidos / selo NOVO / novos episódios (Fase 3)
    const [sortMode, setSortMode] = useState<CatalogSort>(() => catalogSort.get('series'));
    const [hideWatchedOn, setHideWatchedOn] = useState(() => hideWatched.get());
    const [newEpisodesTick, setNewEpisodesTick] = useState(0);
    // R3: filtros, menu de contexto, toast
    const [filters, setFilters] = useState<CatalogFilters>(() => catalogFilters.get('series'));
    const [contextItem, setContextItem] = useState<SeriesType | null>(null);
    const [contextIndex, setContextIndex] = useState(0);
    const [toast, setToast] = useState<string | null>(null);
    // Congelado no mount: Date.now() no render viola a pureza do react-hooks
    const [nowMs] = useState(() => Date.now());

    // Focus states for TV navigation
    // 'categories' = zona do header: índice 0 é a busca, 1 é o menu de categorias
    const [focusArea, setFocusArea] = useState<'categories' | 'series' | 'alphabet'>('series');
    const [alphabetIndexFocus, setAlphabetIndexFocus] = useState(0);
    // Letra escolhida na barra A-Z (null = todas) — mesma ferramenta de Filmes
    const [letterFilter, setLetterFilter] = useState<string | null>(null);
    const [focusedCategoryIndex, setFocusedCategoryIndex] = useState(0);
    const [focusedSeriesIndex, setFocusedSeriesIndex] = useState(0);
    const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
    const searchRef = useRef<AnimatedSearchBarHandle>(null);
    const categoryMenuRef = useRef<CategoryMenuHandle>(null);
    // Id da série em foco, para o fetch (efeito de deps vazias, que não enxerga o
    // foco atual) saber quem acompanhar quando a lista de hoje trocar a de ontem
    const focoIdRef = useRef<number | null>(null);
    const [ancoraId, setAncoraId] = useState<number | null>(null);

    // Fetch data
    useEffect(() => {
        async function fetchData() {
            // Stale-while-revalidate (T118), o mesmo da TV ao vivo: a lista de
            // ontem entra na hora e a de hoje troca por baixo quando chega.
            const cachedSeries = readCatalog<CachedSeries>('series');
            const cachedCategories = readCatalog<Category>('series-cats');
            let servedFromCache = false;
            if (cachedSeries && cachedCategories) {
                // Podado: completa o que o tipo exige e a grade não usa. Sinopse,
                // elenco etc. chegam com o fetch logo atrás.
                const restored = cachedSeries.map(item => ({
                    ...item,
                    plot: '',
                    cast: '',
                    director: '',
                    genre: '',
                    backdrop_path: [],
                    youtube_trailer: '',
                    episode_run_time: '',
                } satisfies SeriesType));
                const gatedCache = kidsFilter.apply(restored, cachedCategories);
                setSeries(gatedCache.items);
                setCategories(gatedCache.categories);
                setDoCache(true);
                setLoading(false);
                servedFromCache = true;
            }

            try {
                if (!servedFromCache) setLoading(true);
                const [seriesData, categoriesData] = await Promise.all([
                    api.getSeries(),
                    api.getSeriesCategories()
                ]);
                // Os dois andam juntos: sem as categorias o cache nunca é
                // servido, e a lista sozinha só ocuparia a quota
                if (writeCatalog('series', seriesData, trimSeries)) {
                    if (!writeCatalog('series-cats', categoriesData, trimCategory)) dropCatalog('series');
                } else {
                    dropCatalog('series-cats');
                }
                // Gate do perfil Kids (remove categorias adultas e suas séries)
                const gated = kidsFilter.apply(seriesData, categoriesData);
                setSeries(gated.items);
                setCategories(gated.categories);
                setDoCache(false);
                // O foco é um número: com título novo no topo da lista de hoje, o
                // mesmo número passaria a apontar para OUTRA série. Anota quem
                // estava em foco; a posição dela na lista nova sai no render.
                if (servedFromCache) setAncoraId(focoIdRef.current);
                // Ficha aberta sobre um item do cache: troca pelo completo, senão
                // ela ficaria sem sinopse, elenco e trailer
                if (servedFromCache) {
                    const porId = new Map(gated.items.map(item => [item.series_id, item]));
                    setSelectedSeries(atual => (atual && porId.get(atual.series_id)) || atual);
                }
            } catch (err: unknown) {
                // Com o cache na tela, cair a rede não apaga o que o usuário já
                // está navegando
                if (servedFromCache) return;
                setError(err instanceof Error ? err.message : 'Erro ao carregar séries');
            } finally {
                setLoading(false);
            }
        }
        fetchData();
    }, []);

    // Séries seguidas (favoritas ou com progresso) — pra badge de novos episódios
    const followedSeriesIds = useMemo(() => {
        const followed = progressService.getSeriesIdsWithProgress();
        for (const fav of storage.getFavorites()) {
            if (fav.type === 'series') followed.add(fav.id);
        }
        return followed;
        // newEpisodesTick força recomputo após markSeen
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [newEpisodesTick]);

    // Semeia o baseline de last_modified das séries seguidas (1x por carga)
    useEffect(() => {
        // Só com a lista FRESCA: semear com o last_modified de ontem faria a
        // série recém-seguida ganhar selo de "episódio novo" assim que a de
        // hoje chegasse, sem episódio novo nenhum
        if (series.length === 0 || doCache) return;
        newEpisodes.seed(
            series
                .filter(s => followedSeriesIds.has(String(s.series_id)))
                .map(s => ({ seriesId: String(s.series_id), lastModified: s.last_modified || '0' }))
        );
    }, [series, followedSeriesIds, doCache]);

    useEffect(() => {
        if (!toast) return;
        const timeout = setTimeout(() => setToast(null), 2200);
        return () => clearTimeout(timeout);
    }, [toast]);

    // Séries terminadas (só relidas quando o toggle liga ou o player fecha —
    // seriesQueue é gatilho intencional de refresh, não dependência de dado)
    const finishedSeriesIds = useMemo(() => {
        return hideWatchedOn ? progressService.getFinishedSeriesIds() : null;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hideWatchedOn, seriesQueue]);

    // Ordenação roda 1x por mudança de modo/dados; o filtro (que roda a cada
    // tecla da busca) preserva a ordem — nunca re-ordenar por tecla
    const sortedSeries = useMemo(() => sortCatalog(series, sortMode), [series, sortMode]);

    const generoPorCategoria = useMemo(() => mapaDeGeneros(categories), [categories]);
    const generosDoCatalogo = useMemo(() => generosDisponiveis(categories), [categories]);

    // Botões da barra ancorados por id (o de gênero é condicional; índice
    // posicional com item condicional já mandou o foco pro botão errado aqui)
    const toolbarItems = [
        'sort', 'hidewatched', 'decade',
        ...(generosDoCatalogo.length > 0 ? ['genero'] : []),
        'nota',
    ] as const;
    const HEADER_BASE = 2; // 0 = busca, 1 = menu de categorias
    const toolbarFocusIndex = (item: string) =>
        HEADER_BASE + toolbarItems.indexOf(item as typeof toolbarItems[number]);
    const maxHeaderIndex = HEADER_BASE + toolbarItems.length - 1;

    // Filter series (memoizado — recalcular a cada tecla do D-pad trava TVs antigas)
    // Lista SEM o filtro de letra: é dela que a barra A-Z tira as letras
    const seriesSemLetra = useMemo(() => {
        const query = normalizeSearch(searchQuery);
        const hasFilters = filters.decade > 0 || filters.minRating > 0;
        let list = sortedSeries.filter((s) => {
            const matchesSearch = !query || fuzzyMatches(searchNameOf(s), query);
            const matchesCategory = selectedCategory === 'all' || s.category_id === selectedCategory;
            if (!matchesSearch || !matchesCategory) return false;
            if (hasFilters && !matchesFilters(s, filters)) return false;
            if (genero && generoPorCategoria.get(s.category_id) !== genero) return false;
            return true;
        });
        if (finishedSeriesIds) {
            // Série terminada que ganhou episódios NOVOS não se esconde —
            // é justamente o caso em que ela voltou a ter conteúdo não visto
            list = list.filter(s =>
                !finishedSeriesIds.has(String(s.series_id)) ||
                newEpisodes.has(String(s.series_id), s.last_modified || '0')
            );
        }
        return list;
    }, [sortedSeries, searchQuery, selectedCategory, finishedSeriesIds, filters, genero, generoPorCategoria]);

    // O filtro de letra é uma lente sobre a lista ATUAL: qualquer filtro que
    // muda a lista debaixo dele solta a letra — senão a grade ficava vazia com
    // a letra presa e nada na tela explicando por quê (lição de Filmes).
    // A chave cita TODOS os filtros; ajuste durante o render, porque effect
    // com setState é proibido pela regra react-hooks/set-state-in-effect.
    // O 🙈 entra pelo tamanho das terminadas: a lista só existe com ele ligado
    // (-1 = desligado) e o tamanho muda quando uma série termina no player.
    const chaveDosFiltros = [
        searchQuery, selectedCategory, sortMode,
        filters.decade, filters.minRating, genero,
        finishedSeriesIds?.size ?? -1,
    ].join('|');
    const [lastFilterKey, setLastFilterKey] = useState(chaveDosFiltros);
    if (chaveDosFiltros !== lastFilterKey) {
        setLastFilterKey(chaveDosFiltros);
        if (letterFilter !== null) setLetterFilter(null);
    }

    const filteredSeries = useMemo(() => {
        if (!letterFilter) return seriesSemLetra;
        return seriesSemLetra.filter(item => letraDe(item) === letterFilter);
    }, [seriesSemLetra, letterFilter]);

    // Barra A-Z: só com ordenação por nome (em outra ordem a letra não leva a
    // lugar nenhum) e sobre a lista SEM a letra — ao escolher "S" a barra
    // continua com todas, senão não haveria como voltar às outras
    const letrasDaBarra = useMemo(() => {
        if (sortMode !== 'name') return null;
        const letras = Array.from(new Set(seriesSemLetra.map(letraDe)));
        // Com uma letra só a barra não ajuda em nada: nem aparece nem recebe foco
        return letras.length > 1 ? letras : null;
    }, [sortMode, seriesSemLetra]);

    // Grade vazia numa TV e indistinguivel de defeito: dizer QUAIS filtros
    // estao ligados e o que fecha a duvida
    const filtrosLigados = [
        searchQuery ? `busca "${searchQuery}"` : '',
        selectedCategory !== 'all' ? 'categoria' : '',
        genero ? `genero ${rotuloDoGenero(genero)}` : '',
        letterFilter ? `letra ${letterFilter}` : '',
        filters.decade > 0 ? `${filters.decade}s` : '',
        filters.minRating > 0 ? `nota ${filters.minRating}+` : '',
        hideWatchedOn ? 'esconder assistidos' : '',
    ].filter(Boolean);

    // Índice focado sempre no range (lista encolhe ao esconder assistidos)
    const safeSeriesIndex = Math.min(focusedSeriesIndex, Math.max(0, filteredSeries.length - 1));

    // Escolher uma categoria no menu leva o foco à primeira série — mas só se
    // houver série nela: com a grade vazia o anel sumiria da tela, então o foco
    // fica no botão do menu (item 39). Ajuste durante o render, como o resto.
    const [focarGradeAoEscolher, setFocarGradeAoEscolher] = useState(false);
    if (focarGradeAoEscolher) {
        setFocarGradeAoEscolher(false);
        if (filteredSeries.length > 0) {
            setFocusArea('series');
            setFocusedSeriesIndex(0);
        } else {
            setFocusArea('categories');
            setFocusedCategoryIndex(1);
        }
    }
    const escolherCategoria = (id: string) => {
        if (id !== selectedCategory) setFocarGradeAoEscolher(true);
        setSelectedCategory(id);
    };
    const nomeDaCategoria = selectedCategory === 'all' ? ''
        : categories.find(c => c.category_id === selectedCategory)?.category_name ?? '';

    // A lista de hoje chegou por baixo do foco: procura a série que estava em
    // foco NA LISTA JÁ FILTRADA. Sumiu: a posição antiga fica, limitada ao fim
    // pelo safeSeriesIndex. Ajuste durante o render (como o lastFilterKey acima):
    // setState em effect é proibido pelo lint.
    // Só reancora quem já andou na grade: com o foco nos filtros ou no 1º card
    // a grade fica onde está (senão os títulos novos do topo somem para cima).
    if (ancoraId !== null) {
        setAncoraId(null);
        const naGrade = focusArea === 'series' && focusZone === 'content' && focusedSeriesIndex > 0;
        const pos = filteredSeries.findIndex(item => item.series_id === ancoraId);
        if (naGrade) {
            if (pos >= 0) {
                if (pos !== focusedSeriesIndex) setFocusedSeriesIndex(pos);
            } else if (safeSeriesIndex !== focusedSeriesIndex) {
                setFocusedSeriesIndex(safeSeriesIndex);
            }
        }
    }

    // Cards MONTADOS: a mesma janela de fileiras de Filmes (T020), que anda
    // com o foco e com a rolagem e tem teto (T080). O `visibleCount` daqui
    // ganhava 24 cards a cada ↓ perto do fim (e 12 na rolagem do mouse) e
    // nunca encolhia: segurar ↓ numa categoria grande montava a lista inteira.
    const janela = useJanelaDaGrade({
        total: filteredSeries.length,
        foco: safeSeriesIndex,
        colunas: 6, // .series-grid: repeat(6, 1fr); o D-pad abaixo usa o mesmo
        rolagemRef: scrollContainerRef,
    });

    useEffect(() => {
        focoIdRef.current = filteredSeries[safeSeriesIndex]?.series_id ?? null;
    });

    // Reset on filter change
    useEffect(() => {
        setSelectedSeries(null);
    }, [searchQuery, selectedCategory]);

    // TV Navigation
    const handleNavigate = (direction: 'up' | 'down' | 'left' | 'right') => {
        if (focusArea === 'categories') {
            // Header: 0 = busca, 1 = categorias, 2 = ordenar, 3 = esconder assistidos
            if (direction === 'left') {
                if (focusedCategoryIndex === 0) {
                    // At search - go to sidebar
                    setFocusZone('sidebar');
                } else {
                    setFocusedCategoryIndex(prev => prev - 1);
                }
            } else if (direction === 'right') {
                setFocusedCategoryIndex(prev => Math.min(maxHeaderIndex, prev + 1));
            } else if (direction === 'down') {
                setFocusArea('series');
                setFocusedSeriesIndex(0);
            }
        } else if (focusArea === 'series') {
            const cols = 6;
            const totalSeries = filteredSeries.length;
            const currentCol = focusedSeriesIndex % cols;

            if (direction === 'up') {
                if (focusedSeriesIndex < cols) {
                    setFocusArea('categories');
                } else {
                    setFocusedSeriesIndex(prev => Math.max(0, prev - cols));
                }
            } else if (direction === 'down') {
                // A janela da grade segue o foco sozinha (useJanelaDaGrade)
                setFocusedSeriesIndex(prev => Math.min(totalSeries - 1, prev + cols));
            } else if (direction === 'left') {
                if (currentCol === 0) {
                    // At first column - go to sidebar
                    setFocusZone('sidebar');
                } else {
                    setFocusedSeriesIndex(prev => Math.max(0, prev - 1));
                }
            } else if (direction === 'right') {
                // Último card da fileira + barra A-Z visível → entra na barra. Fileira
                // incompleta (letra com 1 a 5 títulos, ou a última da lista) não tem
                // 6ª coluna: o último item da lista também vale, senão a barra ficava
                // na tela sem caminho até ela.
                const fimDaFileira = currentCol === cols - 1 || safeSeriesIndex === totalSeries - 1;
                if (fimDaFileira && letrasDaBarra) {
                    setFocusArea('alphabet');
                    // Já na letra ativa: recomeçar do topo obrigava a descer tudo de novo
                    const ativa = letterFilter ? letrasDaBarra.indexOf(letterFilter) : -1;
                    setAlphabetIndexFocus(Math.max(0, ativa));
                    return;
                }
                setFocusedSeriesIndex(prev => Math.min(totalSeries - 1, prev + 1));
            }
        } else if (focusArea === 'alphabet') {
            const ultima = (letrasDaBarra?.length ?? 1) - 1;
            if (direction === 'up') setAlphabetIndexFocus(prev => Math.max(0, prev - 1));
            else if (direction === 'down') setAlphabetIndexFocus(prev => Math.min(ultima, prev + 1));
            else if (direction === 'left') setFocusArea('series');
        }
    };

    // CH+/CH− pulam uma página inteira da grade (3 fileiras). Vai pelo onPage
    // do useTVNavigation: o ouvinte é o do hook (some junto com ele) e a tecla
    // é reconhecida pelo keyCode quando a TV manda `key` 'Unidentified'.
    const paginar = (direction: 'up' | 'down') => {
        if (focusArea !== 'series') return;
        const cols = 6;
        const pageSize = cols * 3;
        const total = filteredSeries.length;
        if (total === 0) return;
        const next = direction === 'up'
            ? Math.max(0, safeSeriesIndex - pageSize)
            : Math.min(total - 1, safeSeriesIndex + pageSize);
        // A janela da grade (T080) segue o foco sozinha: o card de destino
        // monta sem ninguém esticar fatia nenhuma
        setFocusedSeriesIndex(next);
    };

    // Scroll selected item into view when navigating with TV remote
    useEffect(() => {
        if (focusArea === 'series' && focusZone === 'content') {
            const container = scrollContainerRef.current;
            const focusedItem = container?.querySelector('.series-card.tv-focused') as HTMLElement;
            
            if (container && focusedItem) {
                // 1ª fileira: volta a rolagem ao zero, onde sobram os 30px de
                // respiro do topo. Pelo cálculo abaixo o card parava uns px
                // abaixo disso e o anel de foco perdia 1px no alto.
                if (safeSeriesIndex < 6) {
                    container.scrollTop = 0;
                    return;
                }
                const containerRect = container.getBoundingClientRect();
                const itemRect = focusedItem.getBoundingClientRect();
                // getBoundingClientRect já vem com o zoom do texto; scrollTop não
                const escala = containerRect.height / container.offsetHeight || 1;
                
                // If item is below the view
                if (itemRect.bottom > containerRect.bottom) {
                    container.scrollTop += (itemRect.bottom - containerRect.bottom) / escala + 28;
                }
                // If item is above the view
                else if (itemRect.top < containerRect.top) {
                    container.scrollTop -= (containerRect.top - itemRect.top) / escala + 28;
                }
            }
        }
    }, [focusedSeriesIndex, safeSeriesIndex, focusArea, focusZone]);

    const cycleSort = () => {
        setSortMode(prev => {
            const next = catalogSort.next(prev);
            catalogSort.set('series', next);
            return next;
        });
    };

    const toggleHideWatched = () => {
        setHideWatchedOn(prev => {
            hideWatched.set(!prev);
            return !prev;
        });
    };

    // Gênero (item 31): OK cicla pelos gêneros que o catálogo tem
    const cycleGenero = () => {
        if (generosDoCatalogo.length === 0) return;
        setGenero(atual => {
            const i = generosDoCatalogo.findIndex(g => g.id === atual);
            return i + 1 >= generosDoCatalogo.length ? null : generosDoCatalogo[i + 1].id;
        });
    };

    // Nota mínima (item 32): existia em matchesFilters e nenhuma tela escrevia
    const cycleNota = () => {
        setFilters(prev => {
            const i = MIN_RATINGS.indexOf(prev.minRating);
            const next = { ...prev, minRating: MIN_RATINGS[(i + 1) % MIN_RATINGS.length] };
            catalogFilters.set('series', next);
            return next;
        });
    };

    const cycleFilters = () => {
        setFilters(prev => {
            const index = DECADES.indexOf(prev.decade);
            const next = { ...prev, decade: DECADES[(index + 1) % DECADES.length] };
            catalogFilters.set('series', next);
            return next;
        });
    };

    /**
     * Pular pra uma letra FILTRA a grade em vez de rolar até ela: rolar
     * montaria milhares de cards no mesmo frame num catálogo grande (o que
     * já derrubou a TV em Filmes). OK na letra ativa desliga o filtro.
     */
    const jumpToLetter = (letter: string) => {
        setLetterFilter(prev => (prev === letter ? null : letter));
        setFocusArea('series');
        setFocusedSeriesIndex(0);
    };

    // Menu de contexto no card (item 24)
    const openContextMenu = () => {
        const item = filteredSeries[safeSeriesIndex];
        if (!item) return;
        setContextItem(item);
        setContextIndex(0);
    };

    const contextActions = contextItem ? [
        {
            label: storage.isFavorite(String(contextItem.series_id), 'series') ? '💔 Remover dos favoritos' : '❤️ Favoritar',
            run: () => {
                const added = storage.toggleFavorite({
                    id: String(contextItem.series_id),
                    type: 'series',
                    title: contextItem.name,
                    poster: contextItem.cover,
                    rating: contextItem.rating,
                });
                setToast(added ? '❤️ Adicionado aos favoritos' : '💔 Removido dos favoritos');
            },
        },
        {
            label: storage.isInWatchLater(String(contextItem.series_id), 'series') ? '➖ Tirar da Minha Lista' : '➕ Minha Lista',
            run: () => {
                const added = storage.toggleWatchLater({
                    id: String(contextItem.series_id),
                    type: 'series',
                    title: contextItem.name,
                    poster: contextItem.cover,
                    rating: contextItem.rating,
                });
                setToast(added ? '➕ Salvo na Minha Lista' : '➖ Removido da Minha Lista');
            },
        },
    ] : [];

    const openSeriesModal = (item: SeriesType) => {
        setSelectedSeries(item);
        setShowModal(true);
        // Abrir a ficha "vê" os episódios novos — atualiza o baseline
        newEpisodes.markSeen(String(item.series_id), item.last_modified || '0');
        setNewEpisodesTick(t => t + 1);
    };

    const handleEnter = (fromInput?: boolean) => {
        // OK vindo de dentro do campo de busca já fechou o teclado; reabrir
        // aqui faria o IME do Tizen piscar sem parar
        if (fromInput) return;
        if (focusArea === 'categories') {
            if (focusedCategoryIndex === 0) {
                searchRef.current?.open();
            } else if (focusedCategoryIndex === 1) {
                categoryMenuRef.current?.open();
            } else {
                // Sem fallback destrutivo (lição da R2)
                const item = toolbarItems[focusedCategoryIndex - HEADER_BASE];
                if (item === 'sort') cycleSort();
                else if (item === 'hidewatched') toggleHideWatched();
                else if (item === 'decade') cycleFilters();
                else if (item === 'genero') cycleGenero();
                else if (item === 'nota') cycleNota();
            }
        } else if (focusArea === 'alphabet') {
            const letter = letrasDaBarra?.[alphabetIndexFocus];
            if (letter) jumpToLetter(letter);
        } else if (focusArea === 'series') {
            const item = filteredSeries[safeSeriesIndex];
            if (item) openSeriesModal(item);
        }
    };

    // Only enable when content is focused and no modal/player/panel is open
    // Mesmo buraco do Movies: sem onBack no hook principal, Voltar na grade
    // nao fazia nada (o unico onBack estava no menu de contexto, que so liga
    // com o menu aberto).
    const handleBack = () => {
        if (focusArea !== 'series') {
            setFocusArea('series');
            return;
        }
        // Decada/nota minima ficam: sao preferencia gravada, nao filtro do
        // momento.
        // A letra sai SOZINHA no primeiro Voltar (era a única coisa que a pessoa
        // tinha acabado de escolher na barra); o foco fica na mesma série.
        if (letterFilter) {
            const atual = filteredSeries[safeSeriesIndex];
            const pos = atual ? seriesSemLetra.indexOf(atual) : -1;
            setLetterFilter(null);
            setFocusedSeriesIndex(Math.max(0, pos));
            return;
        }
        if (searchQuery || genero || selectedCategory !== 'all') {
            setSearchQuery('');
            setGenero(null);
            setSelectedCategory('all');
            setFocusedSeriesIndex(0);
            return;
        }
        setFocusZone('sidebar');
    };

    useTVNavigation({
        onNavigate: handleNavigate,
        onEnter: handleEnter,
        onBack: handleBack,
        onPage: paginar,
        onAction: (action) => {
            if (action === 'yellow' && focusArea === 'series') openContextMenu();
            // 🔵 = o ✕ da busca no controle (T043), igual a Filmes
            else if (action === 'blue' && searchQuery) {
                searchRef.current?.clear();
                setFocusedSeriesIndex(0);
            }
        },
        enabled: focusZone === 'content' && !error && !showModal && !seriesQueue && !categoryMenuOpen && !contextItem,
    });

    useTVNavigation({
        enabled: !!contextItem,
        onNavigate: (direction) => {
            if (direction === 'up') setContextIndex(prev => Math.max(0, prev - 1));
            else if (direction === 'down') setContextIndex(prev => Math.min(contextActions.length - 1, prev + 1));
            // A dica do menu diz "← Fechar"
            else if (direction === 'left') setContextItem(null);
        },
        onEnter: () => {
            const action = contextActions[contextIndex];
            if (action) {
                action.run();
                setContextItem(null);
            }
        },
        // Este hook só existe com o menu aberto (enabled: !!contextItem), então
        // Voltar aqui é sempre "fecha o menu". O degrau da PÁGINA está no hook
        // principal, acima.
        onBack: () => setContextItem(null),
    });

    const handleImageError = (seriesId: number) => {
        setBrokenImages(prev => new Set(prev).add(seriesId));
    };

    // Loading State
    if (loading) {
        return (
            <div className="series-page">
                <div className="series-bg-gradient" />
                <div className="series-loading">
                    {/* Esqueleto mudo numa TV não se distingue de tela quebrada */}
                    <div className="catalog-loading-text" role="status">
                        <span>Carregando séries</span>
                        <div className="loading-dots">
                            {[0, 1, 2].map(i => (
                                <span key={i} className="loading-dot" style={{ animationDelay: `${i * 0.2}s` }} />
                            ))}
                        </div>
                    </div>
                    <div className="loading-grid">
                        {Array.from({ length: 15 }).map((_, i) => (
                            <div key={i} className="skeleton-card" style={{ animationDelay: `${i * 0.05}s` }}>
                                <div className="skeleton-poster" />
                                <div className="skeleton-title" />
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        );
    }

    // Error State
    if (error) {
        return (
            <ErrorScreen
                icon="🍿"
                title="Erro ao carregar séries"
                message={error}
                className="series-error-container"
            />
        );
    }

    return (
        <div className="series-page">
            {/* Dynamic Background */}
            <div className="series-bg-gradient" />
            {selectedSeries && selectedSeries.cover && (
                <div
                    className="series-backdrop"
                    style={{ backgroundImage: `url(${selectedSeries.cover})` }}
                />
            )}

            {/* Animated Search Bar */}
            <AnimatedSearchBar
                ref={searchRef}
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="Buscar séries..."
                tvFocused={noConteudo && focusArea === 'categories' && focusedCategoryIndex === 0}
            />

            {/* Category Menu (Hamburger Button) */}
            <CategoryMenu
                ref={categoryMenuRef}
                categories={categories}
                selectedCategory={selectedCategory}
                onSelectCategory={escolherCategoria}
                type="series"
                tvFocused={noConteudo && focusArea === 'categories' && focusedCategoryIndex === 1}
                onOpenChange={setCategoryMenuOpen}
            />

            <TituloDaCategoria nome={nomeDaCategoria} total={filteredSeries.length} singular="série" plural="séries" />

            {/* Toolbar: ordenar + esconder assistidos */}
            <div className="catalog-toolbar">
                <button
                    className={`toolbar-btn ${sortMode !== 'default' ? 'active' : ''} ${noConteudo && focusArea === 'categories' && focusedCategoryIndex === toolbarFocusIndex('sort') ? 'tv-focused' : ''}`}
                    onClick={cycleSort}
                    title="Ordenar"
                >
                    ↕ {SORT_LABELS[sortMode]}
                </button>
                <button
                    className={`toolbar-btn ${hideWatchedOn ? 'active' : ''} ${noConteudo && focusArea === 'categories' && focusedCategoryIndex === toolbarFocusIndex('hidewatched') ? 'tv-focused' : ''}`}
                    onClick={toggleHideWatched}
                    title="Esconder assistidos"
                >
                    {/* O title nunca aparece na TV: o nome e o estado vão no texto */}
                    🙈 Vistos{hideWatchedOn ? ': ocultos' : ''}
                </button>
                <button
                    className={`toolbar-btn ${filters.decade > 0 ? 'active' : ''} ${noConteudo && focusArea === 'categories' && focusedCategoryIndex === toolbarFocusIndex('decade') ? 'tv-focused' : ''}`}
                    onClick={cycleFilters}
                    title="Filtrar por década"
                >
                    {filters.decade > 0 ? `${filters.decade}s` : '📅 Década'}
                </button>
                {generosDoCatalogo.length > 0 && (
                    <button
                        className={`toolbar-btn ${genero ? 'active' : ''} ${noConteudo && focusArea === 'categories' && focusedCategoryIndex === toolbarFocusIndex('genero') ? 'tv-focused' : ''}`}
                        onClick={cycleGenero}
                        title="Filtrar por gênero"
                    >
                        {genero ? rotuloDoGenero(genero) : '🎭 Gênero'}
                    </button>
                )}
                <button
                    className={`toolbar-btn ${filters.minRating > 0 ? 'active' : ''} ${noConteudo && focusArea === 'categories' && focusedCategoryIndex === toolbarFocusIndex('nota') ? 'tv-focused' : ''}`}
                    onClick={cycleNota}
                    title="Nota mínima"
                >
                    {filters.minRating > 0 ? `⭐ ${filters.minRating}+` : '⭐ Nota'}
                </button>
            </div>

            {/* Content Detail Modal */}
            {selectedSeries && (
                <ContentDetailModal
                    isOpen={showModal}
                    onClose={() => {
                        setShowModal(false);
                        setSelectedSeries(null);
                    }}
                    contentId={String(selectedSeries.series_id)}
                    contentType="series"
                    contentData={{
                        name: selectedSeries.name,
                        cover: selectedSeries.cover,
                        rating: selectedSeries.rating,
                        plot: selectedSeries.plot,
                        genre: selectedSeries.genre,
                        cast: selectedSeries.cast,
                        director: selectedSeries.director,
                        release_date: selectedSeries.release_date,
                        runtime: selectedSeries.episode_run_time,
                        tmdbId: selectedSeries.tmdb_id,
                        // Item 18: o campo existe no Xtream e ninguém lia
                        youtubeTrailer: selectedSeries.youtube_trailer,
                    }}
                    onPlay={async (season, episode, ctx) => {
                        // Monta a fila de episódios (habilita próximo/anterior + resume)
                        const { fila, aviso } = await montarFilaOuAviso(
                            selectedSeries.series_id,
                            selectedSeries.name,
                            selectedSeries.cover,
                            season,
                            episode,
                            ctx?.info
                        );
                        // Ficha fechada ou trocada enquanto a lista vinha: não abre player
                        if (ctx && !ctx.vale()) return null;
                        // T135: a ficha só fecha quando há o que tocar. Antes
                        // ela fechava SEMPRE — sem fila, o OK devolvia a pessoa
                        // pra grade sem nada acontecido. O aviso vai pra ficha.
                        if (!fila) return aviso;
                        setSeriesQueue(fila);
                        setShowModal(false);
                    }}
                />
            )}

            {/* Video Player (fila de episódios + retomada + progresso) */}
            {seriesQueue && (
                <SeriesQueuePlayer
                    queue={seriesQueue}
                    onClose={() => setSeriesQueue(null)}
                />
            )}

            {/* Series Grid */}
            <div ref={scrollContainerRef} className={`series-content ${letrasDaBarra ? 'com-az' : ''}`}>
                {filteredSeries.length === 0 ? (
                    <div className="no-results">
                        <div className="no-results-icon">🍿</div>
                        <KidsSemCategoriaAviso tipo="series">
                            <p>Nenhuma série encontrada</p>
                            <span>
                                {filtrosLigados.length > 0
                                    ? `Filtros ligados: ${filtrosLigados.join(' · ')}`
                                    : 'Tente buscar por outro termo'}
                            </span>
                        </KidsSemCategoriaAviso>
                    </div>
                ) : (
                    <div className="series-grid" ref={janela.gradeRef}>
                        {filteredSeries.slice(janela.inicio, janela.fim).map((item, posicao) => {
                            // Índice na LISTA (o foco e o D-pad contam por ele), não na janela
                            const index = janela.inicio + posicao;
                            return (
                            <div
                                key={item.series_id}
                                className={`series-card ${noConteudo && focusArea === 'series' && safeSeriesIndex === index ? 'tv-focused' : ''} ${selectedSeries?.series_id === item.series_id ? 'selected' : ''}`}
                                onClick={() => openSeriesModal(item)}
                                style={{ animationDelay: `${Math.min(index * 0.03, 0.5)}s` }}
                            >
                                {/* A capa só existe com o card perto da tela: `loading="lazy"`
                                    não existe no Chromium 69 e a grade só cresce (T088). */}
                                <PosterPreguicoso
                                    className="series-poster"
                                    src={brokenImages.has(item.series_id) ? null : item.cover}
                                    alt={item.name}
                                    raiz={scrollContainerRef}
                                    onError={() => handleImageError(item.series_id)}
                                >
                                    {brokenImages.has(item.series_id) && (
                                        <div className="poster-placeholder">🍿</div>
                                    )}
                                    {followedSeriesIds.has(String(item.series_id)) &&
                                        newEpisodes.has(String(item.series_id), item.last_modified || '0') ? (
                                        <div className="new-badge new-badge-episodes">NOVOS EPS</div>
                                    ) : isRecentlyAdded(item, nowMs) && (
                                        <div className="new-badge">NOVO</div>
                                    )}
                                    {item.rating && parseFloat(item.rating) > 0 && (
                                        <div className="series-rating">⭐ {item.rating}</div>
                                    )}
                                </PosterPreguicoso>
                                <div className="series-title">{item?.name || 'Série Sem Nome'}</div>
                            </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Barra A-Z (só com ordenação por nome) */}
            {letrasDaBarra && (
                <div className="alphabet-bar">
                    {letrasDaBarra.map((letter, position) => (
                        <button
                            key={letter}
                            className={`alphabet-letter ${letterFilter === letter ? 'active' : ''} ${noConteudo && focusArea === 'alphabet' && alphabetIndexFocus === position ? 'tv-focused' : ''}`}
                            onClick={() => jumpToLetter(letter)}
                        >
                            {letter}
                        </button>
                    ))}
                </div>
            )}

            {toast && <div className="catalog-toast">{toast}</div>}

            {contextItem && (
                <div className="context-overlay" onClick={() => setContextItem(null)}>
                    <div className="context-menu" onClick={(e) => e.stopPropagation()}>
                        <div className="context-title">{contextItem.name}</div>
                        {contextActions.map((action, index) => (
                            <div
                                key={action.label}
                                className={`context-item ${contextIndex === index ? 'tv-focused' : ''}`}
                                onClick={() => {
                                    action.run();
                                    setContextItem(null);
                                }}
                            >
                                {action.label}
                            </div>
                        ))}
                        <div className="context-hint">↑↓ Navegar · OK Executar · ← Fechar</div>
                    </div>
                </div>
            )}

            {/* Footer Hints */}
            <div className="series-hints">
                <span>↑↓←→ Navegar</span>
                <span>OK Selecionar</span>
                <span>← Voltar</span>
                <span>🟡 Ações</span>
                <span>CH± Página</span>
                {searchQuery && <span>🔵 Limpar busca</span>}
            </div>
        </div>
    );
}
