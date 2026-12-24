// LiveTV Page - Matching NeoStream Desktop Style
// Paridade com o desktop: EPG (get_short_epg), zapping (CH±/dígitos/overlay),
// variantes de qualidade agrupadas, ⭐ favoritos, 🙈 ocultar, 📅 só-EPG,
// 🎲 aleatório e retomada do último canal.
// Color keys: 🔴 só-EPG · 🟢 aleatório · 🟡 favorito · 🔵 ocultar

import { useState, useEffect, useRef, useMemo, useCallback, type CSSProperties } from 'react';
import { api } from '../services/api';
import { storage } from '../services/storage';
import { epgService, type ChannelEpg, type EpgProgram } from '../services/epgService';
import { zapHistory, hiddenChannels, hiddenCategories, liveToggles } from '../services/liveExtras';
import { kidsFilter } from '../services/kidsFilter';
import { parentalService } from '../services/parentalService';
import { PinPrompt } from '../components/PinPrompt';
import { KidsSemCategoriaAviso } from '../components/KidsSemCategoriaAviso';
import { useWatchSession } from '../hooks/useWatchSession';
import { groupChannelVariants, qualityLabel, variantFailoverIndex, nextFailoverVariant } from '../services/channelVariants';
import type { LiveStream, Category } from '../types';
import { useTVNavigation } from '../hooks/useTVNavigation';
import { useJanelaDaGrade, type Fileiras } from '../hooks/useJanelaDaGrade';
import { useFocusZone } from '../contexts/FocusContext';
import { useTranslation } from '../hooks/useTranslation';
import { tt, type TranslationKey } from '../i18n';
import { CategoryMenu, type CategoryMenuHandle } from '../components/CategoryMenu';
import { ChannelAgendaOverlay } from '../components/ChannelAgendaOverlay';
import { EpgGrid } from '../components/EpgGrid';
import { FavoritesNowPanel, SportsPanel } from '../components/LivePanels';
import { RemindersPanel } from '../components/RemindersPanel';
import { quandoPorExtenso } from '../services/diaDoPrograma';
import { reminderService } from '../services/reminderService';
import { dentroDoArquivo } from '../services/janelaDeArquivo';
import { chaveDeCanal, favoriteOrder, isRadioChannel, isSportsCategory, umCanalPorChave, type SportsEvent } from '../services/liveDiscovery';
import { AnimatedSearchBar, type AnimatedSearchBarHandle } from '../components/AnimatedSearchBar';
import { VideoPlayer, type SleepTimer } from '../components/VideoPlayer';
import { COLUNAS_DA_GRADE } from './liveTvGrade';
import { TituloDaCategoria } from '../components/catalogo/TituloDaCategoria';
import { CardDeCanal } from '../components/catalogo/CardDeCanal';
import './LiveTV.css';
import { readCatalog, writeCatalog, dropCatalog, trimLive, trimCategory, type CachedLiveStream } from '../services/catalogCache';
import { ErrorScreen } from '../components/ErrorScreen';

/**
 * Fileiras da janela da grade de canais (T080). O card de canal é baixo
 * (logo de 48 px + respiro, ~86 px com o gap): a tela mostra ~12 fileiras,
 * não as ~4 da grade de pôsteres. Acima do foco fica mais que uma tela
 * inteira (descendo, o foco está no pé dela); de saída, idem; e o teto, 40
 * fileiras (240 cards), deixa uma tela inteira abaixo do foco quando se sobe.
 */
const FILEIRAS_DE_CANAL: Fileiras = { acima: 14, abaixo: 14, max: 40 };

// Ids de um grupo de variantes (FHD/HD/SD) pro histórico de zapping
const idsDoGrupo = (grupo: readonly LiveStream[] | undefined): number[] =>
    (grupo ?? []).map(variante => variante.stream_id);

function formatClock(ms: number): string {
    const d = new Date(ms);
    return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
}

type MotivoGradeVazia =
    | 'provedor' | 'semOcultos' | 'tudoOculto' | 'categoriasOcultas'
    | 'soEpg' | 'semFavoritos' | 'categoriaVazia' | 'busca';

/** Chaves [título, dica] da grade vazia por motivo — a dica aponta o que desfaz (T128). */
const TEXTO_GRADE_VAZIA: Record<MotivoGradeVazia, [TranslationKey, TranslationKey]> = {
    provedor: ['aovivo_vazia_provedor_t', 'aovivo_vazia_provedor_d'],
    semOcultos: ['aovivo_vazia_semocultos_t', 'aovivo_vazia_semocultos_d'],
    tudoOculto: ['aovivo_vazia_tudooculto_t', 'aovivo_vazia_tudooculto_d'],
    categoriasOcultas: ['aovivo_vazia_catoculta_t', 'aovivo_vazia_catoculta_d'],
    soEpg: ['aovivo_vazia_soepg_t', 'aovivo_vazia_soepg_d'],
    semFavoritos: ['aovivo_vazia_semfav_t', 'aovivo_vazia_semfav_d'],
    categoriaVazia: ['aovivo_vazia_catvazia_t', 'aovivo_vazia_catvazia_d'],
    busca: ['livetv_no_channels', 'livetv_try_search'],
};

/** Botões da barra do cabeçalho, na ordem do JSX (o foco anda por esta lista). */
type ItemDaBarra = 'variants' | 'onlyepg' | 'guide' | 'random' | 'hidden' | 'favpanel' | 'sports' | 'reminders';
type ItemDoCabecalho = 'search' | 'menu' | ItemDaBarra;

export function LiveTV() {
    const { focusZone, setFocusZone } = useFocusZone();
    const { t } = useTranslation();
    // Com o foco no menu lateral nada da tela fica aceso: só um anel vale
    const noConteudo = focusZone === 'content';
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [streams, setStreams] = useState<LiveStream[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [selectedCategory, setSelectedCategory] = useState<string>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedChannel, setSelectedChannel] = useState<LiveStream | null>(null);
    const [playingChannel, setPlayingChannel] = useState<LiveStream | null>(null);
    const [brokenImages, setBrokenImages] = useState<Set<number>>(new Set());
    const scrollContainerRef = useRef<HTMLDivElement>(null);

    // Filtros/toggles persistidos
    const [onlyWithEpg, setOnlyWithEpg] = useState(() => liveToggles.getOnlyWithEpg());
    const [groupVariantsOn, setGroupVariantsOn] = useState(() => liveToggles.getGroupVariants());
    const [hiddenIds, setHiddenIds] = useState<Set<number>>(() => hiddenChannels.get());
    const [showOnlyHidden, setShowOnlyHidden] = useState(false);
    // No Kids a ocultação é o controle parental do adulto: ocultar é livre, mas
    // mostrar de novo (canal, categoria ou a lista dos ocultos) pede o PIN.
    // Perfil adulto não muda em nada.
    const [kidsAtivo] = useState(() => kidsFilter.isKidsActive());
    const [pedindoPin, setPedindoPin] = useState<{ titulo: string; dica: string; seguir: () => void } | null>(null);
    const exigirPin = (titulo: string, dica: string, seguir: () => void) => {
        if (kidsAtivo && parentalService.isSet()) setPedindoPin({ titulo, dica, seguir });
        else seguir();
    };
    const [favTick, setFavTick] = useState(0);

    // EPG
    // Guia e DONO dele no mesmo estado: na troca A→B o dado velho de A não pode
    // alimentar a ficha nem o ⏮ Reiniciar de B (timeshift do trecho errado)
    const [previewEpgDoCanal, setPreviewEpgDoCanal] = useState<{ id: number; epg: ChannelEpg } | null>(null);
    const [playerEpg, setPlayerEpg] = useState<ChannelEpg | null>(null);
    // De QUAL canal é o playerEpg: no CH+ o guia de A ainda estava na barra do
    // player com o nome de B até a resposta chegar
    const [playerEpgFor, setPlayerEpgFor] = useState<number | null>(null);

    // Toast OSD da página (⭐/🙈/failover — R1 item 53)
    const [toast, setToast] = useState<string | null>(null);
    useEffect(() => {
        if (!toast) return;
        const timeout = setTimeout(() => setToast(null), 2500);
        return () => clearTimeout(timeout);
    }, [toast]);

    // Catch-up (itens 2/4/10): fila de programas do arquivo via timeshift
    const [archivePlayback, setArchivePlayback] = useState<{
        channel: LiveStream;
        programs: EpgProgram[];
        index: number;
        // Trecho pedido ao provedor, calculado UMA vez ao começar: no render ele
        // mudava a cada minuto e qualquer redesenho (um lembrete) recarregava o vídeo
        fromMs: number;
        durationMin: number;
    } | null>(null);
    const [showAgenda, setShowAgenda] = useState(false);
    // Guia multi-canal (item 1): canais nas linhas, tempo nas colunas
    const [showGuide, setShowGuide] = useState(false);

    // Categorias inteiras ocultas (item 16)
    const [hiddenCatIds, setHiddenCatIds] = useState<Set<string>>(() => hiddenCategories.get());

    // R4: painéis, lembretes e ordem manual dos favoritos
    const [showFavoritesPanel, setShowFavoritesPanel] = useState(false);
    const [showSportsPanel, setShowSportsPanel] = useState(false);
    // ⏰ Meus lembretes: o único lugar que mostra (e cancela) o que está marcado
    const [showRemindersPanel, setShowRemindersPanel] = useState(false);
    const [favOrderTick, setFavOrderTick] = useState(0);

    // Focus states for TV navigation
    // 'categories' = zona do header: índice 0 é a busca, 1 é o menu de categorias
    // 'preview' = botões da ficha do canal (Assistir/⭐/🙈/variantes)
    // 'categories' = header: 0 busca, 1 menu, 2+ botões da toolbar
    const [focusArea, setFocusArea] = useState<'categories' | 'channels' | 'preview'>('channels');
    // O foco do cabeçalho guarda o NOME do item, não a posição: a barra ganha e
    // perde botões (🙈, ⭐ Agora, ⚽ Jogos) e um índice cru passava a apontar
    // para outro botão. `indice` é só a posição de antes, para cair no vizinho
    // quando o item some (T017).
    // O efeito da grade vazia foi quem tirou o foco da grade (ver mais abaixo)
    const gradeTirouOFoco = useRef(false);
    const [focoDoCabecalho, setFocoDoCabecalho] = useState<{ nome: ItemDoCabecalho; indice: number }>({ nome: 'search', indice: 0 });
    const [focusedChannelIndex, setFocusedChannelIndex] = useState(0);
    /** Canal a focar quando a lista renderizada existir (ver o efeito abaixo). */
    const canalPraFocar = useRef<number | null>(null);
    // Foco da ficha pelo NOME do botão ('play', 'agenda', 'v:<stream_id>'), não
    // pela posição: o EPG chega depois e o botão Reiniciar entra no meio
    const [previewFocus, setPreviewFocus] = useState('play');
    /** focusArea lido dentro de efeitos que não podem reexecutar a cada tecla. */
    const focusAreaRef = useRef(focusArea);
    focusAreaRef.current = focusArea;
    /** Id do canal sob o anel agora: o fetch (efeito de deps vazias) não enxerga o foco. */
    const canalEmFoco = useRef<number | null>(null);
    /** A categoria acabou de ser escolhida no menu: o foco vai para a grade (T-39). */
    const focarGradeAoEscolher = useRef(false);
    const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
    const searchRef = useRef<AnimatedSearchBarHandle>(null);
    const categoryMenuRef = useRef<CategoryMenuHandle>(null);

    // Reset on filter change
    useEffect(() => {
        setSelectedChannel(null);
        // A Agenda só aparece com a ficha: sem fechá-la aqui o showAgenda ficava
        // true com a Agenda invisível e o D-pad da página ficava desligado
        setShowAgenda(false);
        setFocusedChannelIndex(0);
        setFocusArea(prev => (prev === 'preview' ? 'channels' : prev));
    }, [searchQuery, selectedCategory, onlyWithEpg, showOnlyHidden]);

    // Escolher categoria no menu leva o foco para a grade — mas só se houver
    // canal nela: com a lista vazia o anel sumiria da tela (item 39)
    const escolherCategoria = (id: string) => {
        // Categoria oculta no Kids: abrir é "mostrar de novo" e pede o PIN
        if (id !== selectedCategory && hiddenCategories.get().has(id)) {
            exigirPin(t('aovivo_pin_catoculta_t'), t('aovivo_pin_catoculta_d'), () => abrirCategoria(id));
            return;
        }
        abrirCategoria(id);
    };
    const abrirCategoria = (id: string) => {
        if (id !== selectedCategory) focarGradeAoEscolher.current = true;
        // A escolha da pessoa vale mais que a reancoragem pendente do fetch
        canalPraFocar.current = null;
        setSelectedCategory(id);
    };
    // Fetch data
    useEffect(() => {
        async function fetchData() {
            // A flag de "ligar e assistir" é consumida AQUI, antes de qualquer
            // await. Consumi-la só depois do fetch fazia duas coisas erradas:
            // se o fetch falhava ela sobrevivia e disparava autoplay numa
            // visita futura; e com o cache na tela o usuário já estava
            // navegando quando o player abria por cima dele.
            const wantsAutoplay = sessionStorage.getItem('neostream_autoplay_last') === '1';
            sessionStorage.removeItem('neostream_autoplay_last');
            const lastId = storage.getLastChannel();

            /**
             * Põe o FOCO no último canal assistido (e, só no boot, dá play).
             *
             * Não abre mais a ficha. O autoplay é consumido uma vez por sessão,
             * mas a pré-seleção não era: toda visita à TV ao vivo abria sozinha
             * a ficha do último canal — um painel grande, que empurra a grade
             * pra baixo, que ninguém pediu. E como Voltar com ficha aberta
             * significa "fechar a ficha", o primeiro Voltar de quem entrou na
             * página era comido por ela em vez de devolver o foco à barra
             * lateral. Quem quer a ficha aperta OK, que é o gesto que o rodapé
             * da própria página ensina.
             */
            const restoreLastChannel = (items: LiveStream[]) => {
                if (!lastId) return;
                const found = items.find(item => item.stream_id === lastId);
                if (!found) return;
                // No Kids o canal que o adulto ocultou não volta pelo "último canal"
                if (kidsFilter.isKidsActive()
                    && (hiddenChannels.get().has(found.stream_id) || hiddenCategories.get().has(found.category_id))) return;
                canalPraFocar.current = found.stream_id;
                if (wantsAutoplay) {
                    setPlayingChannel(found);
                    storage.setLastChannel(found.stream_id);
                    // Sem agrupar, FHD e HD são cards separados: o 🔴 tem de poder voltar a um deles
                    zapHistory.push(found.stream_id, liveToggles.getGroupVariants()
                        ? idsDoGrupo(variantFailoverIndex(items).get(String(found.stream_id))) : []);
                }
            };

            // Stale-while-revalidate (item 70): o catálogo de ontem entra na
            // tela imediatamente enquanto o de hoje ainda está vindo. Numa TV
            // isso é a diferença entre 4 s de "carregando" e nada.
            const cachedStreams = readCatalog<CachedLiveStream>('live');
            const cachedCategories = readCatalog<Category>('live-cats');
            let servedFromCache = false;
            if (cachedStreams && cachedCategories) {
                // O que veio do cache é PODADO: completa os campos que a
                // grade não usa mas o tipo exige, pra ninguém ler lixo
                const restored = cachedStreams.map(item => ({
                    ...item,
                    stream_type: 'live',
                    added: '',
                    custom_sid: '',
                    direct_source: '',
                    tv_archive_duration: 0,
                } satisfies LiveStream));
                const gatedCache = kidsFilter.apply(restored, cachedCategories);
                setStreams(gatedCache.items);
                setCategories(gatedCache.categories);
                setLoading(false);
                servedFromCache = true;
                // Restaura JUNTO com o cache: assim o player (se for o caso)
                // abre antes de o usuário começar a navegar, e não no meio
                restoreLastChannel(gatedCache.items);
            }

            try {
                if (!servedFromCache) setLoading(true);
                const [streamsData, categoriesData] = await Promise.all([
                    api.getLiveStreams(),
                    api.getLiveCategories()
                ]);
                // Os dois andam juntos: categorias guardadas sem os canais
                // correspondentes dariam um menu cheio de categorias vazias
                if (writeCatalog('live', streamsData, trimLive)) {
                    writeCatalog('live-cats', categoriesData, trimCategory);
                } else {
                    dropCatalog('live-cats');
                }
                // Gate do perfil Kids (remove categorias adultas e seus canais)
                const gated = kidsFilter.apply(streamsData, categoriesData);
                // A lista de hoje pode ter títulos novos no topo: o foco é um
                // número, e sem isto o anel passava para o canal que ocupa a
                // posição de antes (OK/🟡/🔵 agiam no canal errado). O efeito
                // do canalPraFocar acha o mesmo canal na lista nova (item 90)
                if (canalEmFoco.current !== null) canalPraFocar.current = canalEmFoco.current;
                setStreams(gated.items);
                setCategories(gated.categories);
                // Só restaura aqui se o cache não deu conta: repetir abriria o
                // player por cima de quem já está navegando
                if (!servedFromCache) restoreLastChannel(gated.items);
            } catch (err: unknown) {
                // Com o cache na tela, uma falha de rede não pode apagar o que
                // o usuário já está vendo — ele continua navegando o de ontem
                if (!servedFromCache) {
                    setError(err instanceof Error ? err.message : tt('livetv_error_load'));
                }
            } finally {
                setLoading(false);
            }
        }
        fetchData();
    }, []);

    // Canais favoritos (categoria virtual FAVORITES)
    const favoriteChannelIds = useMemo(() => {
        return new Set(
            storage.getFavorites()
                .filter(f => f.type === 'channel')
                .map(f => Number(f.id))
        );
        // favTick força recomputo após toggle
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [favTick]);

    // Cadeia de filtros (memoizada — lista pode ter milhares de canais) e,
    // quando ela zera, o motivo que a grade vazia mostra (T128)
    const { processedStreams, motivoVazio } = useMemo(() => {
        const query = searchQuery.toLowerCase();
        // Roda a cadeia anotando a etapa que zerou a lista (só uma pode: dali
        // em diante a lista já chega vazia)
        const filtrar = (modoOcultos: boolean, soEpg: boolean) => {
            let list = streams;
            let zerou = null as MotivoGradeVazia | null;
            const etapa = (motivo: MotivoGradeVazia, filtrada: LiveStream[]) => {
                if (list.length > 0 && filtrada.length === 0) zerou = motivo;
                list = filtrada;
            };

            if (modoOcultos) {
                etapa('semOcultos', list.filter(s => hiddenIds.has(s.stream_id)));
            } else if (hiddenIds.size > 0) {
                etapa('tudoOculto', list.filter(s => !hiddenIds.has(s.stream_id)));
            }

            // Categorias ocultas somem da visão geral; selecionar a própria
            // categoria no menu ainda mostra (caminho pra rever/desocultar)
            if (hiddenCatIds.size > 0 && (selectedCategory !== 'FAVORITES' || kidsAtivo) && !hiddenCatIds.has(selectedCategory)) {
                etapa('categoriasOcultas', list.filter(s => !hiddenCatIds.has(s.category_id)));
            }

            // O 📅 não anota: se a culpa é dele quem decide é a regra dos modos
            if (soEpg) {
                list = list.filter(s => !!s.epg_channel_id);
            }

            if (selectedCategory === 'FAVORITES') {
                etapa('semFavoritos', list.filter(s => favoriteChannelIds.has(s.stream_id)));
            } else if (selectedCategory !== 'all') {
                etapa('categoriaVazia', list.filter(s => s.category_id === selectedCategory));
            }

            if (query) {
                etapa('busca', list.filter(s => String(s.name ?? '').toLowerCase().includes(query)));
            }

            return { list, zerou };
        };

        const { list } = filtrar(showOnlyHidden, onlyWithEpg);
        // O 📅 e o 🙈 são MODOS que ficam ligados (o 📅 sobrevive ao desligar
        // a TV): se desligar um deles traz canal de volta, a culpa é dele — não
        // dos favoritos, da categoria ou da busca que a pessoa vê na tela.
        // Senão vale a etapa que zerou sem o 📅; nenhuma zerou = catálogo vazio
        let motivoVazio: MotivoGradeVazia | null = null;
        if (list.length === 0) {
            motivoVazio = onlyWithEpg && filtrar(showOnlyHidden, false).list.length > 0 ? 'soEpg'
                : showOnlyHidden && filtrar(false, onlyWithEpg).list.length > 0 ? 'semOcultos'
                : filtrar(showOnlyHidden, false).zerou ?? 'provedor';
        }
        return { processedStreams: list, motivoVazio };
    }, [streams, hiddenIds, hiddenCatIds, kidsAtivo, showOnlyHidden, onlyWithEpg, selectedCategory, favoriteChannelIds, searchQuery]);

    // Agrupamento de variantes FHD/HD/SD (port do desktop)
    const { groups: filteredStreams, variantsOf } = useMemo(() => {
        if (!groupVariantsOn) {
            return { groups: processedStreams, variantsOf: new Map<string, LiveStream[]>() };
        }
        return groupChannelVariants(processedStreams);
    }, [processedStreams, groupVariantsOn]);

    // Variantes pro FAILOVER: sobre o catálogo inteiro, independente do 🧬 e
    // dos filtros da grade (o agrupamento acima é só apresentação). Só
    // recalcula quando o catálogo muda, não a cada tecla da busca.
    const failoverVariantsOf = useMemo(() => variantFailoverIndex(streams), [streams]);

    // Canais favoritos na ORDEM MANUAL do usuário (item 17)
    const favoriteChannels = useMemo(() => {
        const list = streams.filter(s => favoriteChannelIds.has(s.stream_id)
            && !(kidsAtivo && (hiddenIds.has(s.stream_id) || hiddenCatIds.has(s.category_id))));
        return favoriteOrder.apply(list);
        // favOrderTick força recomputo depois de mover um canal
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [streams, favoriteChannelIds, favOrderTick, kidsAtivo, hiddenIds, hiddenCatIds]);

    // Canais de esporte pro painel "Jogos de hoje" (item 12)
    const sportsChannels = useMemo(() => {
        const sportsCategoryIds = new Set(
            categories
                .filter(c => isSportsCategory(c.category_name) && !hiddenCatIds.has(c.category_id))
                .map(c => c.category_id)
        );
        if (sportsCategoryIds.size === 0) return [];
        // Sem os ocultos e uma vez por canal: FHD/HD/SD do mesmo canal gastavam
        // o teto de consultas do painel e o mesmo jogo saía repetido
        const visiveis = streams.filter(s => sportsCategoryIds.has(s.category_id) && !hiddenIds.has(s.stream_id));
        return umCanalPorChave(groupChannelVariants(visiveis).groups);
    }, [streams, categories, hiddenIds, hiddenCatIds]);

    // Nome da categoria por id (detecção de rádio — item 13)
    const categoryNameById = useMemo(() => {
        const map = new Map<string, string>();
        for (const category of categories) map.set(category.category_id, category.category_name);
        return map;
    }, [categories]);

    // Variante tocando → representante do grupo (senão o CH± e o overlay
    // do player não acham o canal atual na lista agrupada)
    const representativeOf = useMemo(() => {
        const map = new Map<number, number>();
        for (const [repId, variants] of variantsOf) {
            for (const variant of variants) {
                map.set(variant.stream_id, Number(repId));
            }
        }
        return map;
    }, [variantsOf]);

    // Variantes que o agrupamento esconde: o número digitado no player também as acha
    const variantesDaLista = useMemo(
        () => [...variantsOf.values()].flat(),
        [variantsOf]
    );

    // O failover enxerga o catálogo inteiro e pode cair numa qualidade que a lista
    // filtrada não tem (a FHD está na categoria aberta, a HD em outra): sem achar
    // o canal na lista, o CH± partia do começo dela. Cai no irmão que está nela.
    const idNaLista = (canal: LiveStream): number => {
        const doGrupo = (id: number) => representativeOf.get(id) ?? id;
        const atual = doGrupo(canal.stream_id);
        if (filteredStreams.some(s => s.stream_id === atual)) return atual;
        const irmao = failoverVariantsOf.get(String(canal.stream_id))
            ?.find(v => filteredStreams.some(s => s.stream_id === doGrupo(v.stream_id)));
        return irmao ? doGrupo(irmao.stream_id) : atual;
    };
    const playerCurrentChannelId = playingChannel ? idNaLista(playingChannel) : undefined;

    // Canal ou categoria que o adulto ocultou. No Kids ele só volta pelo PIN: o
    // 🔴 do player e os lembretes não podem ser outra porta. Vale a exceção do
    // failover: com um canal oculto já tocando (aberto com PIN), nada se barra.
    const barradoNoKids = (canal: LiveStream) =>
        kidsAtivo
        && (hiddenIds.has(canal.stream_id) || hiddenCatIds.has(canal.category_id))
        && !(playingChannel && (hiddenIds.has(playingChannel.stream_id) || hiddenCatIds.has(playingChannel.category_id)));

    // Índice focado sempre dentro do range (a lista encolhe ao ocultar/
    // desfavoritar/agrupar sem passar pelo effect de reset)
    const safeChannelIndex = Math.min(focusedChannelIndex, Math.max(0, filteredStreams.length - 1));

    // Cards MONTADOS: a janela de fileiras de Filmes (T020), com as medidas da
    // grade de canais (T080). O `visibleCount` daqui ganhava 24 cards a cada
    // ↓ perto do fim (e 12 na rolagem do mouse) e nunca encolhia: segurar ↓
    // numa lista de milhares de canais montava todos. A janela também leva o
    // foco do "último canal" (canalPraFocar), que caía além da fatia inicial.
    const janela = useJanelaDaGrade({
        total: filteredStreams.length,
        foco: safeChannelIndex,
        colunas: COLUNAS_DA_GRADE,
        rolagemRef: scrollContainerRef,
        fileiras: FILEIRAS_DE_CANAL,
    });

    // O foco no último canal só pode ser posicionado sobre a lista RENDERIZADA:
    // `filteredStreams` já passou pelos filtros e pelo agrupamento de
    // variantes, então o índice na lista crua do fetch apontaria pra outro
    // canal. Uma vez só — depois disso o foco é de quem está com o controle.
    useEffect(() => {
        const alvo = canalPraFocar.current;
        if (alvo === null || filteredStreams.length === 0) return;
        canalPraFocar.current = null;
        const representante = representativeOf.get(alvo) ?? alvo;
        // No cabeçalho o ↓ sempre vai para o canal 0: mover o índice levaria a
        // janela da grade ao canal, com a grade fora de vista e sem quem role
        if (focusAreaRef.current === 'categories') return;
        const indice = filteredStreams.findIndex(stream => stream.stream_id === representante);
        if (indice >= 0) setFocusedChannelIndex(indice);
    }, [filteredStreams, representativeOf]);

    useEffect(() => {
        // No cabeçalho o ↓ sempre vai para o canal 0: reancorar ali só faria
        // a janela da grade pular para o fim da lista com a grade fora de vista
        canalEmFoco.current = focusArea === 'categories'
            ? null
            : filteredStreams[safeChannelIndex]?.stream_id ?? null;
    }, [filteredStreams, safeChannelIndex, focusArea]);

    // Sem nome (categorias de hoje vazias) não há título: ele começaria no separador
    const nomeDaCategoria = selectedCategory === 'all' ? ''
        : selectedCategory === 'FAVORITES' ? t('common_favorites')
        : categoryNameById.get(selectedCategory) ?? '';

    // A categoria aberta sumiu da lista de hoje (aberta pela lista guardada):
    // volta para Todos, em vez de uma grade vazia sem foco
    useEffect(() => {
        if (selectedCategory === 'all' || selectedCategory === 'FAVORITES') return;
        if (categories.length === 0 || categoryNameById.has(selectedCategory)) return;
        canalPraFocar.current = null;
        setSelectedCategory('all');
    }, [categories, categoryNameById, selectedCategory]);

    useEffect(() => {
        if (!focarGradeAoEscolher.current) return;
        focarGradeAoEscolher.current = false;
        if (filteredStreams.length > 0) setFocusArea('channels');
    }, [selectedCategory, filteredStreams.length]);

    // Grade que esvaziou com o foco nela (ocultou o único canal, ⭐ sem favoritos,
    // 🔴 só-EPG): não há card para o anel, e OK/↓ ficariam mudos. O foco vai
    // para o botão do menu de categorias, que sempre existe.
    useEffect(() => {
        if (loading || filteredStreams.length > 0 || focusArea !== 'channels') return;
        // Categoria que sumiu da lista de hoje: o efeito acima a troca por Todos
        // e o foco fica na grade que volta
        const categoriaSumiu = selectedCategory !== 'all' && selectedCategory !== 'FAVORITES'
            && categories.length > 0 && !categoryNameById.has(selectedCategory);
        if (categoriaSumiu) return;
        gradeTirouOFoco.current = true;
        setFocoDoCabecalho({ nome: 'menu', indice: 1 });
        setFocusArea('categories');
    }, [loading, filteredStreams.length, focusArea, selectedCategory, categories, categoryNameById]);

    // Foi o efeito acima que tirou o foco da grade, e a pessoa não mexeu desde
    // então (qualquer direção zera): quando a grade volta a ter canais (🔴 de
    // novo, busca limpa), o anel volta ao card em vez de ficar no menu.
    useEffect(() => {
        if (!gradeTirouOFoco.current || filteredStreams.length === 0) return;
        gradeTirouOFoco.current = false;
        if (focusArea === 'categories' && headerItems[headerIndex] === 'menu') setFocusArea('channels');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filteredStreams.length]);

    // Variantes de qualidade do canal selecionado (botões da ficha)
    // (a variante tocada vira o selectedChannel, mas o mapa só conhece o
    // representante do grupo)
    // Canal que a lista filtrada não conhece (a queda automática foi parar nele):
    // as qualidades vêm do catálogo inteiro, sem as ocultas
    // (canal ou categoria oculta fica de fora, como no failover, salvo se o
    // próprio canal da ficha for oculto)
    const selectedVariants = selectedChannel
        ? variantsOf.get(String(representativeOf.get(selectedChannel.stream_id) ?? selectedChannel.stream_id))
            || (groupVariantsOn && !filteredStreams.some(s => s.stream_id === (representativeOf.get(selectedChannel.stream_id) ?? selectedChannel.stream_id))
                ? failoverVariantsOf.get(String(selectedChannel.stream_id))?.filter(v =>
                    !(hiddenIds.has(v.stream_id) || hiddenCatIds.has(v.category_id))
                    || hiddenIds.has(selectedChannel.stream_id) || hiddenCatIds.has(selectedChannel.category_id)) ?? []
                : [])
        : [];

    // EPG válido só se pertence ao canal selecionado ATUAL (na troca A→B o
    // dado velho de A não pode alimentar a ficha nem o ⏮ Reiniciar de B)
    const activePreviewEpg = selectedChannel && previewEpgDoCanal?.id === selectedChannel.stream_id
        ? previewEpgDoCanal.epg
        : null;

    // Botões da toolbar na ordem do JSX — vira a extensão da zona do header
    // (sem isso, ⭐ Agora e ⚽ Jogos só abriam por mouse)
    const toolbarItems: ItemDaBarra[] = [
        'variants',
        'onlyepg',
        'guide',
        'random',
        // O botão 🙈 também precisa existir ENQUANTO o modo está ligado: era
        // ele que desligava o modo, e ao desocultar o último canal ele sumia,
        // deixando a grade vazia sem nenhuma tecla que resolvesse
        ...(hiddenIds.size > 0 || showOnlyHidden ? (['hidden'] as const) : []),
        ...(favoriteChannels.length > 0 ? (['favpanel'] as const) : []),
        ...(sportsChannels.length > 0 ? (['sports'] as const) : []),
        // Sempre presente e no FIM: a lista pode esvaziar com o painel aberto,
        // e um botão que some deixaria o índice focado apontando pro nada
        'reminders',
    ];
    // Zona do cabeçalho: busca, menu de categorias e depois a barra
    const headerItems: ItemDoCabecalho[] = ['search', 'menu', ...toolbarItems];
    const achadoNoCabecalho = headerItems.indexOf(focoDoCabecalho.nome);
    // Item que sumiu (o último favorito foi desfavoritado, o 🙈 zerou): o foco
    // cai no vizinho que ocupa o lugar dele, nunca fora da lista
    const headerIndex = achadoNoCabecalho >= 0
        ? achadoNoCabecalho
        : Math.min(focoDoCabecalho.indice, headerItems.length - 1);
    const focarCabecalho = (indice: number) => setFocoDoCabecalho({ nome: headerItems[indice], indice });
    const cabecalhoFocado = (item: ItemDoCabecalho) => noConteudo && focusArea === 'categories' && headerItems[headerIndex] === item;
    const itemDaBarraFocado = focusArea === 'categories' ? headerItems[headerIndex] : null;
    // Nome do botão focado, com o estado: os botões são só desenho e o title
    // é dica de mouse (item 38)
    const etiquetaDaBarra: Partial<Record<ItemDoCabecalho, string>> = {
        variants: t('aovivo_barra_variantes', { estado: t(groupVariantsOn ? 'aovivo_estado_on' : 'aovivo_estado_off') }),
        onlyepg: t('aovivo_barra_soepg', { estado: t(onlyWithEpg ? 'aovivo_estado_on' : 'aovivo_estado_off') }),
        guide: t('aovivo_barra_guia'),
        random: t('aovivo_barra_aleatorio'),
        hidden: showOnlyHidden ? t('aovivo_barra_voltar_lista') : t('livetv_tip_hidden'),
        favpanel: t('livetv_tip_favpanel'),
        sports: t('livetv_tip_sports'),
        reminders: t('livetv_tip_reminders'),
    };

    // Ações da ficha (ordem dos botões navegáveis por D-pad; variantes depois).
    // O foco vai pelo NOME do botão, então o guia que chega e acrescenta o
    // 'restart' no meio não desloca quem já estava focado. tv_archive vem como
    // número OU string dependendo do painel — coerção obrigatória.
    const canRestart = !!(selectedChannel && Number(selectedChannel.tv_archive) > 0 && activePreviewEpg?.now);
    const previewItems: Array<'play' | 'restart' | 'fav' | 'hide' | 'agenda'> = [
        'play',
        'fav',
        'hide',
        ...(canRestart ? (['restart'] as const) : []),
        'agenda',
    ];
    // Todos os botões navegáveis, na ordem do D-pad (ações, depois qualidades)
    const previewOrder = [...previewItems as string[], ...selectedVariants.map(v => `v:${v.stream_id}`)];
    // Botão que sumiu (variante, Reiniciar) devolve o foco ao Assistir
    const safePreviewFocus = previewOrder.includes(previewFocus) ? previewFocus : 'play';
    const previewFocused = (key: string) => noConteudo && focusArea === 'preview' && safePreviewFocus === key;
    // O botão focado sumiu: guarda o 'play' no estado, não só no cálculo. Se
    // ficasse 'restart' guardado, o foco pularia sozinho para ele quando o
    // botão voltasse (um guia que falhou e depois chegou)
    const focoSumiu = !previewOrder.includes(previewFocus);
    useEffect(() => {
        if (focoSumiu) setPreviewFocus('play');
    }, [focoSumiu]);

    // Sessão de uso do canal ao vivo (estatísticas)
    useWatchSession('live', playingChannel?.name || '');

    const playerAberto = !!playingChannel;

    // EPG da ficha do canal selecionado. Busca de novo ao fechar o player e a
    // cada 60 s: o guia tem cache e recalcula o AGORA sem rede, e a ficha
    // parada mostrava o programa de horas atrás (e o ⏮ Reiniciar abria ele)
    useEffect(() => {
        if (!selectedChannel) return;
        let cancelled = false;
        const id = selectedChannel.stream_id;
        const load = () => {
            epgService.getChannelEpg(id).then(epg => {
                if (cancelled) return;
                // Erro de rede devolve guia vazio: não apaga o programa que
                // ainda está no ar por causa de um tropeço. Só vale o guia
                // guardado se for DESTE canal (o estado traz o dono): o de outro
                // canal nunca pode ser carimbado como deste
                setPreviewEpgDoCanal(prev => prev?.id === id && !epg.now && prev.epg.now && prev.epg.now.end > Date.now()
                    ? prev
                    : { id, epg });
            });
        };
        load();
        const interval = setInterval(load, 60000);
        return () => {
            cancelled = true;
            clearInterval(interval);
        };
        // playerAberto: fechar o player renova a ficha
    }, [selectedChannel, playerAberto]);

    // EPG do canal tocando (mini-EPG do player, atualiza a cada 60s)
    useEffect(() => {
        if (!playingChannel) {
            setPlayerEpg(null);
            setPlayerEpgFor(null);
            return;
        }
        let cancelled = false;
        const load = () => {
            epgService.getChannelEpg(playingChannel.stream_id).then(epg => {
                if (cancelled) return;
                setPlayerEpg(epg);
                setPlayerEpgFor(playingChannel.stream_id);
            });
        };
        load();
        const interval = setInterval(load, 60000);
        return () => {
            cancelled = true;
            clearInterval(interval);
        };
    }, [playingChannel]);

    // Variantes que JÁ caíram na queda em curso. Só o failover acumula; toda
    // escolha do usuário (playChannel) zera — senão a FHD que caiu ontem
    // faria o failover de hoje desistir de cara.
    const failoverTriedRef = useRef<Set<string>>(new Set());

    // Troca o canal tocando (registra último canal + histórico de zapping)
    const startChannel = useCallback((stream: LiveStream, quedaAutomatica = false) => {
        setSelectedChannel(stream);
        setPlayingChannel(stream);
        storage.setLastChannel(stream.stream_id);
        // O 🔴 (canal anterior) não pode cair numa variante do canal que toca:
        // o histórico guarda a variante tocada e tira as demais do grupo
        // (inclusive a que acabou de cair, no failover). Sem agrupar, as qualidades
        // são cards separados e a troca é escolha da pessoa: o 🔴 pode voltar a elas.
        zapHistory.push(stream.stream_id, quedaAutomatica || groupVariantsOn
            ? idsDoGrupo(failoverVariantsOf.get(String(stream.stream_id))) : []);
    }, [failoverVariantsOf, groupVariantsOn]);

    // Reproduzir canal por escolha do usuário
    const playChannel = useCallback((stream: LiveStream) => {
        failoverTriedRef.current = new Set();
        startChannel(stream);
    }, [startChannel]);

    // Failover: stream morreu de vez → tenta outra variante do grupo, até
    // esgotar todas (não só a de índice seguinte)
    const handleStreamFailed = useCallback(() => {
        if (!playingChannel) return;
        const variants = failoverVariantsOf.get(String(playingChannel.stream_id));
        if (!variants) return;
        failoverTriedRef.current.add(String(playingChannel.stream_id));
        // Canal ou categoria oculta não volta pela porta dos fundos — a menos
        // que o próprio canal tocando seja oculto (o usuário foi rever o que
        // escondeu, e a grade dali também mostra os ocultos)
        const oculto = (channel: LiveStream) =>
            hiddenIds.has(channel.stream_id) || hiddenCatIds.has(channel.category_id);
        const tocandoOculto = oculto(playingChannel);
        const next = nextFailoverVariant(variants, playingChannel.stream_id, failoverTriedRef.current,
            v => !tocandoOculto && oculto(v));
        if (next) {
            setToast(tt('livetv_failover', { q: qualityLabel(next.name) }));
            startChannel(next, true);
        } else {
            setToast(tt('livetv_all_failed'));
        }
    }, [playingChannel, failoverVariantsOf, hiddenIds, hiddenCatIds, startChannel]);

    // Zapping vindo do player (CH±, dígitos, overlay)
    const handleSwitchChannel = useCallback((streamId: number) => {
        const found = streams.find(s => s.stream_id === streamId);
        if (found && !barradoNoKids(found)) playChannel(found);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [streams, playChannel, kidsAtivo, hiddenIds, hiddenCatIds, playingChannel]);

    // Ações dos atalhos coloridos
    const toggleChannelFavorite = useCallback((stream: LiveStream) => {
        const added = storage.toggleFavorite({
            id: String(stream.stream_id),
            type: 'channel',
            title: stream.name,
            poster: stream.stream_icon || undefined,
        });
        setFavTick(n => n + 1);
        setToast(added ? tt('livetv_fav_added', { name: stream.name }) : tt('livetv_fav_removed', { name: stream.name }));
    }, []);

    // Ids que a última ação de ocultar realmente escondeu (o Mostrar desfaz só isso)
    const ultimaOcultacaoRef = useRef<number[]>([]);

    const toggleChannelHidden = useCallback((stream: LiveStream) => {
        // Com o agrupamento ligado o card é o grupo todo: ocultar uma só
        // qualidade deixava o card lá, trocado pela HD, depois pela SD
        const ocultar = !hiddenChannels.get().has(stream.stream_id);
        // Ao MOSTRAR, o grupo já saiu da lista filtrada (todo oculto): o mapa da
        // grade não o conhece mais, e só uma qualidade voltaria. O índice do
        // catálogo inteiro acha o grupo sem depender do que está visível.
        // Ao ocultar também: em ⭐ Favoritos, na busca ou no 📅 a lista só tem parte
        // das qualidades, e ocultar só o que está visível deixava o canal em Todos.
        const qualidadesDoGrupo = (groupVariantsOn ? failoverVariantsOf.get(String(stream.stream_id)) : undefined)
            ?? variantsOf.get(String(representativeOf.get(stream.stream_id) ?? stream.stream_id))
            ?? [stream];
        // "Canal FHD H265" fica fora do grupo de "Canal FHD" e é outro card. No Kids,
        // ocultar um e deixar o outro seria não ter ocultado o canal.
        const chave = chaveDeCanal(stream.name);
        const grupo = kidsAtivo && groupVariantsOn
            ? Array.from(new Set([...qualidadesDoGrupo, ...streams.filter(s => chaveDeCanal(s.name) === chave)]))
            : qualidadesDoGrupo;
        // Mostrar devolve só o que a última ocultação deste grupo escondeu: quem já
        // tinha uma qualidade oculta antes (ex.: só a FHD ruim) não a vê voltar
        const idsDoGrupoAtual = new Set(grupo.map(v => v.stream_id));
        const registro = ultimaOcultacaoRef.current;
        const alvo = !ocultar && registro.length > 0 && registro.every(id => idsDoGrupoAtual.has(id))
            ? grupo.filter(v => registro.includes(v.stream_id))
            : grupo;
        let set = hiddenChannels.get();
        const mudadas: number[] = [];
        for (const variante of alvo) {
            if (hiddenChannels.get().has(variante.stream_id) !== ocultar) {
                set = hiddenChannels.toggle(variante.stream_id);
                mudadas.push(variante.stream_id);
            }
        }
        ultimaOcultacaoRef.current = ocultar ? mudadas : [];
        setHiddenIds(new Set(set));
        const varias = mudadas.length > 1;
        setToast(ocultar
            ? (varias ? tt('aovivo_oculto_qual', { name: stream.name, n: mudadas.length }) : tt('livetv_hidden', { name: stream.name }))
            : (varias ? tt('aovivo_visivel_qual', { name: stream.name, n: mudadas.length }) : tt('livetv_shown', { name: stream.name })));
    }, [variantsOf, representativeOf, failoverVariantsOf, groupVariantsOn, kidsAtivo, streams]);

    // Ocultar é livre; mostrar de novo no Kids com PIN pede o PIN
    const ocultarOuMostrar = (stream: LiveStream) => {
        if (hiddenChannels.get().has(stream.stream_id)) {
            exigirPin(t('aovivo_pin_canal_t'), t('aovivo_pin_canal_d'), () => toggleChannelHidden(stream));
        } else {
            toggleChannelHidden(stream);
            // No Kids o oculto aberto é a exceção do 🔴 e da ficha, que só vale para
            // quem entrou pelo PIN: a criança não pode ocultar o canal que está
            // vendo para ganhá-la. Ocultou, a ficha fecha.
            if (kidsAtivo) {
                setSelectedChannel(null);
                setShowAgenda(false);
                setFocusArea('channels');
            }
        }
    };
    const alternarOcultos = () => {
        if (showOnlyHidden) setShowOnlyHidden(false);
        else exigirPin(t('aovivo_pin_ocultos_t'), t('aovivo_pin_ocultos_d'), () => setShowOnlyHidden(true));
    };
    const alternarCategoriaOculta = (id: string) => {
        if (hiddenCategories.get().has(id)) {
            exigirPin(t('aovivo_pin_catmostrar_t'), t('aovivo_pin_catmostrar_d'),
                () => setHiddenCatIds(new Set(hiddenCategories.toggle(id))));
        } else {
            setHiddenCatIds(new Set(hiddenCategories.toggle(id)));
            // Mesma razão: a grade da categoria recém-oculta não pode ficar aberta
            if (kidsAtivo && id === selectedCategory) {
                canalPraFocar.current = null;
                setSelectedCategory('all');
            }
            // A ficha de um canal dessa categoria também fecha: com a categoria
            // oculta o canal da ficha passaria a contar como "oculto aberto" (a
            // exceção do ▶ Assistir e do 🔴, que é só de quem entrou pelo PIN)
            if (kidsAtivo && selectedChannel?.category_id === id) {
                setSelectedChannel(null);
                setShowAgenda(false);
            }
        }
    };

    // Tocar programas do arquivo como FILA (agenda ou reiniciar): no fim de
    // cada um, avança pro próximo — e ao alcançar o programa no ar, volta ao
    // vivo (item 10)
    // Programas de catch-up emendados sozinhos (item 51) — a contagem tem que
    // sobreviver ao remount do player, que troca de key a cada programa
    const archiveAutoAdvanceRef = useRef(0);

    // Timer de dormir: mora aqui porque o replay (um VideoPlayer por programa)
    // e o ao vivo para onde a fila volta são players diferentes. Limpa ao
    // fechar o player ou ao vencer
    const [sleepTimer, setSleepTimer] = useState<SleepTimer | null>(null);

    // Quantas emendas automáticas a fila já viu: o fim do vídeo soma 1 em
    // archiveAutoAdvanceRef antes de chamar advanceArchive; o ⏭ do controle não
    const archiveFimVistoRef = useRef(0);

    // Trecho do programa a pedir ao provedor: de `fromMs` até o fim dele — ou
    // até o agora, se ainda está no ar. Arredonda pra baixo: a emenda recomeça
    // exatamente onde este acaba, e o ceil perdia até 1 min a cada emenda. Programa
    // que JÁ acabou não tem emenda: arredonda pra cima e pede ele inteiro.
    const trechoDoPrograma = (program: EpgProgram, fromMs: number, nowMs: number) => ({
        fromMs,
        durationMin: Math.max(1, (program.end <= nowMs ? Math.ceil : Math.floor)((Math.min(program.end, nowMs) - fromMs) / 60000)),
    });

    const playArchive = (channel: LiveStream, programs: EpgProgram[], index: number) => {
        archiveAutoAdvanceRef.current = 0;
        archiveFimVistoRef.current = 0;
        setShowAgenda(false);
        setPlayingChannel(null);
        const program = programs[index];
        setArchivePlayback({ channel, programs, index, ...trechoDoPrograma(program, program.start, Date.now()) });
    };

    // Programa reproduzível na fila: passado e com arquivo (campo ausente
    // conta como reproduzível — o canal já passou pelo gate de tv_archive) e
    // ainda dentro da janela que o provedor guarda (T056: o ⏮ anterior não
    // pode cair num programa já apagado)
    const isArchivable = (channel: LiveStream, program: EpgProgram, nowMs: number) =>
        program.end <= nowMs && program.hasArchive !== false && dentroDoArquivo(program, channel, nowMs);

    const advanceArchive = () => {
        if (!archivePlayback) return;
        const nowMs = Date.now();
        // O vídeo acabou no fim do TRECHO pedido, que pode ser antes do fim do
        // programa (pediu só o já gravado, e o programa seguiu): continua o
        // MESMO programa de onde parou, em vez de pular o meio. Só o fim natural
        // do vídeo emenda assim — o ⏭ do controle quer o próximo programa.
        const fimNatural = archiveAutoAdvanceRef.current !== archiveFimVistoRef.current;
        archiveFimVistoRef.current = archiveAutoAdvanceRef.current;
        const atual = archivePlayback.programs[archivePlayback.index];
        if (fimNatural && atual) {
            const fimDoTrecho = archivePlayback.fromMs + archivePlayback.durationMin * 60000;
            // Limite conhecido: quem reinicia logo no começo recebe emendas do
            // tamanho do atraso (a distância até o agora não encolhe), com um
            // remount do player a cada uma. O limiar de 1 min é o do item; mudá-lo
            // é decisão do dono.
            if (Math.min(atual.end, nowMs) - fimDoTrecho >= 60000) {
                // Não é "outro episódio": não conta pro "Ainda está assistindo?"
                archiveAutoAdvanceRef.current = 0;
                archiveFimVistoRef.current = 0;
                setArchivePlayback({ ...archivePlayback, ...trechoDoPrograma(atual, fimDoTrecho, nowMs) });
                return;
            }
        }
        // Pula programas sem arquivo no meio da fila (senão a URL dá 404 e trava)
        let nextIndex = archivePlayback.index + 1;
        while (
            nextIndex < archivePlayback.programs.length &&
            archivePlayback.programs[nextIndex].end <= nowMs &&
            archivePlayback.programs[nextIndex].hasArchive === false
        ) {
            nextIndex++;
        }
        const next = archivePlayback.programs[nextIndex];
        // Sem próximo, próximo ainda no futuro, ou próximo é o programa NO AR
        // → volta pro canal ao vivo
        if (!next || next.start > nowMs || next.end > nowMs) {
            const channel = archivePlayback.channel;
            setArchivePlayback(null);
            playChannel(channel);
            return;
        }
        setArchivePlayback({ ...archivePlayback, index: nextIndex, ...trechoDoPrograma(next, next.start, nowMs) });
    };

    const previousArchiveIndex = (): number => {
        if (!archivePlayback) return -1;
        const nowMs = Date.now();
        for (let i = archivePlayback.index - 1; i >= 0; i--) {
            if (isArchivable(archivePlayback.channel, archivePlayback.programs[i], nowMs)) return i;
        }
        return -1;
    };

    const previousArchive = () => {
        const prevIndex = previousArchiveIndex();
        if (!archivePlayback || prevIndex < 0) return;
        const anterior = archivePlayback.programs[prevIndex];
        setArchivePlayback({ ...archivePlayback, index: prevIndex, ...trechoDoPrograma(anterior, anterior.start, Date.now()) });
    };

    // Reiniciar o programa atual via timeshift (só quando tv_archive > 0)
    const restartProgram = () => {
        if (!selectedChannel || !activePreviewEpg?.now) return;
        const programs = activePreviewEpg.programs.length > 0 ? activePreviewEpg.programs : [activePreviewEpg.now];
        const index = Math.max(0, programs.findIndex(p => p.start === activePreviewEpg.now?.start));
        playArchive(selectedChannel, programs, index);
    };

    // Lembrete de programa (item 3)
    const toggleReminder = useCallback((channel: LiveStream, program: { title: string; start: number }) => {
        const estado = reminderService.toggle({
            streamId: channel.stream_id,
            channelName: channel.name,
            programTitle: program.title,
            startMs: program.start,
        });
        // O dia vai na mensagem: a agenda tem vários dias e só o título não diz qual
        const quando = quandoPorExtenso(program.start, Date.now());
        setToast(estado === 'criado'
            ? tt('aovivo_lembrete_criado', { title: program.title, when: quando })
            : estado === 'cheio'
                ? tt('aovivo_memoria_cheia')
                : tt('aovivo_lembrete_removido', { title: program.title, when: quando }));
        return estado === 'criado';
    }, []);

    // Reordenar favoritos (item 17)
    const moveFavorite = useCallback((channel: LiveStream, direction: -1 | 1) => {
        const ids = favoriteChannels.map(c => c.stream_id);
        favoriteOrder.move(ids, channel.stream_id, direction);
        setFavOrderTick(n => n + 1);
    }, [favoriteChannels]);

    // Pause live via timeshift (item 8): só em canal com catch-up
    const handleRequestPauseLive = useCallback((pausedAtMs: number): string | null => {
        if (!playingChannel || Number(playingChannel.tv_archive) <= 0) return null;
        // pausedAtMs é Date.now() REAL — o offset de EPG só corrige horários
        // vindos do guia, nunca o relógio do aparelho
        return api.getTimeshiftUrl(playingChannel.stream_id, pausedAtMs, 180);
    }, [playingChannel]);

    const randomZap = useCallback(() => {
        const pool = filteredStreams.filter(s => s.stream_id !== playingChannel?.stream_id);
        if (pool.length === 0) return;
        const pick = pool[Math.floor(Math.random() * pool.length)];
        playChannel(pick);
    }, [filteredStreams, playingChannel, playChannel]);

    const toggleOnlyEpg = useCallback(() => {
        setOnlyWithEpg(prev => {
            liveToggles.setOnlyWithEpg(!prev);
            return !prev;
        });
    }, []);

    const toggleGroupVariants = useCallback(() => {
        setGroupVariantsOn(prev => {
            liveToggles.setGroupVariants(!prev);
            return !prev;
        });
    }, []);

    // TV Navigation
    const handleNavigate = (direction: 'up' | 'down' | 'left' | 'right') => {
        gradeTirouOFoco.current = false;
        if (focusArea === 'categories') {
            if (direction === 'left') {
                if (headerIndex === 0) {
                    setFocusZone('sidebar');
                } else {
                    focarCabecalho(headerIndex - 1);
                }
            } else if (direction === 'right') {
                focarCabecalho(Math.min(headerItems.length - 1, headerIndex + 1));
            } else if (direction === 'down') {
                setFocusArea('channels');
                setFocusedChannelIndex(0);
            }
        } else if (focusArea === 'preview') {
            const posicao = previewOrder.indexOf(safePreviewFocus);
            if (direction === 'left') {
                setPreviewFocus(previewOrder[Math.max(0, posicao - 1)]);
            } else if (direction === 'right') {
                setPreviewFocus(previewOrder[Math.min(previewOrder.length - 1, posicao + 1)]);
            } else if (direction === 'down' || direction === 'up') {
                setFocusArea('channels');
            }
        } else if (focusArea === 'channels') {
            const cols = COLUNAS_DA_GRADE;
            const totalChannels = filteredStreams.length;
            // ← e ↑ partem do MESMO número que o anel mostra: 🔵/🟡 tiram o
            // card focado da lista sem passar pelo reset, e o índice cru fica
            // além do fim — ← dava toques mortos ou fugia pra sidebar com o
            // anel no meio da linha, e ↑ subia pra outra coluna (T126).
            // ↓ e → já clampam em totalChannels - 1.
            const currentCol = safeChannelIndex % cols;

            if (direction === 'up') {
                if (safeChannelIndex < cols) {
                    setFocusArea('categories');
                } else {
                    setFocusedChannelIndex(safeChannelIndex - cols);
                }
            } else if (direction === 'down') {
                // A janela da grade segue o foco sozinha (useJanelaDaGrade)
                setFocusedChannelIndex(prev => Math.min(totalChannels - 1, prev + cols));
            } else if (direction === 'left') {
                if (currentCol === 0) {
                    setFocusZone('sidebar');
                } else {
                    setFocusedChannelIndex(safeChannelIndex - 1);
                }
            } else if (direction === 'right') {
                setFocusedChannelIndex(prev => Math.min(totalChannels - 1, prev + 1));
            }
        }
    };

    // CH+/CH− pulam 3 fileiras (uma página). A janela da grade segue o foco
    const paginar = (direction: 'up' | 'down') => {
        if (focusArea !== 'channels' || filteredStreams.length === 0) return;
        const passo = COLUNAS_DA_GRADE * 3;
        setFocusedChannelIndex(direction === 'up'
            ? Math.max(0, safeChannelIndex - passo)
            : Math.min(filteredStreams.length - 1, safeChannelIndex + passo));
    };

    // Scroll selected item into view securely
    useEffect(() => {
        if (focusArea === 'channels' || focusArea === 'preview') {
            const container = scrollContainerRef.current;
            // Na ficha nenhum card tem tv-focused: acha-se pelo índice na janela
            const focusedItem = (focusArea === 'channels'
                ? container?.querySelector('.channel-card.tv-focused')
                : container?.querySelectorAll('.channel-card')[safeChannelIndex - janela.inicio]) as HTMLElement | undefined;

            if (container && focusedItem) {
                const containerRect = container.getBoundingClientRect();
                const itemRect = focusedItem.getBoundingClientRect();

                // Keep some padding for smooth view
                if (itemRect.bottom > containerRect.bottom) {
                    container.scrollTop += (itemRect.bottom - containerRect.bottom) + 80;
                } else if (itemRect.top < containerRect.top) {
                    container.scrollTop -= (containerRect.top - itemRect.top) + 80;
                }
            }
        }
    // A janela fica fora das deps: a rolagem do mouse a move e não pode puxar a grade de volta ao foco
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focusedChannelIndex, focusArea]);

    const handleEnter = (fromInput?: boolean) => {
        // OK vindo de dentro do campo de busca já fechou o teclado; reabrir
        // aqui faria o IME do Tizen piscar sem parar
        if (fromInput) return;
        if (focusArea === 'categories') {
            const item = headerItems[headerIndex];
            if (item === 'search') {
                searchRef.current?.open();
            } else if (item === 'menu') {
                categoryMenuRef.current?.open();
            } else {
                if (item === 'variants') toggleGroupVariants();
                else if (item === 'onlyepg') toggleOnlyEpg();
                else if (item === 'guide') setShowGuide(true);
                else if (item === 'random') randomZap();
                else if (item === 'hidden') alternarOcultos();
                else if (item === 'favpanel') setShowFavoritesPanel(true);
                else if (item === 'sports') setShowSportsPanel(true);
                else if (item === 'reminders') setShowRemindersPanel(true);
            }
        } else if (focusArea === 'preview') {
            if (!selectedChannel) return;
            if (!safePreviewFocus.startsWith('v:')) {
                const action = safePreviewFocus;
                if (action === 'play') playChannel(selectedChannel);
                else if (action === 'restart') restartProgram();
                else if (action === 'fav') toggleChannelFavorite(selectedChannel);
                else if (action === 'hide') ocultarOuMostrar(selectedChannel);
                // Sem fallback destrutivo: item novo sem branch não pode ocultar canal
                else if (action === 'agenda') setShowAgenda(true);
            } else {
                const variant = selectedVariants.find(v => `v:${v.stream_id}` === safePreviewFocus);
                if (variant) playChannel(variant);
            }
        } else if (focusArea === 'channels') {
            const channel = filteredStreams[safeChannelIndex];
            if (channel) {
                // 1º OK abre a ficha com foco no "Assistir"; 2º OK dá play
                setSelectedChannel(channel);
                setFocusArea('preview');
                setPreviewFocus('play');
            }
        }
    };

    // Busca com texto: VOLTAR na grade limpa a busca antes de sair pra
    // sidebar (T043; o 🔵, que limpa em Filmes e Séries, aqui oculta o canal).
    // Só na grade: VOLTAR de dentro do campo fecha o teclado e chega aqui com
    // o foco no botão da lupa (pelo D-pad, ou pelo onInputFocus quando o campo
    // foi aberto pelo ponteiro) — o texto recém-digitado tem de ficar.
    // Grade vazia (busca sem resultado): o foco já saiu da grade para o menu, e
    // o VOLTAR ainda limpa; só na lupa (teclado aberto) ele não limpa.
    const voltarLimpaBusca = !selectedChannel && searchQuery !== ''
        && (focusArea === 'channels'
            || (filteredStreams.length === 0 && focusArea === 'categories' && headerItems[headerIndex] !== 'search'));

    const handleBack = () => {
        if (focusArea === 'preview' || selectedChannel) {
            setSelectedChannel(null);
            setFocusArea('channels');
            return;
        }
        if (voltarLimpaBusca) {
            searchRef.current?.clear();
            return;
        }
        // Na raiz da página, Voltar devolve o foco pra sidebar — sem isto a
        // tecla não fazia nada e o usuário ficava preso na grade de canais.
        setFocusZone('sidebar');
    };

    // Color keys: 🔴 só-EPG · 🟢 aleatório · 🟡 favorito · 🔵 ocultar
    const handleAction = (action: string) => {
        // Na carga o guia nem monta: abrir agora desligaria o hook da página
        // (sem Voltar) e subiria por cima do player do autoplay
        if (loading) return;
        if (action === 'guide') {
            setShowGuide(true);
        } else if (action === 'info') {
            // A agenda é da ficha: no preview o canal já está escolhido; na
            // grade a ficha abre com o foco no botão da Agenda. Na barra de
            // cima não há canal em foco: nada a abrir
            const channel = focusArea === 'preview' ? selectedChannel : focusArea === 'channels' ? filteredStreams[safeChannelIndex] : null;
            if (!channel) return;
            setSelectedChannel(channel);
            setFocusArea('preview');
            setPreviewFocus('agenda');
            setShowAgenda(true);
        } else if (action === 'red') {
            toggleOnlyEpg();
        } else if (action === 'green') {
            randomZap();
        } else if (action === 'yellow' || action === 'blue') {
            const channel = (focusArea === 'channels' && filteredStreams[safeChannelIndex]) || selectedChannel;
            if (channel) {
                if (action === 'yellow') toggleChannelFavorite(channel);
                else ocultarOuMostrar(channel);
            }
        }
    };

    useTVNavigation({
        onNavigate: handleNavigate,
        onPage: paginar,
        onEnter: handleEnter,
        onBack: handleBack,
        onAction: handleAction,
        enabled: focusZone === 'content' && !error && !playingChannel && !archivePlayback && !showAgenda && !showGuide && !categoryMenuOpen && !showFavoritesPanel && !showSportsPanel && !showRemindersPanel && !pedindoPin,
    });

    // Logo quebrado: cada `error` de <img> chega num evento separado, e um
    // setState por evento repintava a página inteira uma vez por logo. Os ids
    // se acumulam aqui e entram no estado de uma vez, numa janela fixa.
    // (Canal SEM logo nem monta <img>: o React 19 tira o src vazio e um <img>
    // sem src nunca dispara `error` — o card ficava sem o 📺 pra sempre.)
    const pendingBrokenRef = useRef<Set<number>>(new Set());
    const brokenFlushRef = useRef<number | null>(null);
    useEffect(() => () => {
        if (brokenFlushRef.current !== null) window.clearTimeout(brokenFlushRef.current);
    }, []);

    // Estável, para o card React.memo não re-renderizar à toa (T022)
    const handleImageError = useCallback((streamId: number) => {
        pendingBrokenRef.current.add(streamId);
        if (brokenFlushRef.current !== null) return;
        brokenFlushRef.current = window.setTimeout(() => {
            brokenFlushRef.current = null;
            const ids = pendingBrokenRef.current;
            pendingBrokenRef.current = new Set();
            setBrokenImages(prev => {
                const next = new Set(prev);
                ids.forEach(id => next.add(id));
                return next;
            });
        }, 100);
    }, []);

    const getLivePlaybackUrl = (stream: LiveStream) => {
        return stream.direct_source || api.getLiveStreamUrl(stream.stream_id);
    };

    // Loading State with Animation
    if (loading) {
        return (
            <div className="livetv-loading-container">
                <div className="livetv-bg-gradient" />
                <div className="livetv-bg-glow" />

                <div className="loading-icon-wrapper">
                    {[0, 1, 2].map(i => (
                        <div key={i} className="loading-ring" style={{ animationDelay: `${i * 0.5}s` }} />
                    ))}
                    <div className="loading-tv-icon">📺</div>
                </div>

                <div className="loading-text">
                    <span>{t('livetv_loading')}</span>
                    <div className="loading-dots">
                        {[0, 1, 2].map(i => (
                            <span key={i} className="loading-dot" style={{ animationDelay: `${i * 0.2}s` }} />
                        ))}
                    </div>
                </div>

                <div className="loading-skeleton-grid">
                    {[1, 2, 3, 4, 5, 6].map(i => (
                        <div key={i} className="livetv-skeleton-card">
                            <div className="skeleton-icon" />
                            <div className="skeleton-text">
                                <div className="skeleton-line skeleton-line-long" />
                                <div className="skeleton-line skeleton-line-short" />
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        );
    }

    // Error State
    if (error) {
        return (
            <ErrorScreen
                icon="📡"
                title={t('livetv_error_load')}
                message={error}
                className="livetv-error-container"
            />
        );
    }

    return (
        <div className="livetv-page">
            {/* Animated Background */}
            <div className="livetv-bg-gradient" />
            <div className="livetv-bg-glow" />

            {/* Animated Search Bar. onInputFocus: campo aberto pelo ponteiro/mouse,
                sem passar pelo D-pad — o foco da página vai pra lupa, senão o VOLTAR
                que fecha o teclado chegaria "na grade" e apagaria o texto (T043) */}
            <AnimatedSearchBar
                ref={searchRef}
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder={t('livetv_search_placeholder')}
                tvFocused={cabecalhoFocado('search')}
                onInputFocus={() => {
                    setFocusArea('categories');
                    setFocoDoCabecalho({ nome: 'search', indice: 0 });
                }}
            />

            {/* Category Menu (Hamburger Button) */}
            <CategoryMenu
                ref={categoryMenuRef}
                categories={categories}
                selectedCategory={selectedCategory}
                onSelectCategory={escolherCategoria}
                type="live"
                tvFocused={cabecalhoFocado('menu')}
                onOpenChange={setCategoryMenuOpen}
                extraCategories={[{ category_id: 'FAVORITES', category_name: t('livetv_fav_category'), parent_id: 0 }]}
                hiddenCategoryIds={hiddenCatIds}
                onToggleHideCategory={alternarCategoriaOculta}
                pausado={!!pedindoPin}
            />

            {/* Qual categoria está aberta: sem isto a grade filtrada não diz o que é */}
            <TituloDaCategoria nome={nomeDaCategoria} total={filteredStreams.length} singular={t('aovivo_unid_canal')} plural={t('aovivo_unid_canais')} />

            {/* Nome do botão da barra que está com o foco (item 38) */}
            {itemDaBarraFocado && etiquetaDaBarra[itemDaBarraFocado] && (
                <div className="livetv-toolbar-etiqueta">{etiquetaDaBarra[itemDaBarraFocado]}</div>
            )}

            {/* Toolbar de filtros */}
            <div className="livetv-toolbar">
                <button
                    className={`toolbar-btn ${groupVariantsOn ? 'active' : ''} ${cabecalhoFocado('variants') ? 'tv-focused' : ''}`}
                    onClick={toggleGroupVariants}
                    title={t('livetv_tip_variants')}
                >
                    🧬
                </button>
                <button
                    className={`toolbar-btn ${onlyWithEpg ? 'active' : ''} ${cabecalhoFocado('onlyepg') ? 'tv-focused' : ''}`}
                    onClick={toggleOnlyEpg}
                    title={t('livetv_tip_onlyepg')}
                >
                    📅
                </button>
                <button
                    className={`toolbar-btn ${cabecalhoFocado('guide') ? 'tv-focused' : ''}`}
                    onClick={() => setShowGuide(true)}
                    title={t('livetv_tip_guide')}
                >
                    {t('aovivo_guia_btn')}
                </button>
                <button
                    className={`toolbar-btn ${cabecalhoFocado('random') ? 'tv-focused' : ''}`}
                    onClick={randomZap}
                    title={t('livetv_tip_random')}
                >
                    🎲
                </button>
                {(hiddenIds.size > 0 || showOnlyHidden) && (
                    <button
                        className={`toolbar-btn ${showOnlyHidden ? 'active' : ''} ${cabecalhoFocado('hidden') ? 'tv-focused' : ''}`}
                        onClick={alternarOcultos}
                        title={t('livetv_tip_hidden')}
                    >
                        🙈 {hiddenIds.size}
                    </button>
                )}
                {favoriteChannels.length > 0 && (
                    <button
                        className={`toolbar-btn ${cabecalhoFocado('favpanel') ? 'tv-focused' : ''}`}
                        onClick={() => setShowFavoritesPanel(true)}
                        title={t('livetv_tip_favpanel')}
                    >
                        {t('livetv_now_btn')}
                    </button>
                )}
                {sportsChannels.length > 0 && (
                    <button
                        className={`toolbar-btn ${cabecalhoFocado('sports') ? 'tv-focused' : ''}`}
                        onClick={() => setShowSportsPanel(true)}
                        title={t('livetv_tip_sports')}
                    >
                        {t('livetv_sports_btn')}
                    </button>
                )}
                <button
                    className={`toolbar-btn ${cabecalhoFocado('reminders') ? 'tv-focused' : ''}`}
                    onClick={() => setShowRemindersPanel(true)}
                    title={t('livetv_tip_reminders')}
                >
                    {t('livetv_reminders_btn')}
                </button>
            </div>

            {/* Channel Preview (when selected) */}
            {selectedChannel && (
                <div className="channel-preview">
                    <div className="preview-header">
                        <h2 className="preview-title">{selectedChannel.name}</h2>
                        <button
                            className="preview-close"
                            aria-label={t('aovivo_fechar')}
                            onClick={() => {
                                setSelectedChannel(null);
                                setFocusArea('channels');
                            }}
                        >✕</button>
                    </div>
                    <div className="preview-content">
                        <div className="preview-video">
                            <div className="preview-placeholder">
                                {!selectedChannel.stream_icon || brokenImages.has(selectedChannel.stream_id) ? (
                                    <span className="placeholder-emoji">📺</span>
                                ) : (
                                    <img decoding="async"
                                        src={selectedChannel.stream_icon}
                                        alt={selectedChannel?.name || t('common_channel')}
                                        onError={() => handleImageError(selectedChannel.stream_id)}
                                    />
                                )}
                            </div>
                            <div className="live-badge">
                                <span className="live-dot" />
                                {/* O <span> não é decorativo: texto solto vira
                                    item flex ANÔNIMO, que nenhum seletor CSS
                                    alcança — e o fallback de gap some. */}
                                <span>{t('livetv_live_badge')}</span>
                            </div>
                        </div>
                        <div className="preview-details">
                            {/* EPG agora / a seguir */}
                            {activePreviewEpg?.now ? (
                                <div className="preview-epg">
                                    <div className="preview-epg-now">
                                        <span className="epg-label">{t('livetv_now')}</span>
                                        <span className="epg-title">{activePreviewEpg.now.title}</span>
                                        <span className="epg-time">
                                            {formatClock(activePreviewEpg.now.start)} – {formatClock(activePreviewEpg.now.end)}
                                        </span>
                                    </div>
                                    <div className="preview-epg-progress">
                                        <div
                                            className="preview-epg-progress-fill"
                                            style={{ width: `${epgService.progressPct(activePreviewEpg.now) ?? 0}%` }}
                                        />
                                    </div>
                                    {activePreviewEpg.next && (
                                        <div className="preview-epg-next">
                                            <span className="epg-label">{t('livetv_next')}</span>
                                            <span className="epg-title-next">{activePreviewEpg.next.title}</span>
                                            <span className="epg-time">{formatClock(activePreviewEpg.next.start)}</span>
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <div className="preview-epg preview-epg-empty">{t('livetv_no_epg')}</div>
                            )}

                            {/* Variantes de qualidade */}
                            {selectedVariants.length > 1 && (
                                <div className="preview-variants">
                                    {selectedVariants.map(variant => (
                                        <button
                                            key={variant.stream_id}
                                            className={`variant-btn ${previewFocused(`v:${variant.stream_id}`) ? 'tv-focused' : ''}`}
                                            onClick={() => playChannel(variant)}
                                        >
                                            {qualityLabel(variant.name)}
                                        </button>
                                    ))}
                                </div>
                            )}

                            <div className="preview-actions">
                                <button
                                    className={`play-button ${previewFocused('play') ? 'tv-focused' : ''}`}
                                    onClick={() => playChannel(selectedChannel)}
                                >
                                    {t('common_watch')}
                                </button>
                                <button
                                    className={`info-button ${favoriteChannelIds.has(selectedChannel.stream_id) ? 'active' : ''} ${previewFocused('fav') ? 'tv-focused' : ''}`}
                                    onClick={() => toggleChannelFavorite(selectedChannel)}
                                    title={t('livetv_tip_fav')}
                                >
                                    {favoriteChannelIds.has(selectedChannel.stream_id) ? t('livetv_fav_on') : t('livetv_fav_off')}
                                </button>
                                <button
                                    className={`info-button ${previewFocused('hide') ? 'tv-focused' : ''}`}
                                    onClick={() => ocultarOuMostrar(selectedChannel)}
                                    title={t('livetv_tip_hide')}
                                >
                                    🙈 {hiddenIds.has(selectedChannel.stream_id) ? t('livetv_show') : t('livetv_hide')}
                                </button>
                                {canRestart && (
                                    <button
                                        className={`info-button ${previewFocused('restart') ? 'tv-focused' : ''}`}
                                        onClick={restartProgram}
                                        title={t('livetv_tip_restart')}
                                    >
                                        {t('livetv_restart')}
                                    </button>
                                )}
                                <button
                                    className={`info-button ${previewFocused('agenda') ? 'tv-focused' : ''}`}
                                    onClick={() => setShowAgenda(true)}
                                    title={t('livetv_tip_agenda')}
                                >
                                    {t('livetv_agenda')}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Channels Grid - Horizontal Cards */}
            <div ref={scrollContainerRef} className="livetv-content">
                {filteredStreams.length === 0 ? (
                    <div className="no-results">
                        <div className="no-results-icon">📺</div>
                        {/* O texto vem do filtro que esvaziou a grade: "tente
                            buscar" pra quem não digitou nada fazia o 📅 ligado
                            parecer o provedor perdendo os canais (T128) */}
                        <KidsSemCategoriaAviso tipo="live">
                            <p>{t(TEXTO_GRADE_VAZIA[motivoVazio ?? 'busca'][0])}</p>
                            <span>{t(TEXTO_GRADE_VAZIA[motivoVazio ?? 'busca'][1])}</span>
                        </KidsSemCategoriaAviso>
                    </div>
                ) : (
                    <div className="channels-grid" ref={janela.gradeRef}
                         style={{ '--ns-colunas-grade': COLUNAS_DA_GRADE } as CSSProperties}>
                        {filteredStreams.slice(janela.inicio, janela.fim).map((stream, posicao) => {
                            // Índice na LISTA (o foco e o D-pad contam por ele), não na janela
                            const index = janela.inicio + posicao;
                            return (
                                <CardDeCanal
                                    key={stream.stream_id}
                                    stream={stream}
                                    indice={index}
                                    focado={noConteudo && focusArea === 'channels' && safeChannelIndex === index}
                                    selecionado={selectedChannel?.stream_id === stream.stream_id}
                                    favorito={favoriteChannelIds.has(stream.stream_id)}
                                    logoQuebrado={brokenImages.has(stream.stream_id)}
                                    raiz={scrollContainerRef}
                                    onAbrir={setSelectedChannel}
                                    onErroLogo={handleImageError}
                                />
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Footer Hints */}
            <div className="livetv-hints">
                <span>{t('hint_nav4')}</span>
                <span>{t('hint_ch_page')}</span>
                <span>{t('livetv_hint_ok')}</span>
                <span>{voltarLimpaBusca ? t('aovivo_limpar_busca') : t('hint_back')}</span>
                <span className="hint-red">{t('livetv_hint_red')}</span>
                <span className="hint-green">{t('livetv_hint_green')}</span>
                <span className="hint-yellow">{t('livetv_hint_yellow')}</span>
                <span className="hint-blue">{t('livetv_hint_blue')}</span>
            </div>

            {/* Agenda do dia do canal (itens 2+4) */}
            {showAgenda && selectedChannel && (
                <ChannelAgendaOverlay
                    channel={selectedChannel}
                    onClose={() => setShowAgenda(false)}
                    onPlay={() => {
                        setShowAgenda(false);
                        playChannel(selectedChannel);
                    }}
                    onPlayArchive={(programs, index) => {
                        if (selectedChannel) playArchive(selectedChannel, programs, index);
                    }}
                    onToggleReminder={(program) => {
                        if (!selectedChannel) return false;
                        return toggleReminder(selectedChannel, program);
                    }}
                    isReminded={(program) =>
                        !!selectedChannel && reminderService.has(selectedChannel.stream_id, program.start)}
                />
            )}

            {/* Catch-up: fila de programas do arquivo via timeshift (itens 4+10).
                program.start vai COMO ESTÁ: o ajuste de fuso do EPG corrige o
                guia (que o provedor errou) para o relógio REAL — o mesmo em que
                classify(), a fila, os lembretes e o pause-live (Date.now()) já
                trabalham, e o mesmo em que o arquivo foi gravado. Des-ofsetar
                aqui pedia o arquivo de OUTRA hora (#T125) */}
            {archivePlayback && (() => {
                const program = archivePlayback.programs[archivePlayback.index];
                if (!program) return null;
                // Programa NO AR: pede só o já gravado; o trecho (início e duração)
                // fica no estado, calculado ao começar — no render ele mudava
                // sozinho a cada minuto e recarregava o vídeo num redesenho
                return (
                    <VideoPlayer
                        key={`${archivePlayback.channel.stream_id}-${program.start}-${archivePlayback.fromMs}`}
                        autoAdvanceCountRef={archiveAutoAdvanceRef}
                        sleepTimer={sleepTimer}
                        onSleepTimerChange={setSleepTimer}
                        src={api.getTimeshiftUrl(archivePlayback.channel.stream_id, archivePlayback.fromMs, archivePlayback.durationMin)}
                        title={`⏮ ${program.title} — ${archivePlayback.channel.name}`}
                        logo={archivePlayback.channel.stream_icon || undefined}
                        autoPlay
                        // Mesma chave do ao vivo (T005): o arquivo é o sinal do
                        // MESMO canal — o pause-live já toca o timeshift com ela,
                        // e a fila devolve o usuário ao ao vivo. Com chave própria
                        // a proporção voltava ao original ao entrar no arquivo e
                        // de novo ao sair; sem chave, a cada programa da fila
                        contentKey={`live-${archivePlayback.channel.stream_id}`}
                        // A fila do arquivo sempre emenda: é ela que devolve o
                        // usuário ao AO VIVO quando alcança o programa no ar.
                        // Isso não pode depender da opção "emendar episódio".
                        // O "Ainda está assistindo?" segue valendo (TV esquecida
                        // ligada), com texto neutro.
                        autoAdvance
                        onNextEpisode={advanceArchive}
                        onPreviousEpisode={previousArchive}
                        canGoNext
                        canGoPrevious={previousArchiveIndex() >= 0}
                        onClose={() => { setArchivePlayback(null); setSleepTimer(null); }}
                    />
                );
            })()}

            {/* Guia de programação multi-canal (item 1) */}
            {showGuide && (
                <EpgGrid
                    channels={filteredStreams}
                    initialChannelId={selectedChannel
                        ? idNaLista(selectedChannel)
                        : filteredStreams[safeChannelIndex]?.stream_id}
                    onClose={() => setShowGuide(false)}
                    onPlay={(canal) => {
                        setShowGuide(false);
                        playChannel(canal);
                    }}
                    onPlayArchive={(canal, programas, index) => {
                        setShowGuide(false);
                        playArchive(canal, programas, index);
                    }}
                    onToggleReminder={(canal, programa) => toggleReminder(canal, programa)}
                    isReminded={(canal, programa) => reminderService.has(canal.stream_id, programa.start)}
                />
            )}

            {/* Agora nos favoritos (item 7) + reordenar (item 17) */}
            {showFavoritesPanel && (
                <FavoritesNowPanel
                    channels={favoriteChannels}
                    onClose={() => setShowFavoritesPanel(false)}
                    onPlay={(channel) => {
                        setShowFavoritesPanel(false);
                        playChannel(channel);
                    }}
                    onMove={moveFavorite}
                />
            )}

            {/* Jogos de hoje (item 12) */}
            {showSportsPanel && (
                <SportsPanel
                    channels={sportsChannels}
                    onClose={() => setShowSportsPanel(false)}
                    onPlay={(channel) => {
                        setShowSportsPanel(false);
                        playChannel(channel);
                    }}
                    onRemind={(event: SportsEvent) => toggleReminder(event.channel, event.program)}
                    isReminded={(event: SportsEvent) =>
                        reminderService.has(event.channel.stream_id, event.program.start)}
                />
            )}

            {/* ⏰ Meus lembretes: ver e cancelar o que está marcado */}
            {showRemindersPanel && (
                <RemindersPanel
                    resolveChannel={(streamId) => {
                        const canal = streams.find(s => s.stream_id === streamId);
                        return canal && !barradoNoKids(canal) ? canal : undefined;
                    }}
                    onClose={() => setShowRemindersPanel(false)}
                    onPlay={(channel) => {
                        setShowRemindersPanel(false);
                        playChannel(channel);
                    }}
                />
            )}

            {toast && <div className="livetv-toast">{toast}</div>}

            {pedindoPin && (
                <PinPrompt
                    title={pedindoPin.titulo}
                    hint={pedindoPin.dica}
                    parental
                    enabled={focusZone === 'content'}
                    onSubmit={async (pin) => {
                        if (!(await parentalService.verify(pin))) return false;
                        const { seguir } = pedindoPin;
                        setPedindoPin(null);
                        seguir();
                        return true;
                    }}
                    onCancel={() => setPedindoPin(null)}
                />
            )}

            {playingChannel && !archivePlayback && (
                <VideoPlayer
                    src={getLivePlaybackUrl(playingChannel)}
                    title={playingChannel.name}
                    poster={playingChannel.stream_icon}
                    isLive
                    autoPlay
                    contentType="live"
                    liveEpg={playerEpgFor === playingChannel.stream_id ? playerEpg : null}
                    channelList={filteredStreams}
                    variantesDaLista={variantesDaLista}
                    currentChannelId={playerCurrentChannelId}
                    onSwitchChannel={handleSwitchChannel}
                    contentKey={`live-${playingChannel.stream_id}`}
                    onStreamFailed={handleStreamFailed}
                    onRequestPauseLive={handleRequestPauseLive}
                    isRadio={isRadioChannel(playingChannel, categoryNameById.get(playingChannel.category_id))}
                    sleepTimer={sleepTimer}
                    onSleepTimerChange={setSleepTimer}
                    onClose={() => { setPlayingChannel(null); setSleepTimer(null); }}
                />
            )}
        </div>
    );
}
