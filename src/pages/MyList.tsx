// MyList Page - Watch Later List - Matching NeoStream Desktop Style

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { storage, type WatchLaterItem } from '../services/storage';
import { useTVNavigation } from '../hooks/useTVNavigation';
import { useTranslation } from '../hooks/useTranslation';
import { useRolarAteOFocado } from '../hooks/useRolarAteOFocado';
import { useFocusZone } from '../contexts/FocusContext';
import { kidsFilter } from '../services/kidsFilter';
import { useCatalogoDoKids, soOQueOKidsEnxerga } from '../hooks/useCatalogoDoKids';
import { useAbrirFilme } from '../hooks/useAbrirFilme';
import type { AberturaDoFilme } from '../services/versaoDoFilme';
import { listsService, NOMES_SUGERIDOS, MAX_LISTAS, type ListaNomeada } from '../services/listsService';
import { ContentDetailModal } from '../components/ContentDetailModal';
import { MoviePlayer } from '../components/MoviePlayer';
import { SeriesQueuePlayer } from '../components/SeriesQueuePlayer';
import { PosterPreguicoso } from '../components/PosterPreguicoso';
import { montarFilaOuAviso, marcarSerieVista, type EpisodeQueue, type ContextoDoPlay } from '../services/seriesPlayback';
import './MyList.css';

interface MyListProps {
    onNavigate?: (page: string) => void;
}

export function MyList({ onNavigate }: MyListProps) {
    const { t } = useTranslation();
    const [guardados, setItems] = useState<WatchLaterItem[]>(() => storage.getWatchLater());
    // No Kids só aparece o que o catálogo já filtrado pelo adulto tem
    const catalogoKids = useCatalogoDoKids();
    const items = useMemo(() => soOQueOKidsEnxerga(guardados, catalogoKids), [guardados, catalogoKids]);
    // Abas: os três filtros de tipo E as listas nomeadas (item 30). É UMA
    // dimensão só — "o que mostrar" —, então cabe numa fileira de abas sem
    // inventar uma segunda zona de foco.
    const [activeTab, setActiveTab] = useState<string>('all');
    const [listasGuardadas, setListas] = useState<ListaNomeada[]>(() => listsService.list());
    const listas = useMemo(() => catalogoKids.estado === 'livre'
        ? listasGuardadas
        : listasGuardadas.map(lista => ({ ...lista, itens: soOQueOKidsEnxerga(lista.itens, catalogoKids) })),
    [listasGuardadas, catalogoKids]);
    // Overlays do D-pad: criar lista (sugestões) e "adicionar a…"
    const [criandoLista, setCriandoLista] = useState(false);
    const [sugestaoIndex, setSugestaoIndex] = useState(0);
    const [addAlvo, setAddAlvo] = useState<WatchLaterItem | null>(null);
    const [addIndex, setAddIndex] = useState(0);
    const [aviso, setAviso] = useState('');
    // Confirmacao de dois toques pra apagar uma lista (mesmo padrao do
    // "Limpar Tudo"): guarda o id armado, nao um booleano
    const [excluirArmado, setExcluirArmado] = useState<string | null>(null);
    // O painel de destinos e a fileira de abas rolam: sem levar o foco
    // junto, o realce sai da area visivel e o usuario navega as cegas
    const destinosRef = useRef<HTMLDivElement>(null);
    const abasRef = useRef<HTMLDivElement>(null);
    // Quem rola é o documento: sem contêiner, a capa vigia o viewport (raiz null)
    const raizDaRolagem = useRef<Element | null>(null);
    const gradeRef = useRef<HTMLDivElement>(null);
    // Capas que o provedor não entregou: cai no placeholder em vez do ícone
    // de imagem quebrada
    const [capasQuebradas, setCapasQuebradas] = useState<Set<string>>(() => new Set());
    const [removingId, setRemovingId] = useState<string | null>(null);
    const { focusZone, setFocusZone } = useFocusZone();
    // Com o foco no menu lateral nada da grade fica aceso: só um anel vale
    const noConteudo = focusZone === 'content';
    const [kidsActive] = useState(() => kidsFilter.isKidsActive());
    // Kids sem catálogo para conferir (carregando ou falhou): não mostra nada
    const kidsEsperando = kidsActive && catalogoKids.estado !== 'pronto';

    // Playback / modal
    const [modalItem, setModalItem] = useState<WatchLaterItem | null>(null);
    const [playingMovie, setPlayingMovie] = useState<(AberturaDoFilme & { item: WatchLaterItem }) | null>(null);
    const { abrir: abrirFilme, cancelar: cancelarAbertura, esperando: abrindoFilme } = useAbrirFilme<WatchLaterItem>(
        useCallback(abertura => {
            setPlayingMovie(abertura);
            setModalItem(null);
        }, [])
    );
    const [seriesQueue, setSeriesQueue] = useState<EpisodeQueue | null>(null);

    // Focus states for TV navigation
    const [focusArea, setFocusArea] = useState<'tabs' | 'items'>('items');
    // Confirmação de dois toques pro "Limpar Tudo" (mesmo padrão do reset das
    // Configurações): apagar a lista inteira sem confirmar seria cruel
    const [clearArmed, setClearArmed] = useState(false);
    const [focusedTabIndex, setFocusedTabIndex] = useState(0);
    const [focusedItemIndex, setFocusedItemIndex] = useState(0);
    const [emptyFocusIndex, setEmptyFocusIndex] = useState(0);

    useEffect(() => {
        if (focusArea !== 'tabs') return;
        const aba = abasRef.current?.querySelectorAll('.tab')[focusedTabIndex] as HTMLElement | undefined;
        aba?.scrollIntoView({ block: 'nearest', inline: 'center' });
    }, [focusArea, focusedTabIndex]);

    useEffect(() => {
        if (!addAlvo) return;
        const alvo = destinosRef.current?.querySelectorAll('.mylist-destino')[addIndex] as HTMLElement | undefined;
        alvo?.scrollIntoView({ block: 'nearest' });
    }, [addAlvo, addIndex]);

    const loadItems = useCallback(() => {
        setItems(storage.getWatchLater());
    }, []);

    const removeItem = (item: WatchLaterItem) => {
        setRemovingId(item.id);
        setTimeout(() => {
            storage.removeWatchLater(item.id, item.type);
            loadItems();
            setRemovingId(null);
            // Reancora o indice REAL no saneado: sem isto, apagar itens do fim
            // deixava focusedItemIndex alem da lista e as setas ficavam mortas
            // por varios toques ate o numero voltar ao range
            setFocusedItemIndex(prev => Math.max(0, Math.min(prev, displayItems.length - 2)));
        }, 300);
    };

    const clearAll = () => {
        // No Kids a tela esconde parte da lista: apaga só o que a pessoa vê
        if (kidsActive) items.forEach(item => storage.removeWatchLater(item.id, item.type));
        else storage.clearWatchLater();
        loadItems();
    };

    // "Limpar Tudo" pelo OK E pelo clique (T038): o primeiro arma, o segundo
    // apaga. O clique chamava o clearAll direto — um toque do ponteiro
    // apagava a lista inteira sem a confirmação que o OK sempre pediu.
    const armarOuLimpar = () => {
        if (clearArmed) {
            clearAll();
            setClearArmed(false);
        } else {
            setClearArmed(true);
        }
    };

    const movies = items.filter(item => item.type === 'movie');
    const series = items.filter(item => item.type === 'series');
    const listaAtiva = activeTab.startsWith('list:')
        ? listas.find(lista => `list:${lista.id}` === activeTab) || null
        : null;

    const displayItems = listaAtiva ? listaAtiva.itens
        : activeTab === 'all' ? items
        : activeTab === 'movies' ? movies
        : series;

    // Indice focado sempre no range (a lista encolhe ao remover itens)
    const safeItemIndex = Math.min(focusedItemIndex, Math.max(0, displayItems.length - 1));

    // Abas ancoradas por ID, nunca por posição: as listas nomeadas entram e
    // saem, e índice posicional com item condicional é o defeito que já mandou
    // o foco pro botão errado neste repositório.
    const tabs: string[] = [
        'all', 'movies', 'series',
        ...listas.map(lista => `list:${lista.id}`),
        ...(listas.length < MAX_LISTAS ? ['new'] : []),
    ];
    // "Limpar Tudo" apaga a lista PADRÃO (storage.clearWatchLater); as listas
    // nomeadas vivem em outra chave. Com uma lista nomeada aberta o botão
    // apagava a lista que não estava na tela — e, pra quem lia "limpa esta
    // lista", apagava em silêncio a errada. Ali ele não existe: a lista nomeada
    // já tem 🔴 (tira o item) e 🔵 (apaga a lista), como o removerDaVista.
    const temLimparTudo = items.length > 0 && !listaAtiva;
    // Slots da faixa do cabeçalho: as abas + "Limpar Tudo" (que só existe
    // quando há algo pra limpar — slot invisível vira parada morta do D-pad)
    const headerSlots = tabs.length + (temLimparTudo ? 1 : 0);

    const recarregarListas = () => setListas(listsService.list());

    // Ajustes de foco no RENDER (effect com setState e erro de lint aqui).
    // Dois casos reais achados na revisao:
    //  - o "Limpar Tudo" some quando a lista padrao esvazia, e o foco ficava
    //    parado num slot que nao existe mais: nenhuma tecla saia dali;
    //  - uma lista nomeada VAZIA deixava focusArea='items' sem card nenhum,
    //    e a tela inteira ficava sem realce.
    if (focusedTabIndex > headerSlots - 1) setFocusedTabIndex(Math.max(0, headerSlots - 1));
    if (!kidsEsperando && focusArea === 'items' && displayItems.length === 0) setFocusArea('tabs');

    useRolarAteOFocado(gradeRef, {
        naGrade: focusArea === 'items',
        indice: safeItemIndex,
        colunas: 6,
        chave: `${activeTab}-${displayItems.length}`,
    });

    // Abrir item: ambos os tipos abrem a ficha (o modal resolve episódios)
    const openItem = (item: WatchLaterItem) => {
        cancelarAbertura();
        if (item.type === 'series') marcarSerieVista(item.id);
        setModalItem(item);
    };

    // Play direto do card: filme toca na hora; série abre a ficha
    const playItem = async (item: WatchLaterItem) => {
        if (item.type === 'movie') {
            await abrirFilme(item);
        } else if (item.type === 'series') {
            openItem(item);
        }
    };

    // Sem fila, devolve o aviso — a ficha continua aberta e o mostra (T135)
    const playSeriesEpisode = async (item: WatchLaterItem, season?: number, episode?: number, ctx?: ContextoDoPlay) => {
        const { fila, aviso } = await montarFilaOuAviso(item.id, item.title, item.poster, season, episode, ctx?.info);
        if (ctx && !ctx.vale()) return null;
        if (!fila) return aviso;
        setSeriesQueue(fila);
        setModalItem(null);
        return null;
    };

    // Remove o item da VISTA atual: dentro de uma lista nomeada, 🔴 tira dali
    // — apagar da lista padrão seria destruir o que a pessoa não pediu
    const removerDaVista = (item: WatchLaterItem) => {
        if (listaAtiva) {
            listsService.toggleItem(listaAtiva.id, item);
            recarregarListas();
            setFocusedItemIndex(prev => Math.max(0, Math.min(prev, listaAtiva.itens.length - 2)));
            return;
        }
        removeItem(item);
    };

    // TV Navigation
    const handleNavigate = (direction: 'up' | 'down' | 'left' | 'right') => {
        // Esperando o filme abrir só o Voltar vale: ← abriria o menu lateral e,
        // quando o player surgisse, as setas mexeriam nos dois
        if (abrindoFilme) return;
        setAviso('');
        setExcluirArmado(null); // mover o foco cancela a confirmacao
        // Overlays são donos exclusivos das teclas enquanto estão na tela
        if (criandoLista) {
            if (direction === 'left') setSugestaoIndex(prev => Math.max(0, prev - 1));
            else if (direction === 'right') setSugestaoIndex(prev => Math.min(NOMES_SUGERIDOS.length - 1, prev + 1));
            return;
        }
        if (addAlvo) {
            if (direction === 'up') setAddIndex(prev => Math.max(0, prev - 1));
            else if (direction === 'down') setAddIndex(prev => Math.min(listas.length - 1, prev + 1));
            return;
        }
        setClearArmed(false); // sair da linha cancela a confirmação
        if (kidsEsperando) {
            if (direction === 'left') setFocusZone('sidebar');
            return;
        }
        if (items.length === 0 && listas.length === 0) {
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
        if (kidsEsperando || abrindoFilme) return;
        if (items.length === 0 && listas.length === 0) {
            onNavigate?.(emptyFocusIndex === 0 ? 'movies' : 'series');
            return;
        }

        if (criandoLista) {
            const criada = listsService.create(t(NOMES_SUGERIDOS[sugestaoIndex]));
            setCriandoLista(false);
            if (!criada) {
                setAviso(t('ml_max_lists'));
                return;
            }
            recarregarListas();
            setActiveTab(`list:${criada.id}`);
            setAviso(t('ml_list_created', { name: criada.nome }));
            return;
        }
        if (addAlvo) {
            const destino = listas[addIndex];
            if (destino) {
                const dentro = listsService.toggleItem(destino.id, addAlvo);
                recarregarListas();
                setAviso(dentro
                    ? t('ml_added_to', { name: destino.nome })
                    : t('ml_removed_from', { name: destino.nome }));
            }
            setAddAlvo(null);
            return;
        }

        if (focusArea === 'tabs') {
            if (focusedTabIndex >= tabs.length) {
                // Apagar tudo é irreversível: o primeiro OK arma, o segundo faz
                armarOuLimpar();
                return;
            }
            const aba = tabs[focusedTabIndex];
            if (aba === 'new') {
                setSugestaoIndex(0);
                setCriandoLista(true);
                return;
            }
            setActiveTab(aba);
        } else if (focusArea === 'items') {
            const item = displayItems[safeItemIndex];
            if (item) openItem(item);
        }
    };

    useTVNavigation({
        onNavigate: handleNavigate,
        onEnter: handleEnter,
        onBack: () => {
            if (abrindoFilme) { cancelarAbertura(); return; }
            // Voltar fecha primeiro o que está por cima
            if (criandoLista) { setCriandoLista(false); return; }
            if (addAlvo) { setAddAlvo(null); return; }
            // Sem isto a tecla nao fazia nada e o usuario ficava preso na
            // pagina. Voltar devolve o foco pra sidebar; de la vai pra Home.
            setFocusZone('sidebar');
        },
        onAction: (action) => {
            if (kidsEsperando || abrindoFilme || criandoLista || addAlvo) return;
            // 🔵 na aba de uma lista nomeada: exclui a lista (dois toques).
            // Sem isto, lista criada nunca mais saia — e uma lista criada por
            // engano ficava ocupando uma aba pra sempre.
            if (action === 'blue' && focusArea === 'tabs') {
                const aba = tabs[focusedTabIndex];
                if (!aba || !aba.startsWith('list:')) return;
                const id = aba.slice(5);
                const alvo = listas.find(lista => lista.id === id);
                if (!alvo) return;
                if (excluirArmado !== id) {
                    setExcluirArmado(id);
                    setAviso(t('ml_blue_armed', { name: alvo.nome }));
                    return;
                }
                listsService.remove(id);
                setExcluirArmado(null);
                recarregarListas();
                setActiveTab('all');
                setFocusedTabIndex(0);
                setAviso(t('ml_list_deleted', { name: alvo.nome }));
                return;
            }
            if (focusArea !== 'items') return;
            const item = displayItems[safeItemIndex];
            if (!item) return;
            // 🔴 remove o item em foco — mesma convenção do resto do app
            if (action === 'red') {
                removerDaVista(item);
            } else if (action === 'green') {
                // 🟢 assiste sem passar pela ficha (T035): o ▶ do card só
                // existia no hover, e controle remoto não tem hover. Filme toca
                // na hora; série abre a ficha pra escolher o episódio.
                void playItem(item);
            } else if (action === 'yellow') {
                // 🟡 adicionar a uma lista nomeada (item 30)
                if (listas.length === 0) {
                    setAviso(t('ml_create_first'));
                    return;
                }
                setAddIndex(0);
                setAddAlvo(item);
            }
        },
        enabled: focusZone === 'content' && !modalItem && !playingMovie && !seriesQueue,
    });

    // Perfil Kids: a lista é do perfil, mas pode ter ids de antes da migração de
    // escopo (de outro perfil). Só aparece o que o catálogo do Kids tem; sem
    // catálogo para conferir, nada.
    if (kidsEsperando) {
        return (
            <div className="mylist-page">
                <div className="mylist-backdrop" />
                <div className="empty-state">
                    <div className="empty-icon-container">
                        <div className="empty-icon">👶</div>
                        <div className="empty-icon-glow" />
                    </div>
                    <h2 className="empty-title">
                        {catalogoKids.estado === 'falhou' ? t('ml_kids_failed') : t('ml_kids_loading')}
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

    // Empty State — só quando NÃO há nada em lugar nenhum. Sem a segunda
    // condição, quem esvaziasse a lista padrão mas tivesse listas nomeadas
    // cheias veria "sua lista está vazia" e nunca mais alcançaria as listas.
    if (items.length === 0 && listas.length === 0) {
        return (
            <div className="mylist-page">
                <div className="mylist-backdrop" />
                <div className="empty-state">
                    <div className="empty-icon-container">
                        <div className="empty-icon">📑</div>
                        <div className="empty-icon-glow" />
                    </div>
                    <h2 className="empty-title">{t('ml_empty_title')}</h2>
                    <p className="empty-text">
                        {t('ml_empty_text_a')}<strong>{t('ml_empty_text_b')}</strong>{t('ml_empty_text_c')}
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
        <div className="mylist-page">
            <div className="mylist-backdrop" />

            {/* Header */}
            <header className="mylist-header">
                <div className="header-title">
                    <div className="title-icon">📑</div>
                    <div>
                        <h1>{t('ml_title')}</h1>
                        <p className="subtitle">
                            {listaAtiva
                                ? t('ml_in_list', { n: listaAtiva.itens.length, name: listaAtiva.nome })
                                : t(items.length === 1 ? 'ml_count_one' : 'ml_count', { n: items.length })}
                        </p>
                    </div>
                </div>
                {temLimparTudo && (
                    <button
                        className={`clear-btn ${noConteudo && focusArea === 'tabs' && focusedTabIndex >= tabs.length ? 'tv-focused' : ''} ${clearArmed ? 'armed' : ''}`}
                        onClick={armarOuLimpar}
                    >
                        <span>🗑️</span>
                        <span>{clearArmed ? t('fav_clear_armed') : t('fav_clear_all')}</span>
                    </button>
                )}
            </header>

            {/* Tabs */}
            <div className="tabs-container" ref={abasRef}>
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
                    <span>🎬 {t('common_movies')}</span>
                    <span className="tab-count">{movies.length}</span>
                </button>
                <button
                    className={`tab ${activeTab === 'series' ? 'active' : ''} ${noConteudo && focusArea === 'tabs' && focusedTabIndex === 2 ? 'tv-focused' : ''}`}
                    onClick={() => setActiveTab('series')}
                >
                    <span>🍿 {t('common_series')}</span>
                    <span className="tab-count">{series.length}</span>
                </button>

                {/* Listas nomeadas (item 30) */}
                {listas.map(lista => {
                    const aba = `list:${lista.id}`;
                    return (
                        <button
                            key={lista.id}
                            className={`tab ${activeTab === aba ? 'active' : ''} ${noConteudo && focusArea === 'tabs' && tabs[focusedTabIndex] === aba ? 'tv-focused' : ''}`}
                            onClick={() => setActiveTab(aba)}
                        >
                            <span>📌 {lista.nome}</span>
                            <span className="tab-count">{lista.itens.length}</span>
                        </button>
                    );
                })}
                {listas.length < MAX_LISTAS && (
                    <button
                        className={`tab ${noConteudo && focusArea === 'tabs' && tabs[focusedTabIndex] === 'new' ? 'tv-focused' : ''}`}
                        onClick={() => { setSugestaoIndex(0); setCriandoLista(true); }}
                    >
                        <span>＋ {t('ml_new_list')}</span>
                    </button>
                )}
            </div>

            {abrindoFilme
                ? <div className="mylist-aviso" role="status">{t('ml_opening', { name: abrindoFilme })}</div>
                : aviso && <div className="mylist-aviso">{aviso}</div>}

            {/* Criar lista: sugestões navegáveis por ←→. Sem digitação livre —
                o IME nativo do Tizen já rendeu quatro armadilhas neste repo. */}
            {criandoLista && (
                <div className="mylist-overlay">
                    <div className="mylist-overlay-painel">
                        <h2 className="mylist-overlay-titulo">{t('ml_new_list')}</h2>
                        <p className="mylist-overlay-dica">{t('ml_new_hint')}</p>
                        <div className="mylist-sugestoes">
                            {NOMES_SUGERIDOS.map((chave, index) => (
                                <button
                                    key={chave}
                                    className={`mylist-sugestao ${index === sugestaoIndex ? 'tv-focused' : ''}`}
                                    onClick={() => setSugestaoIndex(index)}
                                >
                                    {t(chave)}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* Adicionar a uma lista (🟡 no card) */}
            {addAlvo && (
                <div className="mylist-overlay">
                    <div className="mylist-overlay-painel">
                        <h2 className="mylist-overlay-titulo">{t('ml_add_title', { title: addAlvo.title })}</h2>
                        <p className="mylist-overlay-dica">{t('ml_add_hint')}</p>
                        <div className="mylist-destinos" ref={destinosRef}>
                            {listas.map((lista, index) => (
                                <button
                                    key={lista.id}
                                    className={`mylist-destino ${index === addIndex ? 'tv-focused' : ''}`}
                                    onClick={() => setAddIndex(index)}
                                >
                                    <span>
                                        {lista.itens.some(guardado =>
                                            guardado.id === addAlvo.id && guardado.type === addAlvo.type
                                        ) ? '☑' : '☐'}
                                        {' '}📌 {lista.nome}
                                    </span>
                                    <span className="tab-count">{lista.itens.length}</span>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* Cards Grid */}
            <div className="cards-grid" ref={gradeRef}>
                {displayItems.map((item, index) => (
                    <div
                        key={`${item.type}-${item.id}`}
                        className={`card ${removingId === item.id ? 'removing' : ''} ${noConteudo && focusArea === 'items' && safeItemIndex === index ? 'tv-focused' : ''}`}
                        style={{ animationDelay: `${Math.min(index * 0.03, 0.5)}s` }}
                        // O Guia de Voz lê o card em foco (os botões nunca recebem foco):
                        // sem o nome, falava os emojis do overlay junto do título
                        aria-label={t(item.type === 'movie' ? 'fav_card_movie' : 'fav_card_series', { nome: `${item.title}${item.year ? `, ${item.year}` : ''}` })}
                        onClick={() => openItem(item)}
                    >
                        {/* A capa só existe com o card perto da tela: `loading="lazy"`
                            não existe no Chromium 69 e uma lista nomeada aceita 200. */}
                        <PosterPreguicoso
                            className="card-poster"
                            src={capasQuebradas.has(`${item.type}-${item.id}`) ? null : item.poster}
                            alt={item.title}
                            raiz={raizDaRolagem}
                            onError={() => setCapasQuebradas(prev => new Set(prev).add(`${item.type}-${item.id}`))}
                        >
                            {(!item.poster || capasQuebradas.has(`${item.type}-${item.id}`)) && (
                                <div className="poster-placeholder">
                                    {item.type === 'movie' ? '🎬' : '🍿'}
                                </div>
                            )}
                            <div className="card-type">
                                {item.type === 'movie' ? '🎬' : '🍿'}
                            </div>
                            {/* Na TV o overlay aparece no card em foco (T035), e
                                os botões não recebem foco do D-pad: cada um leva
                                a cor da tecla que faz a mesma coisa. */}
                            <div className="card-overlay">
                                <button
                                    className="remove-btn"
                                    aria-label={t('ml_remove_aria', { title: item.title })}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        // O mesmo do 🔴 (T038): numa lista nomeada tira
                                        // DELA — o removeItem apagava da lista padrão,
                                        // que nem estava na tela
                                        removerDaVista(item);
                                    }}
                                >
                                    🗑️
                                    <span className="card-overlay-tecla" aria-hidden="true">🔴</span>
                                </button>
                                <button
                                    className="play-btn"
                                    aria-label={t('ml_play_aria', { title: item.title })}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        void playItem(item);
                                    }}
                                >
                                    ▶️
                                    <span className="card-overlay-tecla" aria-hidden="true">🟢</span>
                                </button>
                            </div>
                        </PosterPreguicoso>
                        <div className="card-info">
                            <h3 className="card-title">{item.title}</h3>
                            <div className="card-meta">
                                {item.year && <span>{item.year}</span>}
                                {item.rating && <span>⭐ {item.rating}</span>}
                            </div>
                        </div>
                    </div>
                ))}
            </div>

            {/* Footer Hints */}
            <div className="mylist-hints">
                <span>{t('hint_nav4')}</span>
                <span>{t('hint_ok_select')}</span>
                <span className="hint-red">{t('fav_hint_remove')}</span>
                <span className="hint-green">{t('ml_hint_watch')}</span>
                <span className="hint-yellow">{t('ml_hint_add')}</span>
                <span className="hint-blue">{t('ml_hint_delete')}</span>
                <span>{t('hint_back')}</span>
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
