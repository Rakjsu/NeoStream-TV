// ContentDetailModal.tsx - Premium modal matching original NeoStream app

import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { api, aoLimparCacheDeCatalogo } from '../services/api';
import { storage } from '../services/storage';
import { searchMovieByName, searchSeriesByName, fetchMovieDetails, fetchSeriesDetails, getImageUrl, formatGenres, type TMDBMovieDetails, type TMDBSeriesDetails, IMAGE_SIZE_FICHA, IMAGE_SIZE_FUNDO } from '../services/tmdb';
import { useTVNavigation } from '../hooks/useTVNavigation';
import { useFocusZone } from '../contexts/FocusContext';
import { useTranslation } from '../hooks/useTranslation';
import { fetchColecao } from '../services/tmdb';
import { indexarCatalogo, cruzarComCatalogo } from '../services/tmdbMatch';
import { abrirExterno, podeAbrirExterno } from '../services/tizenApp';
import { TrailerOverlay } from './TrailerOverlay';
import { ImagemPreguicosa } from './ImagemPreguicosa';
import { extrairChaveYoutube } from '../services/trailer';
import { progressService } from '../services/progressService';
import { DURACAO_DO_AVISO_DE_SERIE_MS, AVISO_SERIE_FALHOU, marcarSerieVista, type ContextoDoPlay } from '../services/seriesPlayback';
import type { Episode, SeriesInfo } from '../types';
import './ContentDetailModal.css';

interface ContentDetailModalProps {
    isOpen: boolean;
    onClose: () => void;
    contentId: string;
    contentType: 'series' | 'movie';
    contentData: {
        name: string;
        cover: string;
        rating?: string;
        plot?: string;
        genre?: string;
        cast?: string;
        director?: string;
        release_date?: string;
        container_extension?: string;
        /** minutos (episode_run_time do provedor) — item 28 */
        runtime?: string;
        /** id TMDB do provedor: evita match errado por nome — item 20 */
        tmdbId?: string;
        /**
         * URL de trailer que o PRÓPRIO provedor manda (item 18). O campo
         * existe no Xtream desde sempre e ninguém lia; usá-lo custa zero
         * requisição e funciona sem chave do TMDB.
         */
        youtubeTrailer?: string;
    };
    /**
     * Pode devolver uma Promise (T135): se ela resolver com TEXTO, não deu pra
     * tocar — a ficha continua aberta e mostra esse texto. Série cujo painel
     * não manda episódio, ou rede que caiu, não pode ser um OK que não faz nada.
     */
    onPlay: (season?: number, episode?: number, ctx?: ContextoDoPlay) => void | Promise<string | null | void>;
    /** Versões do mesmo título (DUB/LEG/4K) — item 21 */
    versions?: Array<{ id: string; label: string }>;
    onSelectVersion?: (versionId: string) => void;
    /**
     * Catálogo de filmes da tela, para cruzar com a saga do TMDB (item 29).
     * Junto com `onOpenRelated`, é o que decide se a fileira existe: quatro das
     * seis telas que abrem esta ficha não têm o catálogo em mãos, e uma fileira
     * focável que não abre nada é o defeito mais comum deste repositório.
     */
    catalogoFilmes?: ReadonlyArray<{
        stream_id: number | string;
        name: string;
        tmdb_id?: string | number;
        stream_icon?: string;
    }>;
    /** Abrir outro filme do catálogo (um da saga) */
    onOpenRelated?: (streamId: string) => void;
    /**
     * Dono das teclas? Sem a prop, vale a zona do App: o aviso de lembrete a
     * muda pra 'overlay' e a ficha para de ouvir (senão o OK em "Assistir
     * agora" agiria também no botão focado daqui). Dentro da Busca a zona já é
     * 'overlay' o tempo todo, então ali a Busca diz por esta prop.
     */
    enabled?: boolean;
}

function formatRuntime(minutes: number): string {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return hours > 0 ? `${hours}h ${rest}min` : `${rest}min`;
}

/** Hora em que o filme termina se começar agora (item 28). */
function endsAtLabel(minutes: number): string {
    const end = new Date(Date.now() + minutes * 60000);
    return `${end.getHours().toString().padStart(2, '0')}:${end.getMinutes().toString().padStart(2, '0')}`;
}

/**
 * Número do primeiro episódio da temporada (T133). Nem toda temporada começa
 * no E1: numeração corrida (T2 = E11..E20) prometia "Assistir T2 E1", um
 * episódio que não existe.
 */
function primeiroEpisodioDe(info: SeriesInfo | null, temporada: string | undefined): number {
    const lista = info && temporada ? info.episodes[temporada] : undefined;
    const n = lista && lista.length > 0 ? Number(lista[0].episode_num) : NaN;
    return isFinite(n) ? n : 1;
}

/**
 * Episódio que vem depois de `season`/`episode` na ordem do painel; no último
 * da temporada, o 1º da próxima que tenha episódio. null = não há próximo (ou
 * o ponto salvo não existe mais no painel).
 */
function episodioSeguinte(
    info: SeriesInfo | null, season: number, episode: number
): { season: number; episode: number } | null {
    const mapa = info?.episodes || {};
    const temporadas = Object.keys(mapa).sort((a, b) => Number(a) - Number(b));
    const lista = mapa[season] || [];
    const i = lista.findIndex(ep => Number(ep.episode_num) === episode);
    if (i < 0) return null;
    if (i < lista.length - 1) return { season, episode: Number(lista[i + 1].episode_num) };
    for (let k = temporadas.indexOf(String(season)) + 1; k > 0 && k < temporadas.length; k++) {
        const proxima = mapa[temporadas[k]];
        if (proxima && proxima.length > 0) {
            return { season: Number(temporadas[k]), episode: Number(proxima[0].episode_num) };
        }
    }
    return null;
}

/**
 * Onde a ficha abre num painel que respondeu: o ponto salvo (o SEGUINTE se
 * concluído), ou a primeira temporada regular. Especiais (T0) só abrem quando
 * não há temporada regular.
 */
function alvoDeAbertura(data: SeriesInfo | null, contentId: string): { season: number; episode: number } {
    const progresso = progressService.getSeries(String(contentId));
    const temporadas = Object.keys(data?.episodes || {});
    if (progresso && temporadas.includes(String(progresso.season))) {
        const alvo = progresso.completed
            ? episodioSeguinte(data, progresso.season, progresso.episode)
            : { season: progresso.season, episode: progresso.episode };
        if (alvo) return alvo;
    }
    const primeira = temporadas.find(t => Number(t) >= 1) || temporadas[0];
    return { season: primeira ? Number(primeira) : 1, episode: primeiroEpisodioDe(data, primeira) };
}

/** Onde o OK deve retomar quando a lista de episódios não veio (T40). */
function pontoSalvoDaSerie(contentId: string): { season: number; episode: number } | null {
    const p = progressService.getSeries(String(contentId));
    if (!p) return null;
    return p.completed && p.proximo ? p.proximo : { season: p.season, episode: p.episode };
}

/** Ano só quando o nome o traz entre parênteses ou colchetes: "1917" ou "Blade Runner 2049" não têm ano. */
function anoNoNome(nome: string): string | undefined {
    return /[[(]((?:19|20)\d{2})[\])]/.exec(nome)?.[1];
}

/** Dados que só o get_vod_info traz; cada painel manda um subconjunto, com nomes diferentes. */
interface VodExtra { plot?: string; cast?: string; genre?: string; runtime?: string; trailer?: string; tmdbId?: string }
const vodInfoEmMemoria = new Map<string, { quando: number; dados: VodExtra }>();
const VALIDADE_VOD_INFO_MS = 5 * 60 * 1000;
// A chave é só o id do filme: outro provedor reaproveita o mesmo id
aoLimparCacheDeCatalogo(() => vodInfoEmMemoria.clear());

/** Painel que manda texto como lista, objeto ou número não pode derrubar a ficha. */
function textoDe(v: unknown): string | undefined {
    return typeof v === 'string' && v.trim() ? v : undefined;
}

function lerVodExtra(resposta: unknown): VodExtra {
    // `info` pode vir como lista vazia quando o painel não tem nada do filme
    const info = (resposta as { info?: unknown } | null)?.info;
    if (!info || typeof info !== 'object' || Array.isArray(info)) return {};
    const campo = (...nomes: string[]): string | undefined => {
        for (const nome of nomes) {
            const v = (info as Record<string, unknown>)[nome];
            if (typeof v === 'string' && v.trim()) return v.trim();
            if (typeof v === 'number' && v > 0) return String(v);
        }
        return undefined;
    };
    let runtime: string | undefined;
    const segundos = Number(campo('duration_secs'));
    if (segundos > 0) runtime = String(Math.round(segundos / 60));
    else {
        const hms = /^(\d+):(\d{2})(?::\d{2})?$/.exec(campo('duration') || '');
        if (hms) runtime = String(Number(hms[1]) * 60 + Number(hms[2]));
    }
    return {
        plot: campo('plot', 'description'),
        cast: campo('cast', 'actors'),
        genre: campo('genre'),
        runtime,
        trailer: campo('youtube_trailer'),
        tmdbId: campo('tmdb_id', 'tmdb'),
    };
}

export function ContentDetailModal({
    isOpen,
    onClose,
    contentId,
    contentType,
    contentData,
    onPlay,
    versions,
    onSelectVersion,
    catalogoFilmes,
    onOpenRelated,
    enabled
}: ContentDetailModalProps) {
    const { t } = useTranslation();
    const { focusZone: zonaDoApp } = useFocusZone();
    const ouveTeclas = enabled ?? zonaDoApp !== 'overlay';
    const [seriesInfo, setSeriesInfo] = useState<SeriesInfo | null>(null);
    // Nascem no ponto SALVO, não em T1 E1: até o painel responder, o OK não
    // pode tocar o começo da série e gravar por cima de onde a pessoa estava
    const [selectedSeason, setSelectedSeason] = useState(
        () => (contentType === 'series' ? progressService.getSeries(String(contentId))?.season : undefined) ?? 1
    );
    const [selectedEpisode, setSelectedEpisode] = useState(
        () => (contentType === 'series' ? progressService.getSeries(String(contentId))?.episode : undefined) ?? 1
    );
    const [loading, setLoading] = useState(contentType === 'series');
    const [isClosing, setIsClosing] = useState(false);
    const [, setRefresh] = useState(0);
    const modalRef = useRef<HTMLDivElement>(null);
    // OK em Assistir de série à espera da fila de episódios (T44)
    const [abrindo, setAbrindo] = useState(false);

    // A ficha de outra série reaproveita este componente sem desmontar (Séries
    // não dá `key`): o estado da série ANTERIOR (temporada, episódio, lista)
    // ficava na tela até o painel responder. Ajuste durante o render, no mesmo
    // padrão do lastSrc do player.
    const [idDaFicha, setIdDaFicha] = useState(contentId);
    if (idDaFicha !== contentId) {
        setIdDaFicha(contentId);
        const salvo = contentType === 'series' ? progressService.getSeries(String(contentId)) : null;
        setSeriesInfo(null);
        setSelectedSeason(salvo?.season ?? 1);
        setSelectedEpisode(salvo?.episode ?? 1);
        setLoading(contentType === 'series');
        setAbrindo(false);
    }

    // T135: o motivo de o OK em Assistir não ter tocado (fila vazia, rede).
    // Antes o erro morria no console e a ficha ficava imóvel.
    const [avisoPlay, setAvisoPlay] = useState('');
    // Só o ÚLTIMO OK fala: a resposta atrasada de um OK anterior (rede lenta,
    // a pessoa apertou de novo e já está no player) não pode aparecer depois
    // numa ficha reaberta como se fosse a de agora.
    const ultimoPlayRef = useRef(0);
    // Fechar, trocar de título ou desmontar invalida o pedido em andamento: a
    // tela que faz o `await` confere `vale()` antes de abrir o player (T44)
    const invalidarPlay = useCallback(() => { ultimoPlayRef.current++; }, []);
    useEffect(() => invalidarPlay, [isOpen, contentId, invalidarPlay]);
    const pedirPlay = useCallback((season?: number, episode?: number, info: SeriesInfo | null = seriesInfo) => {
        const pedido = ++ultimoPlayRef.current;
        setAvisoPlay('');
        const retorno = onPlay(season, episode, { info, vale: () => pedido === ultimoPlayRef.current });
        // Filme devolve nada: só a série fica "Abrindo..." à espera da fila
        if (retorno) setAbrindo(true);
        void Promise.resolve(retorno).then(aviso => {
            if (pedido !== ultimoPlayRef.current) return;
            setAbrindo(false);
            if (aviso) setAvisoPlay(aviso);
        });
    }, [onPlay, seriesInfo]);
    // O aviso some sozinho — e o timer morre junto com ele ou com a ficha
    useEffect(() => {
        if (!avisoPlay) return;
        const timer = setTimeout(() => setAvisoPlay(''), DURACAO_DO_AVISO_DE_SERIE_MS);
        return () => clearTimeout(timer);
    }, [avisoPlay]);

    // TMDB data states.
    //
    // O dado guarda a IDENTIDADE de quem ele descreve. Antes era só o dado, e
    // isso bastava enquanto o contentId nunca trocava com a ficha aberta. A
    // fileira da saga (item 29) criou esse caminho: escolher outro filme troca
    // o conteúdo sem desmontar a ficha, e o pôster, a sinopse, o elenco e a
    // CHAVE DO TRAILER do filme anterior continuavam na tela durante todo o
    // fetch novo. Pior: `buildSavedItem` lê daqui, então dois toques em
    // "Assistir Depois" GRAVAVAM o pôster e a nota do filme errado sob o id do
    // novo. A guarda `cancelado` mata a resposta velha; ela não mata o estado.
    const chaveDoConteudo = `${contentType}:${contentId}`;
    const [tmdbState, setTmdbState] = useState<{
        chave: string;
        dados: TMDBMovieDetails | TMDBSeriesDetails | null;
    }>({ chave: '', dados: null });
    const tmdbData = tmdbState.chave === chaveDoConteudo ? tmdbState.dados : null;
    const [tmdbLoading, setTmdbLoading] = useState(false);

    // Focus management for TV navigation
    type FocusZone = 'play' | 'watchLater' | 'favorite' | 'close' | 'season' | 'episode' | 'version' | 'collection' | 'trailer' | 'overview';
    const [focusZone, setFocusZone] = useState<FocusZone>('play');
    const [seasonFocusIndex, setSeasonFocusIndex] = useState(0);
    const [episodeFocusIndex, setEpisodeFocusIndex] = useState(0);
    // A janela da lista tem ~180px: sem rolar, do 3º episódio em diante o
    // destaque saía da área visível e o usuário navegava às cegas
    const episodeListRef = useRef<HTMLDivElement>(null);
    // A ficha rola: `.modal-content` corta em 90% da altura da tela. Enquanto
    // ela tinha só sinopse + episódios os botões cabiam sempre; com elenco,
    // saga e sinopse por episódio eles passam a ficar ABAIXO da dobra — e o
    // foco ficava destacado num botão que não estava na tela, sem nada
    // indicando que era só rolar. Este ref é o que traz a linha de volta.
    const actionsRef = useRef<HTMLDivElement>(null);
    // Os botões ficam FORA da área que rola (miolo): a ficha abre no topo, com
    // nome e Assistir à vista. As zonas de cima/abaixo da dobra (Temporadas,
    // Versões) podem ficar fora da tela, e o efeito logo abaixo as traz de volta.
    const conteudoRef = useRef<HTMLDivElement>(null);
    const abasRef = useRef<HTMLDivElement>(null);
    const versoesRef = useRef<HTMLDivElement>(null);
    const zonaAnteriorRef = useRef<FocusZone>('play');
    useEffect(() => {
        const veioDaSinopse = zonaAnteriorRef.current === 'overview' || zonaAnteriorRef.current === 'close';
        zonaAnteriorRef.current = focusZone;
        if (focusZone === 'close') conteudoRef.current?.scrollTo?.(0, 0);
        // Sem zona focável abaixo do elenco, descer da sinopse é a única forma
        // de ver o fim da ficha (na abertura ela fica no topo)
        else if (focusZone === 'play' && veioDaSinopse) {
            const miolo = conteudoRef.current;
            miolo?.scrollTo?.(0, miolo.scrollHeight);
        } else if (focusZone === 'season') abasRef.current?.scrollIntoView({ block: 'center' });
        else if (focusZone === 'version') versoesRef.current?.scrollIntoView({ block: 'center' });
    }, [focusZone]);

    useEffect(() => {
        if (focusZone !== 'episode') return;
        const lista = episodeListRef.current;
        // Por CLASSE, não por índice de filho: qualquer coisa acrescentada
        // dentro da lista (cabeçalho, esqueleto de carregamento, um wrapper)
        // faria `children[i]` apontar pro elemento errado — e o sintoma seria
        // a lista rolando pro episódio errado, em silêncio.
        // Primeiro a lista inteira no meio da ficha: os botões fixos no rodapé
        // cobririam a ponta de baixo dela. Depois o episódio dentro da lista.
        lista?.scrollIntoView({ block: 'center' });
        const item = lista?.querySelectorAll('.episode-item')[episodeFocusIndex] as HTMLElement | undefined;
        item?.scrollIntoView({ block: 'nearest' });
    }, [focusZone, episodeFocusIndex]);

    const [versionFocusIndex, setVersionFocusIndex] = useState(0);
    const hasVersions = !!(versions && versions.length > 1 && onSelectVersion);

    // get_vod_info (T43): muitos painéis só mandam sinopse, elenco e duração
    // AQUI, não na listagem, e a ficha dizia "Sem descrição disponível". Só
    // pede quando falta dado, e guarda por 5 min (abrir/fechar a mesma ficha
    // não repete a requisição). O dado leva o id de quem descreve, como o TMDB.
    const [vodState, setVodState] = useState<{ id: string; dados: VodExtra }>({ id: '', dados: {} });
    const vodExtra = vodState.id === String(contentId) ? vodState.dados : null;
    const faltaDadoDoFilme = !contentData.plot || !contentData.cast || !contentData.genre || !contentData.runtime;
    useEffect(() => {
        if (!isOpen || contentType !== 'movie' || !faltaDadoDoFilme) return;
        const id = String(contentId);
        const guardado = vodInfoEmMemoria.get(id);
        if (guardado && Date.now() - guardado.quando < VALIDADE_VOD_INFO_MS) {
            setVodState({ id, dados: guardado.dados });
            return;
        }
        let cancelado = false;
        api.getVodInfo(Number(contentId))
            .then(resposta => {
                const dados = lerVodExtra(resposta);
                vodInfoEmMemoria.set(id, { quando: Date.now(), dados });
                if (!cancelado) setVodState({ id, dados });
            })
            .catch(() => { /* a ficha segue com o que a listagem trouxe */ });
        return () => { cancelado = true; };
    }, [isOpen, contentType, contentId, faltaDadoDoFilme]);

    // ---- Trailer (item 18) ----
    // A chave vem primeiro do PROVEDOR (custo zero) e só depois do TMDB, que
    // agora chega de graça no mesmo append_to_response da ficha.
    const [trailerAberto, setTrailerAberto] = useState(false);
    const trailerKey = useMemo(() => {
        const doProvedor = extrairChaveYoutube(contentData.youtubeTrailer || vodExtra?.trailer || '');
        return doProvedor || tmdbData?.trailerKey || '';
    }, [contentData.youtubeTrailer, vodExtra?.trailer, tmdbData]);

    // Na TV o botão só existe se a TV souber abrir um app externo — ver a nota
    // em services/tizenApp.abrirExterno. No navegador o embed sempre serve.
    const naTv = typeof __BUILD_TARGET__ === 'string' && __BUILD_TARGET__ === 'tizen';
    const hasTrailer = !!trailerKey && (!naTv || podeAbrirExterno());

    // ---- Elenco (item 34, versão reduzida) ----
    // Faixa VISÍVEL, sem foco próprio. Torná-la navegável exigiria uma
    // requisição /person/{id}/combined_credits por ator focado, um índice
    // sobre milhares de itens do catálogo, e só funcionaria nas duas telas que
    // passam o catálogo. Aqui o elenco é informação, como os selos de gênero.
    // Sem chave do TMDB cai no `cast` que o próprio provedor manda.
    const castDaSerie = typeof (seriesInfo?.info as { cast?: unknown } | undefined)?.cast === 'string'
        ? (seriesInfo?.info as { cast: string }).cast : '';
    const elenco = useMemo(() => {
        const doTmdb = tmdbData?.cast;
        if (doTmdb && doTmdb.length > 0) return doTmdb;
        const doProvedor = (contentData.cast || vodExtra?.cast || castDaSerie || '')
            .split(',')
            .map(nome => nome.trim())
            .filter(Boolean)
            .slice(0, 12);
        return doProvedor.map((nome, i) => ({
            id: -(i + 1), name: nome, character: '', profile_path: null,
        }));
    }, [tmdbData, contentData.cast, vodExtra?.cast, castDaSerie]);

    // Quantos CABEM na faixa. A ficha tem ~888px úteis ao lado do pôster e
    // cada card ocupa 104px: cabem oito. Mostrar doze deixaria quatro fora da
    // tela, e a faixa não é focável — atores que nenhuma tecla alcança.
    const elencoVisivel = useMemo(() => elenco.slice(0, 8), [elenco]);

    // ---- Saga / coleção (item 29) ----
    // Só os filmes da saga que o usuário TEM. Mostrar os que ele não tem seria
    // uma vitrine de coisas que não abrem.
    const [sagaState, setSagaState] = useState<{
        chave: string;
        nome: string;
        itens: Array<{ stream_id: number | string; name: string; stream_icon?: string }>;
    } | null>(null);
    // Mesma regra do tmdbData: a saga do filme ANTERIOR não pode ficar na tela
    const saga = sagaState?.chave === chaveDoConteudo ? sagaState : null;
    const [collectionFocusIndex, setCollectionFocusIndex] = useState(0);
    const collectionRowRef = useRef<HTMLDivElement>(null);
    // A MESMA expressão governa a zona de foco e o JSX. Predicado duplicado
    // que diverge = zona inalcançável, ou foco parado no vazio.
    const hasCollection = !!(saga && saga.itens.length > 0 && onOpenRelated);

    useEffect(() => {
        if (focusZone !== 'collection') return;
        collectionRowRef.current?.scrollIntoView({ block: 'center' });
        const item = collectionRowRef.current?.querySelectorAll('.saga-card')[collectionFocusIndex] as HTMLElement | undefined;
        item?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, [focusZone, collectionFocusIndex]);

    // ---- Sinopse (T115) ----
    // Recolhida em 4 linhas para a ficha caber; o OK na zona dela mostra o
    // texto inteiro. O corte é no PRÓPRIO parágrafo (line-clamp), não na
    // dobra: rolar a ficha nunca revelava o resto. A zona só existe quando o
    // texto NÃO cabe — uma parada do D-pad que não revela nada seria só um
    // degrau a mais até o Assistir.
    const [sinopseAberta, setSinopseAberta] = useState(false);
    // A MESMA expressão governa a zona de foco e o convite no JSX. Aberta
    // implica "tem mais": só se abre pela zona, e a medida não roda com ela
    // aberta (a caixa mostraria tudo e diria "cabe") — vale a última medida
    // recolhida.
    const [temMaisSinopse, setTemMaisSinopse] = useState(false);
    const sinopseRef = useRef<HTMLParagraphElement>(null);
    const sinopseZonaRef = useRef<HTMLDivElement>(null);

    // Mede ANTES da pintura: o convite "Ler sinopse inteira" não pisca. A
    // sinopse do TMDB chega depois da do provedor, por isso `tmdbData` e
    // `plot` estão nas dependências.
    useLayoutEffect(() => {
        if (!isOpen || sinopseAberta) return;
        const el = sinopseRef.current;
        setTemMaisSinopse(!!el && el.scrollHeight > el.clientHeight + 1);
    }, [isOpen, sinopseAberta, tmdbData, contentData.plot, vodExtra?.plot, seriesInfo]);

    // Com o foco nela: se o texto novo passou a caber, a zona some e o foco
    // não fica parado no vazio; senão a zona — e o texto que cresceu ao
    // abrir — entra na tela.
    useEffect(() => {
        if (focusZone !== 'overview') return;
        if (!temMaisSinopse) setFocusZone('play');
        else sinopseZonaRef.current?.scrollIntoView({ block: 'nearest' });
    }, [focusZone, temMaisSinopse, sinopseAberta]);

    // Reset do foco ao abrir E ao trocar de conteúdo. Só `[isOpen]` não
    // bastava: escolher outra versão do mesmo filme troca o contentId sem
    // fechar a ficha, e o foco continuava numa zona do conteúdo anterior.
    useEffect(() => {
        if (isOpen) {
            setFocusZone('play');
            setSeasonFocusIndex(0);
            setEpisodeFocusIndex(0);
            setVersionFocusIndex(0);
            setCollectionFocusIndex(0);
            // Outro conteúdo (versão, filme da saga) abre com a sinopse recolhida
            setSinopseAberta(false);
            // Séries não desmontam a ficha ao tocar: o .then do pedido de play
            // sai sem zerar quando a ficha fecha antes de a fila chegar
            setAbrindo(false);
        }
    }, [isOpen, contentId]);

    // Fetch series info
    useEffect(() => {
        if (!isOpen || contentType !== 'series') return;

        // Guarda de cancelamento: a resposta atrasada da série A não pode
        // cair na ficha da B nem reabrir a lista de uma ficha já fechada
        let cancelado = false;
        setLoading(true);
        api.getSeriesInfo(Number(contentId))
            .then(data => {
                if (cancelado) return;
                setSeriesInfo(data);
                // Sem a lista de séries na memória (vence em 5 min), é a ficha quem sabe o last_modified
                marcarSerieVista(contentId, data?.info?.last_modified);
                // Abrir sempre em T1E1 ignorava o progresso que já está salvo:
                // quem parou no E14 da T2 reencontrava "Assistir T1 E1"
                const progresso = progressService.getSeries(String(contentId));
                const temporadas = Object.keys(data?.episodes || {});
                // Episódio concluído (a partir de 90% já conta) abre no SEGUINTE;
                // série terminada que ganhou episódio novo também. Sem seguinte
                // no painel, cai na abertura padrão logo abaixo.
                const alvo = progresso && temporadas.includes(String(progresso.season))
                    ? (progresso.completed
                        ? episodioSeguinte(data, progresso.season, progresso.episode)
                        : { season: progresso.season, episode: progresso.episode })
                    : null;
                if (alvo) {
                    setSelectedSeason(alvo.season);
                    setSelectedEpisode(alvo.episode);
                    const lista = data?.episodes?.[alvo.season] || [];
                    const idx = lista.findIndex(ep => Number(ep.episode_num) === alvo.episode);
                    setEpisodeFocusIndex(idx >= 0 ? idx : 0);
                    const idxTemporada = temporadas.indexOf(String(alvo.season));
                    if (idxTemporada >= 0) setSeasonFocusIndex(idxTemporada);
                } else {
                    // Sem progresso, abre na PRIMEIRA temporada que o provedor
                    // mandou (T133). O 1 cravado quebrava série em exibição que
                    // só vem com "2" e "3": abas sem nenhuma ativa, lista vazia,
                    // "Assistir T1 E1" e o ↓ morto. Especiais (T0) só abrem
                    // quando não há temporada regular. `temporadas` já está na
                    // ordem das abas: chave numérica sai do Object.keys em
                    // ordem crescente (o ramo de cima conta com isso também).
                    const primeira = temporadas.find(t => Number(t) >= 1) || temporadas[0];
                    setSelectedSeason(primeira ? Number(primeira) : 1);
                    setSelectedEpisode(primeiroEpisodioDe(data, primeira));
                    setSeasonFocusIndex(primeira ? temporadas.indexOf(primeira) : 0);
                    setEpisodeFocusIndex(0);
                }
            })
            .catch(err => {
                if (cancelado) return;
                console.error('Error fetching series info:', err);
                setSeriesInfo(null);
            })
            .finally(() => { if (!cancelado) setLoading(false); });
        return () => { cancelado = true; };
    }, [isOpen, contentId, contentType]);

    // Fetch TMDB data
    useEffect(() => {
        if (!isOpen || !contentData.name) return;

        setTmdbLoading(true);
        // Guarda de corrida: trocar de versão dispara um fetch novo antes de o
        // anterior voltar. Sem isto, a resposta ATRASADA do filme antigo
        // sobrescrevia a do novo — pôster e sinopse do título errado na ficha.
        let cancelado = false;
        // Congelado na entrada: se o conteúdo trocar no meio, a resposta que
        // voltar é gravada sob a chave DELA e o render simplesmente a ignora
        const chave = chaveDoConteudo;
        const fetchTMDB = async () => {
            try {
                // Extract year from release_date if available
                // Sem data na listagem, o ano entre parênteses do nome ("Batman
                // (1989)") evita o 1º resultado de outro filme
                const anoDaListagem = contentData.release_date?.split('-')[0];
                const year = anoDaListagem || anoNoNome(contentData.name);
                // O ano do nome é só preferência: se o TMDB não tem aquele ano,
                // tenta de novo sem ele em vez de ficar sem ficha
                const buscaPorNome = async <T,>(buscar: (nome: string, ano?: string) => Promise<T | null>): Promise<T | null> =>
                    (await buscar(contentData.name, year)) || (year && !anoDaListagem ? await buscar(contentData.name) : null);

                // tmdb_id do provedor é match EXATO — busca por nome erra em
                // títulos genéricos/traduzidos (item 20)
                const tmdbDoProvedor = contentData.tmdbId || vodExtra?.tmdbId;
                const providerTmdbId = tmdbDoProvedor && Number(tmdbDoProvedor) > 0
                    ? String(tmdbDoProvedor)
                    : null;
                if (contentType === 'movie') {
                    const data = providerTmdbId
                        ? (await fetchMovieDetails(providerTmdbId)) || (await buscaPorNome(searchMovieByName))
                        : await buscaPorNome(searchMovieByName);
                    if (!cancelado) setTmdbState({ chave, dados: data });
                } else {
                    const data = providerTmdbId
                        ? (await fetchSeriesDetails(providerTmdbId)) || (await buscaPorNome(searchSeriesByName))
                        : await buscaPorNome(searchSeriesByName);
                    if (!cancelado) setTmdbState({ chave, dados: data });
                }
            } catch (err) {
                console.error('Error fetching TMDB data:', err);
                if (!cancelado) setTmdbState({ chave, dados: null });
            } finally {
                if (!cancelado) setTmdbLoading(false);
            }
        };

        fetchTMDB();
        return () => { cancelado = true; };
    }, [isOpen, contentData.name, contentData.release_date, contentData.tmdbId, vodExtra?.tmdbId, contentType, chaveDoConteudo]);

    // ---- Saga (item 29): +1 requisição, e SÓ para filme que pertence a uma ----
    const sagaId = contentType === 'movie'
        ? (tmdbData as TMDBMovieDetails | null)?.belongs_to_collection?.id
        : undefined;

    useEffect(() => {
        if (!isOpen || !sagaId || !catalogoFilmes || catalogoFilmes.length === 0 || !onOpenRelated) {
            setSagaState(null);
            return;
        }
        let cancelado = false;
        const chave = chaveDoConteudo;
        fetchColecao(sagaId)
            .then(colecao => {
                if (cancelado || !colecao) {
                    if (!cancelado) setSagaState(null);
                    return;
                }
                const itens = cruzarComCatalogo(
                    colecao.parts,
                    indexarCatalogo(catalogoFilmes),
                    contentId
                );
                // Uma saga com um filme só é o filme que já está na tela:
                // a fileira ficaria vazia e ainda roubaria um degrau do D-pad
                setSagaState(itens.length > 0 ? { chave, nome: colecao.name, itens } : null);
            })
            .catch(() => { if (!cancelado) setSagaState(null); });
        return () => { cancelado = true; };
    }, [isOpen, sagaId, catalogoFilmes, onOpenRelated, contentId, chaveDoConteudo]);

    // Close with animation
    const handleClose = useCallback(() => {
        // Voltar durante "Abrindo...": cancela, e a fila que chegar depois não abre player
        invalidarPlay();
        setAbrindo(false);
        setIsClosing(true);
        setTimeout(() => {
            setIsClosing(false);
            onClose();
        }, 250);
    }, [onClose, invalidarPlay]);

    // Close on escape key
    useEffect(() => {
        const handleEscape = (e: KeyboardEvent) => {
            if (e.key === 'Escape') handleClose();
        };
        if (isOpen) {
            window.addEventListener('keydown', handleEscape);
        }
        return () => window.removeEventListener('keydown', handleEscape);
    }, [isOpen, handleClose]);

    // Close when clicking outside
    const handleBackdropClick = (e: React.MouseEvent) => {
        if (e.target === modalRef.current) {
            handleClose();
        }
    };

    // Calculate navigation items
    const seasons = useMemo(
        () => seriesInfo?.episodes ? Object.keys(seriesInfo.episodes).sort((a, b) => Number(a) - Number(b)) : [],
        [seriesInfo]
    );
    const episodes = useMemo(
        () => seriesInfo?.episodes?.[selectedSeason] || [],
        [seriesInfo, selectedSeason]
    );

    // A lista só cresce quando há o que mostrar (item 36). Metade dos painéis
    // Xtream não manda nada por episódio: nesses, linhas altas e vazias seriam
    // uma piora — menos episódios na tela em troca de espaço em branco.
    const episodiosComDetalhe = useMemo(() => ({
        temSinopse: episodes.some(ep => (ep.info?.plot || '').trim().length > 0),
        temImagem: episodes.some(ep => !!ep.info?.movie_image),
    }), [episodes]);
    const listaRica = episodiosComDetalhe.temSinopse || episodiosComDetalhe.temImagem;

    useEffect(() => {
        if (focusZone !== 'play' && focusZone !== 'watchLater' && focusZone !== 'favorite'
            && focusZone !== 'trailer') return;
        actionsRef.current?.scrollIntoView({ block: 'nearest' });
        // As dependencias incluem o que CRESCE depois: elenco, saga e a lista
        // de episodios chegam por rede, segundos depois do foco ja estar nos
        // botoes. So `[focusZone]` rolava antes da ficha crescer, e o efeito
        // nunca mais rodava — o foco acabava num botao fora da tela.
    }, [focusZone, elencoVisivel.length, saga?.itens.length, episodes.length, listaRica]);


    // TV Navigation handlers
    const handleNavigate = useCallback((direction: 'up' | 'down' | 'left' | 'right') => {
        if (!isOpen) return;

        if (contentType === 'series') {
            // Series modal navigation
            if (focusZone === 'play') {
                if (direction === 'right') setFocusZone('watchLater');
                else if (direction === 'up' && seasons.length > 0) setFocusZone('season');
                else if (direction === 'up' && temMaisSinopse) setFocusZone('overview');
                else if (direction === 'down' && episodes.length > 0 && !loading) setFocusZone('episode');
            } else if (focusZone === 'watchLater') {
                if (direction === 'left') setFocusZone('play');
                else if (direction === 'right') setFocusZone('favorite');
                else if (direction === 'up') setFocusZone('close');
            } else if (focusZone === 'favorite') {
                if (direction === 'left') setFocusZone('watchLater');
                else if (direction === 'right' && hasTrailer) setFocusZone('trailer');
                else if (direction === 'up') setFocusZone('close');
            } else if (focusZone === 'trailer') {
                if (direction === 'left') setFocusZone('favorite');
                else if (direction === 'up') setFocusZone('close');
            } else if (focusZone === 'close') {
                if (direction === 'down') setFocusZone(temMaisSinopse ? 'overview' : 'play');
            } else if (focusZone === 'overview') {
                // Mesma ordem do DOM: X → sinopse → temporadas
                if (direction === 'up') setFocusZone('close');
                else if (direction === 'down') setFocusZone(seasons.length > 0 ? 'season' : 'play');
            } else if (focusZone === 'season') {
                if (direction === 'left') {
                    setSeasonFocusIndex(prev => Math.max(0, prev - 1));
                } else if (direction === 'right') {
                    setSeasonFocusIndex(prev => Math.min(seasons.length - 1, prev + 1));
                } else if (direction === 'down') {
                    setFocusZone('episode');
                } else if (direction === 'up') {
                    setFocusZone(temMaisSinopse ? 'overview' : 'play');
                }
            } else if (focusZone === 'episode') {
                if (direction === 'up') {
                    if (episodeFocusIndex === 0) {
                        setFocusZone('season');
                    } else {
                        setEpisodeFocusIndex(prev => Math.max(0, prev - 1));
                    }
                } else if (direction === 'down') {
                    if (episodeFocusIndex < episodes.length - 1) {
                        setEpisodeFocusIndex(prev => prev + 1);
                    } else {
                        setFocusZone('play');
                    }
                } else if (direction === 'left' || direction === 'right') {
                    // Sair da lista pelos lados: descer 24 episódios até o fim
                    // pra chegar no botão Assistir custava até 20 teclas
                    setFocusZone('play');
                }
            }
        } else {
            // Movie modal navigation. A cadeia vertical, de cima pra baixo,
            // é a MESMA ordem do DOM: close → sinopse → saga → versões → ações.
            // Toda aresta usa o mesmo predicado que o JSX usa pra renderizar.
            const acimaDaSaga: FocusZone = temMaisSinopse ? 'overview' : 'close';
            const acimaDasAcoes: FocusZone = hasVersions ? 'version'
                : hasCollection ? 'collection' : acimaDaSaga;
            const abaixoDaSinopse: FocusZone = hasCollection ? 'collection'
                : hasVersions ? 'version' : 'play';
            const abaixoDoClose: FocusZone = temMaisSinopse ? 'overview' : abaixoDaSinopse;

            if (focusZone === 'play') {
                if (direction === 'right') setFocusZone('watchLater');
                else if (direction === 'up') setFocusZone(acimaDasAcoes);
            } else if (focusZone === 'overview') {
                if (direction === 'up') setFocusZone('close');
                else if (direction === 'down') setFocusZone(abaixoDaSinopse);
            } else if (focusZone === 'collection') {
                if (direction === 'left') setCollectionFocusIndex(prev => Math.max(0, prev - 1));
                else if (direction === 'right') setCollectionFocusIndex(prev => Math.min((saga?.itens.length || 1) - 1, prev + 1));
                else if (direction === 'down') setFocusZone(hasVersions ? 'version' : 'play');
                else if (direction === 'up') setFocusZone(acimaDaSaga);
            } else if (focusZone === 'version') {
                if (direction === 'left') setVersionFocusIndex(prev => Math.max(0, prev - 1));
                else if (direction === 'right') setVersionFocusIndex(prev => Math.min((versions?.length || 1) - 1, prev + 1));
                else if (direction === 'down') setFocusZone('play');
                else if (direction === 'up') setFocusZone(hasCollection ? 'collection' : acimaDaSaga);
            } else if (focusZone === 'watchLater') {
                if (direction === 'left') setFocusZone('play');
                else if (direction === 'right') setFocusZone('favorite');
                else if (direction === 'up') setFocusZone('close');
            } else if (focusZone === 'favorite') {
                if (direction === 'left') setFocusZone('watchLater');
                else if (direction === 'right' && hasTrailer) setFocusZone('trailer');
                else if (direction === 'up') setFocusZone('close');
            } else if (focusZone === 'trailer') {
                if (direction === 'left') setFocusZone('favorite');
                else if (direction === 'up') setFocusZone('close');
            } else if (focusZone === 'close') {
                if (direction === 'down') setFocusZone(abaixoDoClose);
            }
        }
    }, [isOpen, focusZone, contentType, seasons.length, episodes.length, episodeFocusIndex,
        hasVersions, versions?.length, hasCollection, saga?.itens.length, hasTrailer, temMaisSinopse, loading]);

    // Item completo pra salvar em Favoritos/Minha Lista (com pôster e título —
    // a página de listas depende desses campos pra renderizar o card)
    const buildSavedItem = useCallback(() => ({
        id: contentId,
        type: contentType,
        title: contentData.name,
        poster: (tmdbData?.poster_path ? getImageUrl(tmdbData.poster_path, IMAGE_SIZE_FICHA) : contentData.cover) || undefined,
        rating: tmdbData?.vote_average ? tmdbData.vote_average.toFixed(1) : contentData.rating,
        year: contentData.release_date?.split('-')[0],
        container: contentData.container_extension,
    }), [contentId, contentType, contentData, tmdbData]);

    // O OK em Assistir. Série sem a lista de episódios ainda: espera (nunca
    // toca T1 E1 por cima do ponto salvo); se a lista falhou, tenta de novo
    // no ponto salvo, e o aviso do T135 explica se falhar outra vez.
    const tocar = useCallback(() => {
        if (contentType !== 'series') { pedirPlay(); return; }
        if (abrindo || loading) return;
        if (!seriesInfo) {
            // A lista falhou ao abrir: a ficha a busca de novo e calcula o alvo
            // com a mesma regra da abertura (sem isso, série sem progresso caía
            // num especial e episódio concluído tocava de novo)
            const pedido = ++ultimoPlayRef.current;
            setAvisoPlay('');
            setAbrindo(true);
            api.getSeriesInfo(Number(contentId))
                .then(data => {
                    if (pedido !== ultimoPlayRef.current) return;
                    const alvo = alvoDeAbertura(data, String(contentId));
                    setSeriesInfo(data);
                    setSelectedSeason(alvo.season);
                    setSelectedEpisode(alvo.episode);
                    setAbrindo(false);
                    pedirPlay(alvo.season, alvo.episode, data);
                })
                .catch(() => {
                    if (pedido !== ultimoPlayRef.current) return;
                    setAbrindo(false);
                    setAvisoPlay(AVISO_SERIE_FALHOU());
                });
            return;
        }
        pedirPlay(selectedSeason, selectedEpisode);
    }, [contentType, abrindo, loading, seriesInfo, contentId, pedirPlay, selectedSeason, selectedEpisode]);

    const handleEnter = useCallback(() => {
        if (!isOpen) return;

        if (focusZone === 'play') {
            tocar();
        } else if (focusZone === 'watchLater') {
            storage.toggleWatchLater(buildSavedItem());
            setRefresh(r => r + 1);
        } else if (focusZone === 'favorite') {
            storage.toggleFavorite(buildSavedItem());
            setRefresh(r => r + 1);
        } else if (focusZone === 'trailer') {
            if (!trailerKey) return;
            // Na TV, entrega a URL pro sistema e sai do caminho; no navegador,
            // abre o embed. Nunca um iframe na TV: ver services/tizenApp.
            if (naTv) {
                abrirExterno(`https://www.youtube.com/watch?v=${encodeURIComponent(trailerKey)}`);
            } else {
                setTrailerAberto(true);
            }
        } else if (focusZone === 'collection') {
            const filme = saga?.itens[collectionFocusIndex];
            if (filme && onOpenRelated) onOpenRelated(String(filme.stream_id));
        } else if (focusZone === 'version') {
            const version = versions?.[versionFocusIndex];
            if (version && onSelectVersion) onSelectVersion(version.id);
        } else if (focusZone === 'close') {
            handleClose();
        } else if (focusZone === 'overview') {
            setSinopseAberta(aberta => !aberta);
        } else if (focusZone === 'season') {
            setSelectedSeason(Number(seasons[seasonFocusIndex]));
            setSelectedEpisode(primeiroEpisodioDe(seriesInfo, seasons[seasonFocusIndex]));
            setEpisodeFocusIndex(0);
        } else if (focusZone === 'episode') {
            const ep = episodes[episodeFocusIndex];
            if (ep && !abrindo && !loading) {
                // OK no episódio TOCA. Antes só selecionava, e o usuário
                // ainda tinha que achar o botão Assistir lá embaixo.
                setSelectedEpisode(Number(ep.episode_num));
                pedirPlay(selectedSeason, Number(ep.episode_num));
            }
        }
    }, [isOpen, focusZone, tocar, abrindo, selectedSeason, buildSavedItem, seasons,
        seasonFocusIndex, episodes, episodeFocusIndex, pedirPlay, handleClose, versions,
        versionFocusIndex, onSelectVersion, saga, collectionFocusIndex, onOpenRelated,
        trailerKey, naTv, seriesInfo, loading]);

    const handleBack = useCallback(() => {
        handleClose();
    }, [handleClose]);

    // TV Navigation hook
    useTVNavigation({
        onNavigate: handleNavigate,
        onEnter: handleEnter,
        onBack: handleBack,
        // O overlay do trailer tem hook PRÓPRIO. O listener do useTVNavigation
        // é global no window: dois hooks ligados = uma tecla, duas ações — a
        // armadilha mais recorrente deste repositório.
        enabled: isOpen && !trailerAberto && ouveTeclas
    });

    // Helper function for episode titles
    const getEpisodeTitle = (ep: Episode): string => {
        const epNum = Number(ep.episode_num);
        const rawTitle = ep.title || '';

        const cleanTitle = rawTitle
            .replace(/^(.*?)[\s-–—]*S\d+[\s:.]*E\d+[\s:.–—]*/i, '')
            .replace(/\s*(?:\[|\()?S\d+[\s.-]*E\d+(?:\]|\))?\s*/gi, '')
            .replace(/Episode\s*\d+/gi, '')
            .replace(/^\d+\.?\s*/, '')
            .trim();

        const genericPatterns = [
            /^ep\s*\d+$/i,
            /^\d+$/,
            /^episode$/i
        ];
        const isValidTitle = cleanTitle.length > 0 && !genericPatterns.some(p => p.test(cleanTitle));

        return isValidTitle ? cleanTitle : t('cdm_episode_fallback', { n: epNum });
    };
    if (!isOpen) return null;

    // Duração/termina às (item 28) e classificação indicativa (item 35)
    // Série: a sinopse e o elenco do get_series_info valem quando a listagem veio vazia
    const infoDaSerie = contentType === 'series' && seriesInfo?.info && !Array.isArray(seriesInfo.info)
        ? seriesInfo.info : null;
    const salvo = storage.isInWatchLater(contentId, contentType);
    const favorito = storage.isFavorite(contentId, contentType);
    const runtimeMinutes = (() => {
        const fromTmdb = (tmdbData as { runtime?: number } | null)?.runtime;
        if (typeof fromTmdb === 'number' && fromTmdb > 0) return fromTmdb;
        const fromProvider = Number(contentData.runtime || vodExtra?.runtime || infoDaSerie?.episode_run_time);
        if (Number.isFinite(fromProvider) && fromProvider > 0) {
            // Alguns painéis mandam segundos em vez de minutos
            return fromProvider > 400 ? Math.round(fromProvider / 60) : Math.round(fromProvider);
        }
        return 0;
    })();
    const certification = (tmdbData as { certification?: string } | null)?.certification || null;

    // Use TMDB data if available, fallback to IPTV data
    const overview = tmdbData?.overview || contentData.plot || vodExtra?.plot
        || textoDe(infoDaSerie?.plot) || t('cdm_no_desc');
    const rating = tmdbData?.vote_average ? tmdbData.vote_average.toFixed(1) : contentData.rating;
    const genres = tmdbData?.genres ? formatGenres(tmdbData.genres)
        : (contentData.genre || vodExtra?.genre || textoDe(infoDaSerie?.genre));
    const backdropUrl = tmdbData?.backdrop_path ? getImageUrl(tmdbData.backdrop_path, IMAGE_SIZE_FUNDO) : null;
    const posterUrl = tmdbData?.poster_path ? getImageUrl(tmdbData.poster_path, IMAGE_SIZE_FICHA) : contentData.cover;

    return (
        <div
            ref={modalRef}
            className={`modal-backdrop ${isClosing ? 'closing' : ''}`}
            onClick={handleBackdropClick}
        >
            <div className={`modal-container ${isClosing ? 'closing' : ''}`}>
                {/* Close Button */}
                <button className={`modal-close-btn ${focusZone === 'close' ? 'focused' : ''}`} onClick={handleClose} aria-label={t('catalogo_fechar')}>
                    X
                </button>

                {/* Backdrop from TMDB */}
                {backdropUrl && (
                    <div
                        className="modal-backdrop-image"
                        style={{ backgroundImage: `url(${backdropUrl})` }}
                    />
                )}

                {/* Poster */}
                <div className="modal-poster">
                    <img decoding="async"
                        src={posterUrl || contentData.cover}
                        alt={contentData.name}
                        onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                    />
                    <div className="poster-gradient" />
                    {tmdbLoading && (
                        <div className="tmdb-loading-overlay">
                            <div className="tmdb-loading-spinner" />
                        </div>
                    )}
                </div>

                {/* Content */}
                <div className="modal-content">
                  {/* Só o miolo rola: os botões ficam fora dele, e assim o scrollIntoView
                      conta apenas a área livre (não considera visível o que está atrás deles) */}
                  <div className="modal-corpo" ref={conteudoRef}>
                    {/* Title */}
                    <h2 className="modal-title">{contentData.name}</h2>

                    {/* Meta Badges */}
                    <div className="modal-meta">
                        {rating && (
                            <span className="meta-badge rating-badge">
                                <span className="star">★</span>
                                <span>{rating}</span>
                            </span>
                        )}
                        <span className={`meta-badge ${contentType === 'series' ? 'type-badge-series' : 'type-badge-movie'}`}>
                            {contentType === 'series' ? t('type_series') : t('type_movie')}
                        </span>
                        {runtimeMinutes > 0 && (
                            <span className="meta-badge">
                                {formatRuntime(runtimeMinutes)}
                                {contentType === 'movie' && t('cdm_ends_at', { time: endsAtLabel(runtimeMinutes) })}
                            </span>
                        )}
                        {certification && (
                            <span className="meta-badge cert-badge">{certification}</span>
                        )}
                        {contentType === 'series' && seasons.length > 0 && (
                            <span className="meta-badge season-badge">
                                {seasons.length} {seasons.length > 1 ? t('cdm_seasons') : t('cdm_season')}
                            </span>
                        )}
                    </div>

                    {/* Genres */}
                    {genres && (
                        <div className="modal-genres">
                            {genres.split(',').map((genre: string, i: number) => (
                                <span key={i} className="genre-tag">{genre.trim()}</span>
                            ))}
                        </div>
                    )}

                    {/* Overview. Zona de foco própria (T115) só quando o texto
                        não cabe nas 4 linhas: OK alterna recolhida/inteira. */}
                    <div
                        ref={sinopseZonaRef}
                        className={`modal-overview-zona ${focusZone === 'overview' ? 'focused' : ''}`}
                        onClick={temMaisSinopse ? () => setSinopseAberta(aberta => !aberta) : undefined}
                    >
                        <p ref={sinopseRef} className={`modal-overview ${sinopseAberta ? 'aberta' : ''}`}>{overview}</p>
                        {temMaisSinopse && (
                            <span className="modal-overview-mais">
                                {sinopseAberta ? t('cdm_synopsis_less') : t('cdm_synopsis_more')}
                            </span>
                        )}
                    </div>

                    {/* Elenco (item 34). Não é focável de propósito — ver a
                        nota em `elenco`. Sem `<button>`, sem zona de D-pad. */}
                    {elencoVisivel.length > 0 && (
                        <div className="modal-cast">
                            <span className="modal-cast-label">{t('cdm_cast')}</span>
                            <div className="cast-row">
                                {elencoVisivel.map(pessoa => (
                                    <div className="cast-card" key={pessoa.id} title={pessoa.name}>
                                        <span className="cast-photo">
                                            {pessoa.profile_path && (
                                                <img
                                                    src={getImageUrl(pessoa.profile_path, 'w185') || ''}
                                                    alt=""
                                                    onError={(e) => {
                                                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                                                    }}
                                                />
                                            )}
                                        </span>
                                        <span className="cast-name">{pessoa.name}</span>
                                        {pessoa.character && (
                                            <span className="cast-character">{pessoa.character}</span>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Saga / coleção (item 29) — só os filmes que o usuário TEM.
                        A condição é a MESMA de `hasCollection`, que governa a
                        zona de foco: predicados que divergem deixam uma fileira
                        que o D-pad não alcança, ou o foco parado no vazio. */}
                    {hasCollection && saga && (
                        <div className="modal-saga">
                            <span className="modal-saga-label">
                                {t('catalogo_ficha_saga', { nome: saga.nome, n: saga.itens.length })}
                            </span>
                            <div className="saga-row" ref={collectionRowRef}>
                                {saga.itens.map((filme, index) => (
                                    <button
                                        key={filme.stream_id}
                                        className={`saga-card ${focusZone === 'collection' && collectionFocusIndex === index ? 'focused' : ''}`}
                                        onClick={() => onOpenRelated?.(String(filme.stream_id))}
                                        title={filme.name}
                                    >
                                        {/* Pôster só quando entra na janela da fileira (T031):
                                            `loading="lazy"` não existe no Chromium 69 */}
                                        <ImagemPreguicosa
                                            className="saga-poster"
                                            src={filme.stream_icon}
                                            raiz={collectionRowRef}
                                            margem="0px 240px"
                                        />
                                        <span className="saga-name">{filme.name}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Series: Season & Episode Selector */}
                    {contentType === 'series' && !loading && seasons.length > 0 && (
                        <>
                            {/* Season Tabs */}
                            <div className="season-tabs" ref={abasRef}>
                                {seasons.map((season, idx) => (
                                    <button
                                        key={season}
                                        className={`season-tab ${selectedSeason === Number(season) ? 'active' : ''} ${focusZone === 'season' && seasonFocusIndex === idx ? 'focused' : ''}`}
                                        onClick={() => {
                                            setSelectedSeason(Number(season));
                                            setSelectedEpisode(primeiroEpisodioDe(seriesInfo, season));
                                        }}
                                    >
                                        {t('catalogo_ficha_aba_temporada', { n: season })}
                                    </button>
                                ))}
                            </div>

                            {/* Episode List */}
                            <div
                                className={`episode-list ${listaRica ? 'rica' : ''}`}
                                ref={episodeListRef}
                            >
                                {episodes.map((ep, index: number) => {
                                    const epNum = Number(ep.episode_num);
                                    const isSelected = epNum === selectedEpisode;

                                    return (
                                        <div
                                            key={ep.id || index}
                                            className={`episode-item ${isSelected ? 'selected' : ''} ${focusZone === 'episode' && episodeFocusIndex === index ? 'focused' : ''}`}
                                            onClick={() => setSelectedEpisode(epNum)}
                                        >
                                            <span className="episode-number default">{epNum}</span>
                                            {episodiosComDetalhe.temImagem && (
                                                // Só a miniatura que entra na janela da lista é
                                                // pedida (T031). `loading="lazy"` é ignorado no
                                                // Chromium 69: eram 24 downloads com ~4 na tela.
                                                <ImagemPreguicosa
                                                    className="episode-thumb"
                                                    src={ep.info?.movie_image}
                                                    raiz={episodeListRef}
                                                    margem="120px 0px"
                                                />
                                            )}
                                            <span className="episode-text">
                                                <span className="episode-title">{getEpisodeTitle(ep)}</span>
                                                {episodiosComDetalhe.temSinopse && (
                                                    <span className="episode-plot">
                                                        {(ep.info?.plot || '').trim() || t('catalogo_ficha_sem_sinopse')}
                                                    </span>
                                                )}
                                            </span>
                                            {isSelected && (
                                                <span className="episode-play-indicator">▶</span>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </>
                    )}

                    {/* Loading for series info */}
                    {contentType === 'series' && loading && (
                        <div className="modal-loading">
                            <div className="loading-spinner" />
                            {t('catalogo_ficha_carregando_eps')}
                        </div>
                    )}

                    {/* Versões do mesmo título (item 21) */}
                    {versions && versions.length > 1 && onSelectVersion && (
                        <div className="modal-versions" ref={versoesRef}>
                            <span className="modal-versions-label">{t('cdm_versions')}</span>
                            {versions.map((version, index) => (
                                <button
                                    key={version.id}
                                    className={`version-btn ${version.id === contentId ? 'active' : ''} ${focusZone === 'version' && versionFocusIndex === index ? 'tv-focused' : ''}`}
                                    onClick={() => onSelectVersion(version.id)}
                                >
                                    {version.label}
                                </button>
                            ))}
                        </div>
                    )}

                  </div>

                    {/* Action Buttons */}
                    <div className="modal-actions" ref={actionsRef}>
                        {/* Play Button */}
                        <button
                            className={`action-btn play-btn ${focusZone === 'play' ? 'focused' : ''}`}
                            onClick={tocar}
                        >
                            <span className="icon" aria-hidden="true">▶</span>
                            {/* Rótulo em <span>: sem gap em flex (Chromium 69) o texto
                                solto colava no ícone. Antes da lista de episódios o
                                botão não promete T1 E1: o OK espera, ou retoma o salvo. */}
                            <span>
                                {abrindo ? t('catalogo_ficha_abrindo')
                                    : contentType !== 'series' ? t('cdm_watch_movie')
                                    : loading ? t('vp_loading')
                                    : !seriesInfo ? (pontoSalvoDaSerie(contentId) ? t('catalogo_ficha_continuar') : t('catalogo_ficha_assistir'))
                                    : t('cdm_watch_ep', { s: selectedSeason, e: selectedEpisode })}
                            </span>
                        </button>

                        {/* Watch Later Button */}
                        <button
                            className={`action-btn secondary-btn ${salvo ? 'active' : ''} ${focusZone === 'watchLater' ? 'focused' : ''}`}
                            onClick={() => {
                                storage.toggleWatchLater(buildSavedItem());
                                setRefresh(r => r + 1);
                            }}
                        >
                            <span className="icon" aria-hidden="true">{salvo ? '✓' : '+'}</span>
                            <span>{salvo ? t('cdm_saved') : t('cdm_watch_later')}</span>
                        </button>

                        {/* Favorite Button */}
                        <button
                            className={`action-btn favorite-btn ${favorito ? 'active' : ''} ${focusZone === 'favorite' ? 'focused' : ''}`}
                            onClick={() => {
                                storage.toggleFavorite(buildSavedItem());
                                setRefresh(r => r + 1);
                            }}
                            title={favorito ? t('cdm_fav_remove') : t('cdm_fav_add')}
                            aria-label={favorito ? t('cdm_fav_remove') : t('cdm_fav_add')}
                        >
                            {favorito ? '♥' : '♡'}
                        </button>

                        {/* Trailer (item 18). A MESMA expressão `hasTrailer`
                            governa este botão e a zona de foco: na TV ele só
                            existe quando o aparelho sabe abrir um app externo.
                            Texto VISÍVEL (T032): era um ▶ pelado com a etiqueta
                            num `title`, tooltip de mouse que a TV nunca mostra —
                            dois triângulos de play lado a lado. Ícone diferente
                            do play e, na TV, o aviso de que o OK sai do app
                            (quem abre é o sistema; não dá pra prometer qual app).
                            O rótulo vai num <span>: no Chromium 69 não há `gap`
                            em flex, e o fallback (.action-btn > * + *) só afasta
                            elementos — texto solto colaria no ícone. */}
                        {hasTrailer && (
                            <button
                                className={`action-btn secondary-btn ${focusZone === 'trailer' ? 'focused' : ''}`}
                                onClick={() => {
                                    if (naTv) {
                                        abrirExterno(`https://www.youtube.com/watch?v=${encodeURIComponent(trailerKey)}`);
                                    } else {
                                        setTrailerAberto(true);
                                    }
                                }}
                            >
                                <span className="icon">🎬</span>
                                <span>{naTv ? t('cdm_trailer_tv') : t('cdm_trailer')}</span>
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* T135: por que o Assistir não tocou. Fixo na tela: a fila de
                ações pode estar no fim da ficha rolada, e o aviso tem de ser
                visto onde quer que o foco esteja. */}
            {avisoPlay && (
                <div className="modal-play-aviso" role="alert">⚠️ {avisoPlay}</div>
            )}

            {/* No navegador o trailer abre aqui; na TV quem abre é o sistema */}
            {trailerAberto && trailerKey && (
                <TrailerOverlay
                    youtubeKey={trailerKey}
                    title={contentData.name}
                    enabled={ouveTeclas}
                    onClose={() => setTrailerAberto(false)}
                />
            )}
        </div>
    );
}
