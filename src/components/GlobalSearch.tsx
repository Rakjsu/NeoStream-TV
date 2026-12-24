// Busca global (Fase 4b): overlay que procura em canais, filmes e séries ao
// mesmo tempo (catálogo cacheado). Canal toca direto; filme/série abrem a
// ficha. Acessível pela sidebar (🔍) — a página atrás fica com foco 'overlay'.

import { useState, useEffect, useRef, useMemo, Fragment } from 'react';
import { loadSearchCatalog, searchGroup, searchMovies, searchTypo, type SearchCatalogData } from '../services/searchCatalog';
import { useTVNavigation } from '../hooks/useTVNavigation';
import { useTranslation } from '../hooks/useTranslation';
import { useWatchSession } from '../hooks/useWatchSession';
import { api } from '../services/api';
import { zapHistory } from '../services/liveExtras';
import { storage } from '../services/storage';
import { progressService } from '../services/progressService';
import type { LiveStream, VODStream, Series } from '../types';
import type { TranslationKey } from '../i18n';
import { VideoPlayer } from './VideoPlayer';
import { MoviePlayer } from './MoviePlayer';
import { SeriesQueuePlayer } from './SeriesQueuePlayer';
import { ContentDetailModal } from './ContentDetailModal';
import { montarFilaOuAviso, marcarSerieVista, type EpisodeQueue, type ContextoDoPlay } from '../services/seriesPlayback';
import './GlobalSearch.css';

interface GlobalSearchProps {
    onClose: () => void;
    /** Falso quando outra coisa é dona das teclas (o aviso de lembrete): uma tecla, uma ação */
    enabled?: boolean;
}

type ResultItem =
    | { kind: 'channel'; channel: LiveStream }
    | { kind: 'movie'; movie: VODStream }
    | { kind: 'series'; series: Series };

const GROUP_LIMIT = 8;

/** "+ N resultados em …": uma frase inteira por grupo e número, porque a ordem das palavras muda de idioma. */
const MAIS_DO_GRUPO: Record<ResultItem['kind'], Record<'one' | 'other', TranslationKey>> = {
    channel: { one: 'gs_more_channels_one', other: 'gs_more_channels_other' },
    movie: { one: 'gs_more_movies_one', other: 'gs_more_movies_other' },
    series: { one: 'gs_more_series_one', other: 'gs_more_series_other' },
};

export function GlobalSearch({ onClose, enabled = true }: GlobalSearchProps) {
    const { t } = useTranslation();
    const [query, setQuery] = useState('');
    const [catalog, setCatalog] = useState<SearchCatalogData | null>(null);
    const [loadError, setLoadError] = useState(false);
    const [focusedIndex, setFocusedIndex] = useState(-1); // -1 = input
    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    // Quando o IME fecha (blur), o MESMO keydown ainda chega no onBack/onEnter
    // — este timestamp separa "fechar teclado" de "fechar overlay"
    const lastInputBlurAtRef = useRef(0);

    // Reprodução dentro do overlay
    const [playingChannel, setPlayingChannel] = useState<LiveStream | null>(null);
    const [playingMovie, setPlayingMovie] = useState<VODStream & { playStreamId?: number; idDoProgresso?: string } | null>(null);
    const [modalSeries, setModalSeries] = useState<Series | null>(null);
    const [seriesQueue, setSeriesQueue] = useState<EpisodeQueue | null>(null);

    useWatchSession('live', playingChannel?.name || '');

    // Carrega (ou reaproveita) o catálogo unificado
    useEffect(() => {
        let cancelled = false;
        loadSearchCatalog()
            .then(data => { if (!cancelled) setCatalog(data); })
            .catch(() => { if (!cancelled) setLoadError(true); });
        return () => { cancelled = true; };
    }, []);

    // Foco inicial no input (abre o IME)
    useEffect(() => {
        inputRef.current?.focus();
    }, []);

    const { results, mais, pedidas, atendem } = useMemo<{ results: ResultItem[]; mais: Record<ResultItem['kind'], number>; pedidas: Set<string>; atendem: Map<string, Set<string>> }>(() => {
        const nenhum = { channel: 0, movie: 0, series: 0 };
        if (!catalog || query.trim().length < 2) return { results: [], mais: nenhum, pedidas: new Set<string>(), atendem: new Map<string, Set<string>>() };
        const canais = searchGroup(catalog.channels, query, GROUP_LIMIT);
        const filmes = searchMovies(catalog, query, GROUP_LIMIT);
        const series = searchGroup(catalog.series, query, GROUP_LIMIT);
        // Erro de digitação só se as três listas voltaram vazias.
        const vazio = canais.items.length + filmes.items.length + series.items.length === 0;
        return {
            results: [
                ...(vazio ? searchTypo(catalog.channels, query, GROUP_LIMIT) : canais.items).map(channel => ({ kind: 'channel' as const, channel })),
                ...(vazio ? searchTypo(catalog.movies, query, GROUP_LIMIT) : filmes.items).map(movie => ({ kind: 'movie' as const, movie })),
                ...(vazio ? searchTypo(catalog.series, query, GROUP_LIMIT) : series.items).map(series => ({ kind: 'series' as const, series })),
            ],
            mais: { channel: canais.mais, movie: filmes.mais, series: series.mais },
            pedidas: vazio ? new Set<string>() : filmes.pedidas,
            atendem: vazio ? new Map<string, Set<string>>() : filmes.atendem,
        };
    }, [catalog, query]);

    // Índice focado sempre no range quando os resultados mudam
    const safeIndex = Math.min(focusedIndex, results.length - 1);

    // Mantém o resultado focado visível
    useEffect(() => {
        if (safeIndex < 0) return;
        const focused = listRef.current?.querySelector('.gs-result.tv-focused');
        focused?.scrollIntoView({ block: 'nearest' });
        // No último resultado o aviso "+ N resultados" fica logo abaixo da borda
        // e o 'nearest' para antes dele: rola até o fim
        const lista = listRef.current;
        if (lista && safeIndex === results.length - 1) lista.scrollTop = lista.scrollHeight;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [safeIndex]);

    const activateResult = (item: ResultItem) => {
        if (item.kind === 'channel') {
            storage.setLastChannel(item.channel.stream_id);
            zapHistory.push(item.channel.stream_id);
            setPlayingChannel(item.channel);
        } else if (item.kind === 'movie') {
            setPlayingMovie(versaoParaTocar(item.movie));
        } else {
            marcarSerieVista(item.series.series_id, item.series.last_modified);
            setModalSeries(item.series);
        }
    };

    // Qual versão toca. Versão pedida pelo nome ('duna dub'): ela, mas com o
    // progresso no id do GRUPO (como a ficha de Filmes), senão 'duna' e 'duna dub'
    // guardariam o ponto em lugares diferentes. Sem etiqueta é o grupo (mesmo id
    // do card em Filmes; o player retoma na versão em que a pessoa parou); quem
    // parou numa versão pelo id dela, em busca de antes, continua dali, com o
    // container dela.
    const versaoParaTocar = (filme: VODStream): VODStream & { playStreamId?: number; idDoProgresso?: string } => {
        const id = String(filme.stream_id);
        const grupo = catalog?.groupOf.get(id);
        // Versão pedida pela consulta, inclusive a principal do grupo: sem isto
        // 'duna dub' abria a versão em que a pessoa parou, não a da linha.
        if (grupo && pedidas.has(id)) {
            // Quem parou numa versão que atende ao pedido continua nela, no
            // minuto em que parou (o player retoma na versão salva do grupo);
            // só a que NÃO atende cede à pedida ('duna dub' com ponto na LEG)
            const servem = atendem.get(id) ?? new Set([id]);
            const salvaDoGrupo = progressService.getMovieResumeTime(grupo) != null
                ? progressService.getMovie(grupo)?.streamId : null;
            if (salvaDoGrupo != null && servem.has(String(salvaDoGrupo))) {
                const salva = catalog?.versionsOf.get(grupo)?.find(v => String(v.stream_id) === String(salvaDoGrupo)) ?? filme;
                return { ...salva, idDoProgresso: grupo, playStreamId: salva.stream_id };
            }
            if (grupo !== id && progressService.getMovieResumeTime(id) != null) return filme;
            return { ...filme, idDoProgresso: grupo, playStreamId: filme.stream_id };
        }
        if (grupo && grupo !== id) {
            return progressService.getMovieResumeTime(id) != null
                ? filme
                : { ...filme, idDoProgresso: grupo, playStreamId: filme.stream_id };
        }
        const versoes = catalog?.versionsOf.get(id);
        if (!versoes || progressService.getMovieResumeTime(id) != null) return filme;
        return versoes.find(v => progressService.getMovieResumeTime(String(v.stream_id)) != null) ?? filme;
    };

    // Sem fila, devolve o aviso — a ficha continua aberta e o mostra (T135)
    const playSeriesEpisode = async (series: Series, season?: number, episode?: number, ctx?: ContextoDoPlay) => {
        const { fila, aviso } = await montarFilaOuAviso(series.series_id, series.name, series.cover, season, episode, ctx?.info);
        if (ctx && !ctx.vale()) return null;
        if (!fila) return aviso;
        setSeriesQueue(fila);
        setModalSeries(null);
        return null;
    };

    const overlayBusy = !!(playingChannel || playingMovie || modalSeries || seriesQueue);

    useTVNavigation({
        enabled: enabled && !overlayBusy,
        onNavigate: (direction) => {
            if (direction === 'down') {
                setFocusedIndex(prev => Math.min(results.length - 1, prev + 1));
            } else if (direction === 'up') {
                setFocusedIndex(prev => {
                    const next = prev - 1;
                    if (next < 0) {
                        inputRef.current?.focus();
                        return -1;
                    }
                    return next;
                });
            } else if (direction === 'left') {
                // A dica diz "← Fechar". Dentro do campo o ← nem chega aqui:
                // o useTVNavigation deixa a tecla pro cursor do teclado nativo
                onClose();
            }
        },
        onEnter: (fromInput) => {
            if (safeIndex < 0) {
                // OK no input: com resultados, desce pra lista (refocar o
                // input criava um loop — resultados inalcançáveis por D-pad)
                if (results.length > 0) {
                    setFocusedIndex(0);
                } else if (!fromInput) {
                    // Vindo do campo (OK ou Concluído) o hook acabou de fechar o
                    // teclado: refocar aqui o reabriria na hora, em laço
                    inputRef.current?.focus();
                }
                return;
            }
            const item = results[safeIndex];
            if (item) activateResult(item);
        },
        onBack: () => {
            // Back que acabou de fechar o IME não fecha o overlay junto
            if (Date.now() - lastInputBlurAtRef.current < 150) {
                if (results.length > 0) setFocusedIndex(0);
                return;
            }
            onClose();
        },
    });

    const resultLabel = (item: ResultItem): { icon: string; name: string; type: string } => {
        if (item.kind === 'channel') return { icon: '📺', name: item.channel.name, type: t('type_channel') };
        if (item.kind === 'movie') return { icon: '🎬', name: item.movie.name, type: t('type_movie') };
        return { icon: '🍿', name: item.series.name, type: t('type_series') };
    };

    return (
        <div className="gs-overlay">
            <div className="gs-panel">
                <div className="gs-header">
                    <span className="gs-icon">🔍</span>
                    <input
                        ref={inputRef}
                        className="gs-input"
                        value={query}
                        onChange={(e) => {
                            setQuery(e.target.value);
                            setFocusedIndex(-1);
                        }}
                        placeholder={t('gs_placeholder')}
                        autoComplete="off"
                        spellCheck={false}
                        onBlur={() => { lastInputBlurAtRef.current = Date.now(); }}
                    />
                    <button className="gs-close" onClick={onClose} aria-label={t('gs_close')}>✕</button>
                </div>

                <div ref={listRef} className="gs-results">
                    {loadError && (
                        <div className="gs-empty">{t('gs_error')}</div>
                    )}
                    {!loadError && !catalog && (
                        <div className="gs-empty">{t('gs_loading')}</div>
                    )}
                    {catalog && query.trim().length < 2 && (
                        <div className="gs-empty">{t('gs_min_chars')}</div>
                    )}
                    {catalog && query.trim().length >= 2 && results.length === 0 && (
                        <div className="gs-empty">{t('gs_none', { q: query })}</div>
                    )}
                    {results.map((item, index) => {
                        const label = resultLabel(item);
                        const ultimoDoGrupo = results[index + 1]?.kind !== item.kind;
                        return (
                            <Fragment key={`${item.kind}-${index}`}>
                                <div
                                    className={`gs-result ${safeIndex === index ? 'tv-focused' : ''}`}
                                    onClick={() => activateResult(item)}
                                >
                                    <span className="gs-result-icon">{label.icon}</span>
                                    <span className="gs-result-name">{label.name}</span>
                                    <span className="gs-result-type">{label.type}</span>
                                </div>
                                {ultimoDoGrupo && mais[item.kind] > 0 && (
                                    <div className="gs-more">
                                        {t(MAIS_DO_GRUPO[item.kind][mais[item.kind] === 1 ? 'one' : 'other'], { n: mais[item.kind] })}
                                    </div>
                                )}
                            </Fragment>
                        );
                    })}
                </div>

                <div className="gs-hints">
                    <span>{t('hint_nav2')}</span>
                    <span>{t('hint_ok_open')}</span>
                    <span>{t('hint_close')}</span>
                </div>
            </div>

            {/* Reprodução dentro do overlay */}
            {playingChannel && (
                <VideoPlayer
                    isOverlayOwner
                    navEnabled={enabled}
                    src={playingChannel.direct_source || api.getLiveStreamUrl(playingChannel.stream_id)}
                    title={playingChannel.name}
                    poster={playingChannel.stream_icon}
                    isLive
                    autoPlay
                    contentType="live"
                    contentKey={`live-${playingChannel.stream_id}`}
                    onClose={() => setPlayingChannel(null)}
                />
            )}

            {playingMovie && (
                <MoviePlayer
                    isOverlayOwner
                    navEnabled={enabled}
                    movieId={playingMovie.idDoProgresso ?? String(playingMovie.stream_id)}
                    streamId={playingMovie.playStreamId}
                    title={playingMovie.name}
                    poster={playingMovie.stream_icon || playingMovie.cover}
                    container={playingMovie.container_extension}
                    onClose={() => setPlayingMovie(null)}
                />
            )}

            {modalSeries && (
                <ContentDetailModal
                    isOpen={true}
                    onClose={() => setModalSeries(null)}
                    contentId={String(modalSeries.series_id)}
                    contentType="series"
                    contentData={{
                        name: modalSeries.name,
                        cover: modalSeries.cover,
                        rating: modalSeries.rating,
                        plot: modalSeries.plot,
                        genre: modalSeries.genre,
                        release_date: modalSeries.release_date,
                    }}
                    onPlay={(season, episode, ctx) => playSeriesEpisode(modalSeries, season, episode, ctx)}
                    enabled={enabled}
                />
            )}

            {seriesQueue && (
                <SeriesQueuePlayer
                    isOverlayOwner
                    navEnabled={enabled}
                    queue={seriesQueue}
                    onClose={() => setSeriesQueue(null)}
                />
            )}
        </div>
    );
}
