// Favorites Page - Matching NeoStream Desktop Style

import { useCallback, useMemo, useRef, useState } from 'react';
import { storage, type FavoriteItem } from '../services/storage';
import { api } from '../services/api';
import { useTVNavigation } from '../hooks/useTVNavigation';
import { useTranslation } from '../hooks/useTranslation';
import { useRolarAteOFocado } from '../hooks/useRolarAteOFocado';
import { useFocusZone } from '../contexts/FocusContext';
import { kidsFilter } from '../services/kidsFilter';
import { useCatalogoDoKids, soOQueOKidsEnxerga } from '../hooks/useCatalogoDoKids';
import { useAbrirFilme } from '../hooks/useAbrirFilme';
import type { AberturaDoFilme } from '../services/versaoDoFilme';
import { ContentDetailModal } from '../components/ContentDetailModal';
import { MoviePlayer } from '../components/MoviePlayer';
import { SeriesQueuePlayer } from '../components/SeriesQueuePlayer';
import { VideoPlayer } from '../components/VideoPlayer';
import { PosterPreguicoso } from '../components/PosterPreguicoso';
import { montarFilaOuAviso, marcarSerieVista, type EpisodeQueue, type ContextoDoPlay } from '../services/seriesPlayback';
import './Favorites.css';

interface FavoritesProps {
    onNavigate?: (page: string) => void;
}

export function Favorites({ onNavigate }: FavoritesProps) {
    const { t } = useTranslation();
    const [guardados, setItems] = useState<FavoriteItem[]>(() => storage.getFavorites());
    // No Kids só aparece o que o catálogo já filtrado pelo adulto tem
    const catalogoKids = useCatalogoDoKids();
    const items = useMemo(() => soOQueOKidsEnxerga(guardados, catalogoKids), [guardados, catalogoKids]);
    const [activeTab, setActiveTab] = useState<'all' | 'movies' | 'series' | 'channels'>('all');
    const [removingId, setRemovingId] = useState<string | null>(null);
    const { focusZone, setFocusZone } = useFocusZone();
    // Com o foco no menu lateral nada da grade fica aceso: só um anel vale
    const noConteudo = focusZone === 'content';
    const [kidsActive] = useState(() => kidsFilter.isKidsActive());
    // Kids sem catálogo para conferir (carregando ou falhou): não mostra nada
    const kidsEsperando = kidsActive && catalogoKids.estado !== 'pronto';

    // Playback / modal
    const [modalItem, setModalItem] = useState<FavoriteItem | null>(null);
    const [playingMovie, setPlayingMovie] = useState<(AberturaDoFilme & { item: FavoriteItem }) | null>(null);
    const { abrir: abrirFilme, cancelar: cancelarAbertura } = useAbrirFilme<FavoriteItem>(
        useCallback(abertura => {
            setPlayingMovie(abertura);
            setModalItem(null);
        }, [])
    );
    const [playingChannel, setPlayingChannel] = useState<FavoriteItem | null>(null);
    const [seriesQueue, setSeriesQueue] = useState<EpisodeQueue | null>(null);

    // Focus states for TV navigation
    const [focusArea, setFocusArea] = useState<'tabs' | 'items'>('items');
    // Confirmação de dois toques pro "Limpar Tudo" (mesmo padrão do reset das
    // Configurações): apagar a lista inteira sem confirmar seria cruel
    const [clearArmed, setClearArmed] = useState(false);
    const [focusedTabIndex, setFocusedTabIndex] = useState(0);
    const [focusedItemIndex, setFocusedItemIndex] = useState(0);
    const [emptyFocusIndex, setEmptyFocusIndex] = useState(0);
    // Quem rola é o documento: sem contêiner, a capa vigia o viewport (raiz null)
    const raizDaRolagem = useRef<Element | null>(null);
    const gradeRef = useRef<HTMLDivElement>(null);
    // Capas que o provedor não entregou: cai no placeholder em vez do ícone
    // de imagem quebrada
    const [capasQuebradas, setCapasQuebradas] = useState<Set<string>>(() => new Set());

    const loadItems = useCallback(() => {
        setItems(storage.getFavorites());
    }, []);

    const removeItem = (item: FavoriteItem) => {
        setRemovingId(item.id);
        setTimeout(() => {
            storage.removeFavorite(item.id, item.type);
            loadItems();
            setRemovingId(null);
            // Reancora o indice: sem isto, apagar itens do fim deixava
            // focusedItemIndex alem da lista e as setas ficavam mortas
            setFocusedItemIndex(prev => Math.max(0, Math.min(prev, displayItems.length - 2)));
        }, 300);
    };

    const clearAll = () => {
        // No Kids a tela esconde parte da lista: apaga só o que a pessoa vê
        if (kidsActive) items.forEach(item => storage.removeFavorite(item.id, item.type));
        else storage.clearFavorites();
        loadItems();
    };

    const movies = items.filter(item => item.type === 'movie');
    const series = items.filter(item => item.type === 'series');
    const channels = items.filter(item => item.type === 'channel');

    const displayItems = activeTab === 'all' ? items :
        activeTab === 'movies' ? movies :
            activeTab === 'series' ? series : channels;

    // Indice focado sempre no range (a lista encolhe ao remover itens)
    const safeItemIndex = Math.min(focusedItemIndex, Math.max(0, displayItems.length - 1));

    // Aba sem itens (Canais vazia) deixaria focusArea='items' sem card nenhum
    // e a tela inteira sem realce; ajuste no RENDER, como na Minha Lista
    if (focusArea === 'items' && items.length > 0 && displayItems.length === 0) setFocusArea('tabs');

    useRolarAteOFocado(gradeRef, {
        naGrade: focusArea === 'items',
        indice: safeItemIndex,
        colunas: 6,
        chave: `${activeTab}-${displayItems.length}`,
    });

    const tabs = ['all', 'movies', 'series', 'channels'] as const;
    // Slots da faixa do cabeçalho: as abas + "Limpar Tudo" (que só existe
    // quando há algo pra limpar — slot invisível vira parada morta do D-pad)
    const headerSlots = tabs.length + (items.length > 0 ? 1 : 0);

    // Abrir item: canal toca direto; filme/série abrem a ficha
    const openItem = (item: FavoriteItem) => {
        if (item.type === 'channel') {
            setPlayingChannel(item);
        } else {
            if (item.type === 'series') marcarSerieVista(item.id);
            setModalItem(item);
        }
    };

    // Sem fila, devolve o aviso — a ficha continua aberta e o mostra (T135)
    const playSeriesEpisode = async (item: FavoriteItem, season?: number, episode?: number, ctx?: ContextoDoPlay) => {
        const { fila, aviso } = await montarFilaOuAviso(item.id, item.title, item.poster, season, episode, ctx?.info);
        if (ctx && !ctx.vale()) return null;
        if (!fila) return aviso;
        setSeriesQueue(fila);
        setModalItem(null);
        return null;
    };

    // TV Navigation
    const handleNavigate = (direction: 'up' | 'down' | 'left' | 'right') => {
        setClearArmed(false); // sair da linha cancela a confirmação
        if (kidsEsperando) {
            if (direction === 'left') setFocusZone('sidebar');
            return;
        }
        if (items.length === 0) {
            if (direction === 'left') {
                if (emptyFocusIndex === 0) setFocusZone('sidebar');
                else setEmptyFocusIndex(0);
            } else if (direction === 'right') {
                setEmptyFocusIndex(1);
            }
            return;
        }

        if (focusArea === 'tabs') {
            if (direction === 'left') {
                if (focusedTabIndex === 0) setFocusZone('sidebar');
                else setFocusedTabIndex(prev => Math.max(0, prev - 1));
            } else if (direction === 'right') {
                // O último slot é o "Limpar Tudo" — botão que existia no
                // desenho e que nenhuma tecla alcançava
                setFocusedTabIndex(prev => Math.min(headerSlots - 1, prev + 1));
            } else if (direction === 'down') {
                setFocusArea('items');
                setFocusedItemIndex(0);
            }
        } else if (focusArea === 'items') {
            const cols = 6;
            const total = displayItems.length;

            if (direction === 'up') {
                if (safeItemIndex < cols) {
                    setFocusArea('tabs');
                } else {
                    setFocusedItemIndex(safeItemIndex - cols);
                }
            } else if (direction === 'down') {
                setFocusedItemIndex(Math.min(total - 1, safeItemIndex + cols));
            } else if (direction === 'left') {
                if (safeItemIndex % cols === 0) setFocusZone('sidebar');
                else setFocusedItemIndex(safeItemIndex - 1);
            } else if (direction === 'right') {
                setFocusedItemIndex(Math.min(total - 1, safeItemIndex + 1));
            }
        }
    };

    const handleEnter = () => {
        if (kidsEsperando) return;
        if (items.length === 0) {
            onNavigate?.(emptyFocusIndex === 0 ? 'movies' : 'series');
            return;
        }

        if (focusArea === 'tabs') {
            if (focusedTabIndex >= tabs.length) {
                // Apagar tudo é irreversível: o primeiro OK arma, o segundo faz
                if (clearArmed) {
                    clearAll();
                    setClearArmed(false);
                } else {
                    setClearArmed(true);
                }
                return;
            }
            setActiveTab(tabs[focusedTabIndex]);
        } else if (focusArea === 'items') {
            const item = displayItems[safeItemIndex];
            if (item) openItem(item);
        }
    };

    useTVNavigation({
        onNavigate: handleNavigate,
        onEnter: handleEnter,
        onBack: () => {
            // Sem isto a tecla nao fazia nada e o usuario ficava preso na
            // pagina. Voltar devolve o foco pra sidebar; de la vai pra Home.
            setFocusZone('sidebar');
        },
        onAction: (action) => {
            // 🔴 remove o item em foco — mesma convenção do resto do app
            if (kidsEsperando || action !== 'red' || focusArea !== 'items') return;
            const item = displayItems[safeItemIndex];
            if (item) removeItem(item);
        },
        enabled: focusZone === 'content' && !modalItem && !playingMovie && !playingChannel && !seriesQueue,
    });

    // Perfil Kids: a lista é do perfil, mas pode ter ids de antes da migração de
    // escopo (de outro perfil). Só aparece o que o catálogo do Kids tem; sem
    // catálogo para conferir, nada.
    if (kidsEsperando) {
        return (
            <div className="favorites-page">
                <div className="favorites-backdrop" />
                <div className="empty-state">
                    <div className="empty-icon-container">
                        <div className="empty-icon">👶</div>
                        <div className="empty-icon-glow" />
                    </div>
                    <h2 className="empty-title">
                        {catalogoKids.estado === 'falhou' ? t('fav_kids_failed') : t('fav_kids_loading')}
                    </h2>
                    {catalogoKids.estado === 'falhou' && (
                        <p className="empty-text">
                            {t('kids_no_catalog')}
                        </p>
                    )}
                </div>
            </div>
        );
    }

    // Empty State
    if (items.length === 0) {
        return (
            <div className="favorites-page">
                <div className="favorites-backdrop" />
                <div className="empty-state">
                    <div className="empty-icon-container">
                        <div className="empty-icon">♥</div>
                        <div className="empty-icon-glow" />
                    </div>
                    <h2 className="empty-title">{t('fav_empty_title')}</h2>
                    <p className="empty-text">
                        {t('fav_empty_text_a')}<strong>{t('fav_empty_heart')}</strong>{t('fav_empty_text_b')}
                    </p>
                    <div className="empty-suggestions">
                        <button
                            className={`suggestion-btn ${noConteudo && emptyFocusIndex === 0 ? 'tv-focused' : ''}`}
                            onClick={() => onNavigate?.('movies')}
                        >
                            <span>🎬</span>
                            <span>{t('fav_explore_movies')}</span>
                        </button>
                        <button
                            className={`suggestion-btn ${noConteudo && emptyFocusIndex === 1 ? 'tv-focused' : ''}`}
                            onClick={() => onNavigate?.('series')}
                        >
                            <span>🍿</span>
                            <span>{t('fav_explore_series')}</span>
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="favorites-page">
            <div className="favorites-backdrop" />

            {/* Header */}
            <header className="favorites-header">
                <div className="header-title">
                    <div className="title-icon">♥</div>
                    <div>
                        <h1>{t('fav_title')}</h1>
                        <p className="subtitle">{t(items.length === 1 ? 'fav_saved_count_one' : 'fav_saved_count', { n: items.length })}</p>
                    </div>
                </div>
                {items.length > 0 && (
                    <button
                        className={`clear-btn ${noConteudo && focusArea === 'tabs' && focusedTabIndex >= tabs.length ? 'tv-focused' : ''} ${clearArmed ? 'armed' : ''}`}
                        onClick={clearAll}
                    >
                        <span>🗑️</span>
                        <span>{clearArmed ? t('fav_clear_armed') : t('fav_clear_all')}</span>
                    </button>
                )}
            </header>

            {/* Tabs */}
            <div className="tabs-container">
                <button
                    className={`tab ${activeTab === 'all' ? 'active' : ''} ${noConteudo && focusArea === 'tabs' && focusedTabIndex === 0 ? 'tv-focused' : ''}`}
                    onClick={() => setActiveTab('all')}
                >
                    <span>{t('common_all')}</span>
                    <span className="tab-count">{items.length}</span>
                </button>
                <button
                    className={`tab ${activeTab === 'movies' ? 'active' : ''} ${noConteudo && focusArea === 'tabs' && focusedTabIndex === 1 ? 'tv-focused' : ''}`}
                    onClick={() => setActiveTab('movies')}
                >
                    <span>{t('common_movies')}</span>
                    <span className="tab-count">{movies.length}</span>
                </button>
                <button
                    className={`tab ${activeTab === 'series' ? 'active' : ''} ${noConteudo && focusArea === 'tabs' && focusedTabIndex === 2 ? 'tv-focused' : ''}`}
                    onClick={() => setActiveTab('series')}
                >
                    <span>{t('common_series')}</span>
                    <span className="tab-count">{series.length}</span>
                </button>
                <button
                    className={`tab ${activeTab === 'channels' ? 'active' : ''} ${noConteudo && focusArea === 'tabs' && focusedTabIndex === 3 ? 'tv-focused' : ''}`}
                    onClick={() => setActiveTab('channels')}
                >
                    <span>{t('home_channels')}</span>
                    <span className="tab-count">{channels.length}</span>
                </button>
            </div>

            {/* Cards Grid */}
            <div className="cards-grid" ref={gradeRef}>
                {displayItems.map((item, index) => (
                    <div
                        key={`${item.type}-${item.id}`}
                        className={`card ${removingId === item.id ? 'removing' : ''} ${noConteudo && focusArea === 'items' && safeItemIndex === index ? 'tv-focused' : ''}`}
                        style={{ animationDelay: `${Math.min(index * 0.03, 0.5)}s` }}
                        // O Guia de Voz lê o card em foco: sem o nome, falava os emojis junto do título
                        aria-label={t(item.type === 'movie' ? 'fav_card_movie' : item.type === 'series' ? 'fav_card_series' : 'fav_card_channel', { nome: `${item.title}${item.year ? `, ${item.year}` : ''}` })}
                        onClick={() => openItem(item)}
                    >
                        {/* A capa só existe com o card perto da tela: `loading="lazy"`
                            não existe no Chromium 69 e a lista pode ter centenas. */}
                        <PosterPreguicoso
                            className={`card-poster ${item.type === 'movie' || item.type === 'series' ? '' : 'card-poster-logo'}`}
                            src={capasQuebradas.has(`${item.type}-${item.id}`) ? null : item.poster}
                            alt={item.title}
                            raiz={raizDaRolagem}
                            onError={() => setCapasQuebradas(prev => new Set(prev).add(`${item.type}-${item.id}`))}
                        >
                            {(!item.poster || capasQuebradas.has(`${item.type}-${item.id}`)) && (
                                <div className="poster-placeholder">
                                    {item.type === 'movie' ? '🎬' : item.type === 'series' ? '🍿' : '📡'}
                                </div>
                            )}
                            <div className="card-type">
                                {item.type === 'movie' ? t('type_movie') : item.type === 'series' ? t('type_series') : t('type_channel')}
                            </div>
                            <div className="card-overlay">
                                <button
                                    className="remove-btn"
                                    aria-label={t('fav_remove_aria', { title: item.title })}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        removeItem(item);
                                    }}
                                >
                                    🗑️
                                </button>
                            </div>
                        </PosterPreguicoso>
                        <div className="card-info">
                            <h3 className="card-title">{item.title}</h3>
                            <div className="card-meta">
                                {item.year && <span>{item.year}</span>}
                                {item.rating && <span>★ {item.rating}</span>}
                            </div>
                        </div>
                    </div>
                ))}
            </div>

            {/* Footer Hints */}
            <div className="favorites-hints">
                <span>{t('hint_arrows_nav')}</span>
                <span>{t('hint_ok_select')}</span>
                <span className="hint-red">{t('fav_hint_remove')}</span>
                <span>{t('hint_back_plain')}</span>
            </div>

            {/* Content Detail Modal */}
            {modalItem && (
                <ContentDetailModal
                    isOpen={true}
                    onClose={() => { cancelarAbertura(); setModalItem(null); loadItems(); }}
                    contentId={modalItem.id}
                    contentType={modalItem.type === 'series' ? 'series' : 'movie'}
                    contentData={{
                        name: modalItem.title,
                        cover: modalItem.poster || '',
                        rating: modalItem.rating,
                        container_extension: modalItem.container,
                    }}
                    onPlay={(season, episode, ctx) => {
                        if (modalItem.type === 'movie') {
                            return abrirFilme(modalItem, ctx?.vale);
                        } else {
                            return playSeriesEpisode(modalItem, season, episode, ctx);
                        }
                    }}
                />
            )}

            {/* Movie Player */}
            {playingMovie && (
                <MoviePlayer
                    movieId={playingMovie.item.id}
                    title={playingMovie.name}
                    poster={playingMovie.item.poster}
                    container={playingMovie.container}
                    streamId={playingMovie.streamId}
                    versaoConfirmada={playingMovie.versaoConfirmada}
                    onClose={() => setPlayingMovie(null)}
                />
            )}

            {/* Live Channel Player */}
            {playingChannel && (
                <VideoPlayer
                    src={api.getLiveStreamUrl(Number(playingChannel.id))}
                    title={playingChannel.title}
                    poster={playingChannel.poster}
                    isLive
                    autoPlay
                    contentType="live"
                    // Mesma chave da TV ao vivo: proporção e qualidade do canal
                    // valem também aqui (T005). O id do favorito de canal é o
                    // stream_id em texto (toggleFavorite da LiveTV)
                    contentKey={`live-${playingChannel.id}`}
                    onClose={() => setPlayingChannel(null)}
                />
            )}

            {/* Series Player */}
            {seriesQueue && (
                <SeriesQueuePlayer
                    queue={seriesQueue}
                    onClose={() => setSeriesQueue(null)}
                />
            )}
        </div>
    );
}
