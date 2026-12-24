// VideoPlayer Component - Premium player with HLS support for TV
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { FaPlay, FaPause, FaCog, FaStepForward, FaStepBackward, FaListUl, FaMoon, FaExpand } from 'react-icons/fa';
import { useHls, type StreamErrorCause } from '../../hooks/useHls';
import { useTranslation } from '../../hooks/useTranslation';
import { tt, type TranslationKey } from '../../i18n';
import { useReconexao, type Acoes } from '../../hooks/useReconexao';
import { MAX_RECONNECT_ATTEMPTS } from '../../services/playerDecisions';
import { primeiraCarga, type Causa } from '../../services/reconexao';
import { accountService } from '../../services/accountService';
import { playbackPrefs } from '../../services/playbackPrefs';
import { useTVNavigation } from '../../hooks/useTVNavigation';
import { useFocusZone } from '../../contexts/FocusContext';
import { epgService, type EpgProgram } from '../../services/epgService';
import { aspectPrefs, ASPECT_MODES, zapHistory, type AspectMode } from '../../services/liveExtras';
import {
    qualityByContent,
    qualityCap,
    subtitleSize as subtitleSizePref,
    statsOverlay,
    SUBTITLE_SIZES,
    SUBTITLE_SIZE_KEYS,
    type SubtitleSize,
} from '../../services/playerPrefs';
import { logWarning } from '../../services/diagnostics';
import { burnIn } from '../../services/burnIn';
import './VideoPlayer.css';

export interface PlayerChannel {
    stream_id: number;
    name: string;
    num?: number;
    stream_icon?: string;
}

export interface VideoPlayerProps {
    src: string;
    title?: string;
    poster?: string;
    /**
     * Logo do canal, para o que não tem imagem de cena (ao vivo e arquivo de
     * programa). Sem esta prop, no ao vivo o `poster` é tratado como logo.
     * Nunca vira o poster do <video>: esticado até a tela cheia escondia o
     * "Carregando..." e, com fundo branco, deixava a sala toda branca.
     */
    logo?: string;
    onClose?: () => void;
    isLive?: boolean;
    autoPlay?: boolean;
    resumeTime?: number | null;
    onTimeUpdate?: (currentTime: number, duration: number) => void;
    onNextEpisode?: () => void;
    onPreviousEpisode?: () => void;
    canGoNext?: boolean;
    canGoPrevious?: boolean;
    contentType?: 'movie' | 'series' | 'live';
    /** Mini-EPG do canal ao vivo (agora / a seguir) */
    liveEpg?: { now: EpgProgram | null; next: EpgProgram | null } | null;
    /** Lista de canais pro zapping (CH+/CH−, dígitos e overlay 📺) */
    channelList?: PlayerChannel[];
    /** Variantes (FHD/HD/SD) que a lista agrupada esconde: o número digitado também as acha */
    variantesDaLista?: PlayerChannel[];
    currentChannelId?: number;
    onSwitchChannel?: (streamId: number) => void;
    /** Chave pra lembrar a proporção por conteúdo (ex.: "live-123") */
    contentKey?: string;
    /** Todas as tentativas de reconexão falharam (LiveTV usa pra failover de variante) */
    /** Esgotou as tentativas (ou o provedor disse 404): a causa deixa quem chamou distinguir "não existe" de "rede caiu" */
    onStreamFailed?: (cause: StreamErrorCause | 'stall') => void;
    /**
     * Pause live (item 8): o canal tem catch-up, então pausar troca pro
     * timeshift daquele instante. A página devolve a URL; null = sem suporte.
     */
    onRequestPauseLive?: (pausedAtMs: number) => string | null;
    /** Canal de rádio (item 13): UI de áudio, sem vídeo */
    isRadio?: boolean;
    /**
     * Emendar o próximo item ao terminar. Sem valor, segue a preferência de
     * "emendar o próximo episódio" das Configurações — que é sobre SÉRIES.
     * A fila de catch-up passa `true`: é ela que devolve o usuário ao AO VIVO
     * quando alcança o programa no ar, e isso não pode depender daquela opção.
     * O "Ainda está assistindo?" continua valendo: protege a TV esquecida ligada.
     */
    autoAdvance?: boolean;
    /**
     * Desliga as teclas do player à força — D-pad, mídia e CH±/dígitos
     * (raro; o overlay do App já é tratado)
     */
    navEnabled?: boolean;
    /**
     * O player É o overlay do momento — caso da Busca Global, que abre o
     * player de dentro dela e desliga a própria navegação. Sem esta isenção o
     * player também se desligaria (a zona é 'overlay') e NINGUÉM escutaria as
     * teclas: nem seta, nem OK, nem Voltar.
     */
    isOverlayOwner?: boolean;
    /**
     * Contador de episódios emendados sozinhos (item 51). Precisa vir do PAI:
     * quem usa fila de episódios remonta o player a cada avanço (key por
     * episódio), e um contador interno voltaria a zero toda vez.
     */
    autoAdvanceCountRef?: React.MutableRefObject<number>;
    /**
     * Timer de dormir guardado FORA do player (valor + função, como o contador
     * acima): o remount por episódio, a fila do arquivo e o voltar ao vivo
     * apagavam o estado interno. Quem passa limpa ao fechar o player. Sem
     * `onSleepTimerChange` o player guarda o timer sozinho.
     */
    sleepTimer?: SleepTimer | null;
    onSleepTimerChange?: (timer: SleepTimer | null) => void;
}

/** `ate`: instante do vencimento; `escolha`: posição em SLEEP_CHOICES (o botão segue o ciclo). */
export interface SleepTimer {
    ate: number;
    escolha: number;
}

// Botões da fileira de setas: prev, play, next, options, channels, sleep, aspect.
// O ✕ não entra: a saída no controle é o Voltar (T123)
type ControlButton = 'prev' | 'play' | 'golive' | 'next' | 'options' | 'channels' | 'sleep' | 'aspect';
// 'seekbar' = barra de progresso focada (seek por D-pad, item 37)
type PlayerFocus = 'controls' | 'menu' | 'zap-list' | 'seekbar';
// Uma tela por vez; 'root' lista as seções (item 39/40/41/48)
type MenuId = 'root' | 'quality' | 'audio' | 'subs' | 'subsize';

interface MenuEntry {
    label: string;
    hint?: string;
    selected?: boolean;
    run: () => void;
}

const SLEEP_CHOICES = [null, 30, 60, 90] as const;
// Seek por D-pad (item 37): passo cresce enquanto a tecla é martelada
const SEEK_REPEAT_MS = 500;   // acima disso o contador de aceleração zera
const SEEK_COMMIT_MS = 450;   // pulos são acumulados e aplicados de uma vez
const SEEK_STEPS = [10, 30, 60];
// Retomar recuando um pouco reancora o contexto da cena (item 49)
const RESUME_REWIND_SECONDS = 5;
// Episódios emendados sem NENHUM toque no controle antes de perguntar (item 51)
const AUTO_EPISODE_LIMIT = 3;
const STILL_WATCHING_TIMEOUT_MS = 90000;
// Pausado (ou parado no último quadro) a TV volta a poder descansar a tela
// depois disto: alguns minutos dão tempo de ir à cozinha sem perder a imagem
const PAUSA_SEGURA_DESCANSO_MS = 3 * 60 * 1000;
// Fim de filme/episódio sem próximo: avisa e fecha sozinho depois disto
const FIM_FECHA_MS = 10000;
const DIGIT_TIMEOUT_MS = 1400;
/** Posição na lista do canal de número `num` (-1 se não há). Coerção: muitos
 *  painéis Xtream mandam num como string no JSON. */
const indiceDoNumero = (lista: PlayerChannel[] | undefined, num: number) =>
    lista ? lista.findIndex(c => Number(c.num) === num) : -1;
// CH+/CH− acumulam; a troca sai uma vez, quando a tecla assenta (T002)
const ZAP_COMMIT_MS = 600;
const ZAP_WINDOW = 12; // linhas visíveis no overlay de zapping (cabe a 100% e a 130%)
const AVISO_NUMERO_MS = 1500;
// Barra de progresso focada sem pulo pendente e sem tecla: devolve o foco e deixa a barra sumir
const SEEKBAR_OCIOSA_MS = 6000;

const ASPECT_KEYS: Record<AspectMode, TranslationKey> = {
    original: 'vp_aspect_original',
    stretch: 'vp_aspect_stretch',
    fill: 'vp_aspect_fill',
    zoom: 'vp_aspect_zoom',
};

// Mensagem acionável por causa (R1 item 45)
// Guarda a CHAVE: a frase sai na hora de mostrar, no idioma de então
const CAUSE_MESSAGES: Record<string, TranslationKey> = {
    notfound: 'vp_cause_notfound',
    forbidden: 'vp_cause_forbidden',
    // A TV não toca o codec deste stream: só outra variante resolve
    codec: 'vp_cause_codec',
    // Lista vencida/bloqueada: o provedor recusa o vídeo e a culpa não é do canal
    lista: 'vp_cause_lista',
    // Filme/episódio: o <video> não diz o status HTTP — o mesmo código vale
    // pra arquivo inexistente e pra formato que a TV não toca (T121)
    notfoundVod: 'vp_cause_notfoundvod',
    network: 'vp_cause_network',
    media: 'vp_cause_media',
    stall: 'vp_cause_stall',
    fatal: 'vp_cause_fatal',
    generico: 'vp_err_play',
};

/** Texto da tela de erro. Recusa do provedor com a lista vencida ou bloqueada
 *  culpa a lista, não o canal (as variantes continuam sendo tentadas: relógio
 *  errado da TV ou 403 por limite de conexões não pode matar o failover). */
function textoDaFalha(falha: Causa | 'generico', aoVivo: boolean): string {
    if (falha === 'notfound' || falha === 'forbidden') {
        const situacao = accountService.situacao();
        if (situacao === 'vencida' || situacao === 'bloqueada') return tt(CAUSE_MESSAGES.lista);
        // Fora do ao vivo (filme, episódio, arquivo de programa já exibido)
        // "canal" e "outra variante" não existem
        if (!aoVivo) return tt(CAUSE_MESSAGES.notfoundVod);
    }
    if (falha === 'codec' && !aoVivo) return tt(CAUSE_MESSAGES.notfoundVod);
    return tt(CAUSE_MESSAGES[falha] || CAUSE_MESSAGES.fatal);
}

/** forbidden e codec chegam ao pai como 'notfound' (LiveTV e MoviePlayer não mudam). */
const paraOPai = (causa: Causa): StreamErrorCause | 'stall' =>
    causa === 'forbidden' || causa === 'codec' ? 'notfound' : causa;

// Numa TV Tizen a falha do segura-screensaver não pode ser silenciosa: o
// `webapis` só existe se o tizen/index.html carregar `$WEBAPIS/webapis/webapis.js`
// (o `tizen` a plataforma injeta sozinha; o `webapis`, não). Fora da TV
// (navegador, build web) não há screensaver pra segurar nem nada a avisar.
function reportScreenSaverFailure(reason: string): void {
    if (!(window as unknown as { tizen?: unknown }).tizen) return;
    logWarning(`Screensaver da TV fora do controle do app: ${reason}`, 'screensaver');
}

function failureReason(error: unknown): string {
    if (error && typeof error === 'object' && 'message' in error) {
        return String((error as { message: unknown }).message);
    }
    return String(error);
}

// Segura o screensaver do sistema durante a reprodução (Tizen)
function holdSystemScreenSaver(hold: boolean): void {
    try {
        const webapis = (window as unknown as {
            webapis?: { appcommon?: {
                setScreenSaver: (state: number, ok?: () => void, err?: (error: unknown) => void) => void;
                AppCommonScreenSaverState: { SCREEN_SAVER_OFF: number; SCREEN_SAVER_ON: number };
            } };
        }).webapis;
        const appcommon = webapis?.appcommon;
        if (!appcommon) {
            reportScreenSaverFailure('webapis.appcommon ausente (webapis.js não carregou)');
            return;
        }
        const state = hold
            ? appcommon.AppCommonScreenSaverState.SCREEN_SAVER_OFF
            : appcommon.AppCommonScreenSaverState.SCREEN_SAVER_ON;
        appcommon.setScreenSaver(state, undefined, (error) => reportScreenSaverFailure(failureReason(error)));
    } catch (error) {
        reportScreenSaverFailure(failureReason(error));
    }
}

/** Logo do canal: se a imagem não carrega, cai no 📺/📻 em vez do ícone de imagem quebrada. */
function LogoCanal({ src, alt, className, classeVazio, vazio }: {
    src?: string; alt: string; className: string; classeVazio: string; vazio: string;
}) {
    const [quebrada, setQuebrada] = useState<string | null>(null);
    if (!src || quebrada === src) return <div className={classeVazio}>{vazio}</div>;
    return <img key={src} decoding="async" className={className} src={src} alt={alt} onError={() => setQuebrada(src)} />;
}

function formatClock(ms: number): string {
    const d = new Date(ms);
    return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
}

function epgProgressPct(program: EpgProgram): number {
    const total = program.end - program.start;
    if (total <= 0) return 0;
    return Math.max(0, Math.min(100, ((Date.now() - program.start) / total) * 100));
}

/** Relógio do modo rádio: a tela fica parada, então o horário é o conteúdo. */
function RadioClock() {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        const interval = setInterval(() => setNow(new Date()), 30000);
        return () => clearInterval(interval);
    }, []);
    return (
        <div className="radio-clock">
            {now.getHours().toString().padStart(2, '0')}:{now.getMinutes().toString().padStart(2, '0')}
        </div>
    );
}

export function VideoPlayer({
    src,
    title,
    poster,
    logo,
    onClose,
    isLive = false,
    autoPlay = false,
    resumeTime,
    onTimeUpdate,
    onNextEpisode,
    onPreviousEpisode,
    canGoNext,
    canGoPrevious,
    contentType = 'movie',
    liveEpg,
    channelList,
    variantesDaLista,
    currentChannelId,
    onSwitchChannel,
    contentKey,
    onStreamFailed,
    onRequestPauseLive,
    isRadio = false,
    autoAdvanceCountRef,
    sleepTimer,
    onSleepTimerChange,
    navEnabled = true,
    autoAdvance,
    isOverlayOwner = false
}: VideoPlayerProps) {
    const { t } = useTranslation();
    // Um overlay do App (o aviso de lembrete) toma as teclas mudando a zona
    // pra 'overlay'. Sem consultar isso aqui, o MESMO OK pausava o vídeo por
    // baixo do aviso e ainda trocava o "último canal" do usuário.
    const { focusZone: appFocusZone } = useFocusZone();
    // UMA condição para os TRÊS ouvintes de tecla do player (D-pad, mídia e
    // CH±/dígitos). Só o D-pad e o 🔴 olhavam a zona: com o aviso de lembrete
    // na tela o ⏹ fechava o player por baixo, o ⏯ pausava o vídeo e o CH+
    // trocava de canal (T003).
    const teclasAtivas = navEnabled && (isOverlayOwner || appFocusZone !== 'overlay');

    const videoRef = useRef<HTMLVideoElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const progressRef = useRef<HTMLDivElement>(null);
    const resumeAppliedRef = useRef(false);
    const digitTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const isLiveContent = isLive || contentType === 'live';
    const canZap = isLiveContent && !!channelList?.length && !!onSwitchChannel;
    // Logo do canal (ao vivo ou arquivo): vai para a tela de carregando e o modo
    // rádio, nunca para o poster do <video>
    const logoDoCanal = isRadio ? undefined : (logo ?? (isLiveContent ? poster : undefined));

    // Toda a reconexão (backoff, vigia, pausa da pessoa, replay, standby, rede)
    // mora em services/reconexao.ts; o player só traduz sensores em eventos.
    const { vista, enviar, aoHls, ligar, estadoRef } = useReconexao({
        videoRef, src, vivo: isLiveContent, autoPlay,
    });
    // Estado que a tela mostra, derivado da máquina
    const emReplay = vista.srcBase === src && vista.fonte === 'replay' && !!vista.replayUrl;
    const aviso = vista.srcBase === src && vista.aviso === 'sem-replay'
        ? t('vp_aviso_sem_replay') : null;
    const error = vista.srcBase === src && vista.falha ? textoDaFalha(vista.falha, isLiveContent) : null;
    const reconnecting = vista.srcBase === src && vista.reconectando > 0;
    const reconnectAttempt = vista.reconectando;

    // Video state
    const [playing, setPlaying] = useState(false);
    // Botão e rótulo (lido pelo Guia de Voz) seguem a MESMA conta: a intenção da pessoa durante a recarga
    const mostraPausa = vista.pelaIntencao ? vista.quer === 'tocar' : playing;
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [buffered, setBuffered] = useState(0);
    const [loading, setLoading] = useState(true);
    const [showControls, setShowControls] = useState(true);
    const [hoverTime, setHoverTime] = useState<number | null>(null);
    const [hoverPosition, setHoverPosition] = useState(0);

    // Focus management
    const [menu, setMenu] = useState<MenuId | null>(null);
    const [menuIndex, setMenuIndex] = useState(0);
    const [playerFocus, setPlayerFocus] = useState<PlayerFocus>('controls');
    const [focusedControl, setFocusedControl] = useState<ControlButton>('play');

    // Preferências persistidas do player (itens 41 e 48)
    const [subSize, setSubSize] = useState<SubtitleSize>(() => subtitleSizePref.get());
    const [showStats, setShowStats] = useState(() => statsOverlay.get());
    const [stats, setStats] = useState<{
        bitrate: number; width: number; height: number; dropped: number; buffer: number;
    } | null>(null);

    // Seek acelerado por D-pad (item 37): alvo em ref (o commit roda num
    // timeout e precisa do valor mais recente), display em estado
    const seekTargetRef = useRef<number | null>(null);
    const seekCommitRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const seekAccelRef = useRef({ last: 0, count: 0 });
    const [seekDisplay, setSeekDisplay] = useState<{ target: number; step: number } | null>(null);

    // "Ainda está assistindo?" (item 51): conta episódios emendados sozinhos.
    // Qualquer interação com o controle zera a contagem — quem está ali
    // assistindo de verdade não precisa levar pergunta na cara.
    const localAutoAdvanceRef = useRef(0);
    const autoAdvanceRef = autoAdvanceCountRef ?? localAutoAdvanceRef;
    const [stillWatching, setStillWatching] = useState(false);
    // Acabou um filme/episódio sem próximo item: avisa e fecha sozinho
    const [fimAviso, setFimAviso] = useState(false);

    // Zapping (live)
    const [digitBuffer, setDigitBuffer] = useState('');
    const [zapIndex, setZapIndex] = useState(0);
    // EPG do canal focado no overlay de zapping (item 6)
    const [zapEpg, setZapEpg] = useState<{ id: number; title: string } | null>(null);
    // Banner "onde eu caí": aparece por alguns segundos a cada troca de canal
    const [zapBanner, setZapBanner] = useState<{ num?: number; name: string } | null>(null);

    useEffect(() => {
        if (playerFocus !== 'zap-list' || !channelList) return;
        const channel = channelList[zapIndex];
        if (!channel) return;
        let cancelled = false;
        const timeout = setTimeout(() => {
            epgService.getChannelEpg(channel.stream_id).then(epg => {
                if (!cancelled && epg.now) {
                    setZapEpg({ id: channel.stream_id, title: epg.now.title });
                }
            });
        }, 400); // debounce: busca quando o foco assenta
        return () => {
            cancelled = true;
            clearTimeout(timeout);
        };
    }, [playerFocus, zapIndex, channelList]);

    // O banner some sozinho — 4 s contados de quando ele fica VISÍVEL (T007).
    // Ele só aparece com a barra oculta (no rodapé empilharia em cima dela), e
    // o CH± acende a barra junto com a troca; ela só some 3 s depois do play
    // do canal novo. Contando da troca, o banner morria antes de poder
    // aparecer. Se a barra volta, o relógio para; quando ela some, recomeça.
    useEffect(() => {
        if (!zapBanner || showControls) return;
        const timeout = setTimeout(() => setZapBanner(null), 4000);
        return () => clearTimeout(timeout);
    }, [zapBanner, showControls]);

    // Aviso "a seguir" nos últimos 5 min do programa (item 9) — tick de 30s
    const [nextSoonTick, setNextSoonTick] = useState(0);
    useEffect(() => {
        if (!isLiveContent) return;
        const interval = setInterval(() => setNextSoonTick(n => n + 1), 30000);
        return () => clearInterval(interval);
    }, [isLiveContent]);
    void nextSoonTick;
    const nextSoon = isLiveContent && liveEpg?.now && liveEpg.next &&
        liveEpg.now.end - Date.now() > 0 && liveEpg.now.end - Date.now() < 5 * 60 * 1000
        ? liveEpg.next
        : null;

    // Sleep timer
    const [sleepLocal, setSleepLocal] = useState<SleepTimer | null>(null);
    const sleep = onSleepTimerChange ? (sleepTimer ?? null) : sleepLocal;
    const sleepChoiceIndex = sleep?.escolha ?? 0;
    const sleepUntil = sleep?.ate ?? null;
    // Função em ref: o pai pode passar uma função nova a cada render e isso
    // não pode reiniciar o tique do timer
    const setSleepRef = useRef<(t: SleepTimer | null) => void>(setSleepLocal);
    useEffect(() => {
        setSleepRef.current = onSleepTimerChange ?? setSleepLocal;
    }, [onSleepTimerChange]);
    // Remontado com o timer já armado (próximo episódio): o rótulo nasce certo
    const [sleepRemainingMin, setSleepRemainingMin] = useState<number | null>(() =>
        sleepTimer ? Math.max(1, Math.ceil((sleepTimer.ate - Date.now()) / 60000)) : null);

    // Proporção/zoom (lembrada por conteúdo quando contentKey existe)
    const [aspectMode, setAspectMode] = useState<AspectMode>(() =>
        contentKey ? aspectPrefs.get(contentKey) : 'original'
    );

    // O player fica MONTADO durante o zapping (só o src muda) — estados
    // derivados do conteúdo precisam resetar aqui, no render (padrão React
    // de ajuste durante render; effect com setState síncrono é proibido).
    const [lastSrc, setLastSrc] = useState(src);
    // Logo e nome na tela de carregando só até a primeira imagem desta fonte:
    // engasgo no meio do programa mostra só o anel, sem cobrir a cena
    const [jaTocou, setJaTocou] = useState(false);
    if (src !== lastSrc) {
        setLastSrc(src);
        setJaTocou(false);
        // O botão Voltar ao vivo some com a troca: o foco volta ao play de verdade
        setFocusedControl(prev => prev === 'golive' ? 'play' : prev);
        if (canZap && title) {
            // O número é o do canal que abriu (o id vem no contentKey), não o do representante
            // do grupo. Nome é só a reserva: há canais diferentes com o mesmo nome
            const todos = [...(channelList ?? []), ...(variantesDaLista ?? [])];
            const dono = todos.find(c => `live-${c.stream_id}` === contentKey)
                ?? todos.find(c => c.stream_id === currentChannelId && c.name === title)
                ?? todos.find(c => c.name === title);
            setZapBanner({ num: dono?.num, name: title });
        }
        setLoading(true);
        setDigitBuffer('');
        setAspectMode(contentKey ? aspectPrefs.get(contentKey) : 'original');
    }

    // Ref não pode ser escrita durante o render — resets por troca de src
    useEffect(() => {
        resumeAppliedRef.current = false;
        setIsBehindLive(false);
        // Pulo ainda não confirmado (450 ms) é do conteúdo que saiu
        if (seekCommitRef.current) clearTimeout(seekCommitRef.current);
        seekCommitRef.current = null;
        seekTargetRef.current = null;
        setSeekDisplay(null);
    }, [src]);

    // Atrás do vivo? (pausou/atrasou num canal ao vivo → botão AO VIVO)
    const [isBehindLive, setIsBehindLive] = useState(false);
    // Enquanto pausado-no-vivo (item 8), a fonte é o timeshift daquele instante:
    // quem guarda a URL e decide quando voltar ao canal é a máquina de reconexão
    const effectiveSrc = emReplay ? vista.replayUrl! : src;

    // HLS hook with quality support
    const {
        hlsRef,
        cleanup,
        reload,
        qualityLevels,
        currentQualityIndex,
        setQuality,
        isAutoQuality,
        setAutoQuality,
        audioTracks,
        currentAudioTrack,
        setAudioTrack,
        subtitleTracks,
        currentSubtitleTrack,
        setSubtitleTrack
    } = useHls({
        src: effectiveSrc,
        videoRef,
        isLive: isLive || contentType === 'live',
        onEvento: aoHls,
        // Fonte já escondida (tela apagada) ou estado ainda da fonte anterior: não carrega
        ativo: vista.srcBase === src && !vista.parada,
    });

    // Qualidade manual lembrada por conteúdo (item 46). Guardada por ALTURA:
    // o índice do nível muda entre variantes do mesmo canal.
    const qualityAppliedRef = useRef<string>('');
    useEffect(() => {
        // reload() (retry/watchdog/standby) zera os níveis sem trocar o src:
        // liberar a trava aqui é o que faz a preferência voltar depois dele
        if (qualityLevels.length === 0) {
            qualityAppliedRef.current = '';
            return;
        }
        if (qualityAppliedRef.current === effectiveSrc) return;
        qualityAppliedRef.current = effectiveSrc;
        const savedHeight = qualityByContent.get(contentKey);
        if (savedHeight == null) return;
        // O teto global ganha da preferência por canal: quem limitou a
        // qualidade fez isso por causa da rede, não por causa deste canal
        const cap = qualityCap.get();
        if (cap > 0 && savedHeight > cap) return;
        const match = qualityLevels.find(level => level.height === savedHeight);
        if (match) setQuality(match.index);
    }, [qualityLevels, effectiveSrc, contentKey, setQuality]);

    // Estatísticas do stream (item 48) — só roda com o overlay ligado
    useEffect(() => {
        if (!showStats) return;
        const interval = setInterval(() => {
            const video = videoRef.current;
            if (!video) return;
            const hls = hlsRef.current;
            const level = hls && hls.currentLevel >= 0 ? hls.levels[hls.currentLevel] : null;
            const quality = typeof video.getVideoPlaybackQuality === 'function'
                ? video.getVideoPlaybackQuality()
                : null;
            const bufferEnd = video.buffered.length > 0
                ? video.buffered.end(video.buffered.length - 1)
                : video.currentTime;
            setStats({
                bitrate: level?.bitrate || 0,
                width: level?.width || video.videoWidth || 0,
                height: level?.height || video.videoHeight || 0,
                dropped: quality?.droppedVideoFrames ?? 0,
                buffer: Math.max(0, bufferEnd - video.currentTime),
            });
        }, 1000);
        return () => clearInterval(interval);
    }, [showStats, hlsRef]);

    // onStreamFailed via ref: o executor da máquina roda com a closure do primeiro
    // render e as variantes do LiveTV mudam
    const onStreamFailedRef = useRef(onStreamFailed);
    useEffect(() => {
        onStreamFailedRef.current = onStreamFailed;
    }, [onStreamFailed]);

    // O que só o player sabe fazer (o useHls e as props são dele). A máquina
    // manda; aqui se executa. Volta do standby / troca de fonte da TV (item 52):
    // o pipeline do MSE morre em silêncio com a página escondida, então `soltar`
    // destrói tudo e a volta sempre reconstrói (`recarregar`).
    useEffect(() => {
        const acoes: Acoes = {
            // Derruba o pipeline velho NA HORA: reload() só agenda um render, e até lá
            // `playing`/`loadedmetadata` do vídeo antigo seriam tomados pela carga nova
            recarregar: () => {
                setLoading(true);
                setJaTocou(false);
                const video = videoRef.current;
                video?.pause();
                cleanup();
                if (video) {
                    video.removeAttribute('src');
                    video.load();
                }
                reload();
            },
            soltar: (tudo) => {
                const video = videoRef.current;
                video?.pause();
                cleanup();
                if (!tudo) return;
                // Filme e episódio são URL direta e não passam pelo hls.js: sem
                // soltar o src, o <video> continuaria baixando em standby
                if (video) {
                    video.removeAttribute('src');
                    video.load();
                }
            },
            recuperarMidia: () => {
                const hls = hlsRef.current;
                if (hls) hls.recoverMediaError();
                else reload();
            },
            religar: () => { hlsRef.current?.startLoad(); },
            irAoVivo: () => {
                const video = videoRef.current;
                if (!video) return;
                const edge = hlsRef.current?.liveSyncPosition;
                if (typeof edge === 'number' && Number.isFinite(edge)) {
                    video.currentTime = edge;
                } else if (Number.isFinite(video.duration)) {
                    video.currentTime = video.duration;
                }
            },
            desistir: (causa) => { onStreamFailedRef.current?.(paraOPai(causa)); },
            lista: () => {
                const hls = hlsRef.current;
                return hls?.levels?.[hls.loadLevel]?.details?.endSN ?? null;
            },
            bytes: () => {
                const frag = hlsRef.current?.inFlightFragments?.main?.frag;
                // Trecho em voo sem nenhum byte não é vida: só conta o que já chegou
                return frag && frag.stats.loaded > 0 ? `${frag.sn}:${frag.stats.loaded}` : null;
            },
            comHls: () => hlsRef.current != null,
        };
        ligar(acoes);
        // `reload` e `cleanup` do useHls são useCallback de deps vazias (identidade
        // estável): ficam fora da lista. Esta supressão é a mesma que o watchdog
        // antigo tinha e mantém o componente fora da análise do React Compiler,
        // que acusaria dívidas anteriores a este trabalho (Date.now no render,
        // refs atualizadas em effect); pagá-las é outro assunto.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ligar, hlsRef]);

    // "Tentar de novo" da tela de erro: recarrega do zero, na mesma posição
    const tentarDeNovo = useCallback(() => {
        enviar({ tipo: 'pessoa_tenta' });
    }, [enviar]);

    // Atrás do vivo? (UI apenas: nada de reconexão se decide aqui)
    useEffect(() => {
        const video = videoRef.current;
        if (!video || !isLiveContent) return;
        const interval = setInterval(() => {
            const edge = hlsRef.current?.liveSyncPosition;
            setIsBehindLive(video.paused || (typeof edge === 'number' && edge - video.currentTime > 30));
        }, 4000);
        return () => clearInterval(interval);
    }, [isLiveContent, hlsRef]);

    // Segura o screensaver do sistema enquanto TOCA (R1 item 77). Pausado ou
    // parado no último quadro, solta depois de uma folga: o filme que acabou
    // (ou a pausa esquecida) deixava a TV a noite no mesmo quadro.
    // Rádio tocando já deixa `playing` verdadeiro (o som sai do mesmo <video>);
    // carregando e reconectando contam só se a pessoa quer tocar: pausa
    // esquecida num "Carregando" mudo, ou rádio pausada/caída, tem de soltar.
    const tocandoDeVerdade = playing || mostraPausa ||
        ((loading || reconnecting) && !error && vista.quer === 'tocar');
    useEffect(() => {
        if (tocandoDeVerdade) {
            holdSystemScreenSaver(true);
            // Marca pro CSS: o anti burn-in (item 78) escurece a interface parada,
            // mas não pode escurecer o que a pessoa está assistindo
            document.documentElement.dataset.playing = '1';
            return;
        }
        const timeout = setTimeout(() => {
            holdSystemScreenSaver(false);
            delete document.documentElement.dataset.playing;
        }, PAUSA_SEGURA_DESCANSO_MS);
        return () => clearTimeout(timeout);
    }, [tocandoDeVerdade]);

    // `data-player` = existe player aberto (o CSS segura as animações de trás
    // dele); `data-playing` acima é só o tocar de verdade
    useEffect(() => {
        document.documentElement.dataset.player = '1';
        return () => {
            holdSystemScreenSaver(false);
            delete document.documentElement.dataset.playing;
            delete document.documentElement.dataset.player;
        };
    }, []);

    // Build list of available control buttons
    const getControlButtons = useCallback((): ControlButton[] => {
        const buttons: ControlButton[] = [];
        if (canGoPrevious && onPreviousEpisode) buttons.push('prev');
        buttons.push('play');
        if (isLiveContent && isBehindLive) buttons.push('golive');
        if (canGoNext && onNextEpisode) buttons.push('next');
        // ⚙ sempre aparece: mesmo sem níveis de qualidade ele dá acesso a
        // áudio, legenda e estatísticas
        buttons.push('options');
        if (canZap) buttons.push('channels');
        buttons.push('sleep');
        buttons.push('aspect');
        return buttons;
    }, [canGoPrevious, canGoNext, onPreviousEpisode, onNextEpisode, canZap, isLiveContent, isBehindLive]);
    // Voltar ao vivo some quando o canal alcança o vivo: o foco guardado nele
    // virava o OK que deixava o play aceso e mandava ao vivo na pausa seguinte
    if (focusedControl === 'golive' && !getControlButtons().includes('golive')) setFocusedControl('play');

    // ----- Zapping helpers (live) -----
    const currentChannelIndex = useMemo(() => {
        if (!channelList || currentChannelId == null) return -1;
        return channelList.findIndex(c => c.stream_id === currentChannelId);
    }, [channelList, currentChannelId]);

    // CH+/CH− com acumulador (T002). Segurar a tecla gera keydown de
    // auto-repeat (~15-20/s na TV) e cada um era uma troca COMPLETA: pipeline
    // MSE destruído e recriado, conexão nova no provedor e duas escritas no
    // localStorage. Agora a tecla só anda um alvo (mostrado na hora no
    // zap-banner) e a troca sai UMA vez, quando o dedo assenta — o mesmo
    // padrão do nudgeSeek/commitSeek. O alvo é guardado pelo stream_id, não
    // pelo índice: se a lista mudar no meio da espera, o CH± seguinte não
    // parte de um índice velho (cairia no vizinho).
    const zapTargetRef = useRef<number | null>(null);
    const zapCommitRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [zapPreview, setZapPreview] = useState<{ num?: number; name: string } | null>(null);

    const cancelZap = useCallback(() => {
        zapTargetRef.current = null;
        if (zapCommitRef.current) {
            clearTimeout(zapCommitRef.current);
            zapCommitRef.current = null;
        }
        setZapPreview(null);
    }, []);

    const commitZap = useCallback(() => {
        const target = zapTargetRef.current;
        cancelZap();
        // Deu a volta e parou no mesmo canal: não há o que trocar
        if (target != null && target !== currentChannelId) onSwitchChannel?.(target);
    }, [cancelZap, currentChannelId, onSwitchChannel]);

    const nudgeZap = useCallback((delta: number) => {
        if (!canZap || !channelList || channelList.length === 0) return;
        const pending = zapTargetRef.current == null
            ? -1
            : channelList.findIndex(c => c.stream_id === zapTargetRef.current);
        const base = pending >= 0 ? pending : (currentChannelIndex >= 0 ? currentChannelIndex : 0);
        const next = channelList[(base + delta + channelList.length) % channelList.length];
        zapTargetRef.current = next.stream_id;
        setZapPreview({ num: next.num, name: next.name });
        if (zapCommitRef.current) clearTimeout(zapCommitRef.current);
        zapCommitRef.current = setTimeout(commitZap, ZAP_COMMIT_MS);
    }, [canZap, channelList, currentChannelIndex, commitZap]);

    // Sair do player com a troca pendente deixaria o timeout vivo
    useEffect(() => {
        return () => {
            if (zapCommitRef.current) clearTimeout(zapCommitRef.current);
        };
    }, []);

    // Número que não existe: o OSD diz isso por um instante em vez de sumir calado
    const [avisoNumero, setAvisoNumero] = useState<number | null>(null);
    useEffect(() => {
        if (avisoNumero == null) return;
        const timeout = setTimeout(() => setAvisoNumero(null), AVISO_NUMERO_MS);
        return () => clearTimeout(timeout);
    }, [avisoNumero]);

    // Variante escondida que o OK vai abrir. Vive o mesmo tempo que o aviso na
    // tela (fica aceso até a próxima tecla): o OK nunca troca por algo que a
    // pessoa não está vendo
    const [variantePendente, setVariantePendente] = useState<{ id: number; num: number; nome: string } | null>(null);

    // Digit-jump: número digitado vira canal após pequena pausa. Na lista
    // agrupada o canal pode ser uma variante escondida (FHD/HD/SD): a troca
    // por id funciona do mesmo jeito, só a linha da lista não existe.
    useEffect(() => {
        if (!digitBuffer) return;
        if (digitTimeoutRef.current) clearTimeout(digitTimeoutRef.current);
        digitTimeoutRef.current = setTimeout(() => {
            digitTimeoutRef.current = null;
            const num = Number(digitBuffer);
            setDigitBuffer('');
            const index = indiceDoNumero(channelList, num);
            const naLista = playerFocusRef.current === 'zap-list';
            const variante = index < 0 ? indiceDoNumero(variantesDaLista, num) : -1;
            if (index < 0 && variante < 0) {
                setAvisoNumero(num);
                return;
            }
            if (naLista && index < 0) {
                // Variante escondida pelo agrupamento: não há linha para acender,
                // então o OK seguinte troca para ela (T004: quem troca é o OK)
                const v = variantesDaLista![variante];
                setVariantePendente({ id: v.stream_id, num, nome: v.name });
                return;
            }
            // Com a lista 📺 aberta o número só leva o FOCO ao canal (T004):
            // quem troca continua sendo o OK. Abrir/fechar a lista zera o
            // buffer, então o modo lido aqui é o mesmo de quando se digitou.
            if (naLista) setZapIndex(index);
            else onSwitchChannel?.((index >= 0 ? channelList![index] : variantesDaLista![variante]).stream_id);
        }, DIGIT_TIMEOUT_MS);
        return () => {
            if (digitTimeoutRef.current) {
                clearTimeout(digitTimeoutRef.current);
                digitTimeoutRef.current = null;
            }
        };
    }, [digitBuffer, channelList, variantesDaLista, onSwitchChannel]);

    // Teclas extras do controle: CH+/CH− (427/428, PageUp/PageDown) e dígitos.
    // Na camada de controles elas zapeiam; na lista 📺 elas só movem o foco da
    // lista (T004). Com o menu aberto, zapear por baixo deixaria o foco dele
    // apontando pro conteúdo errado.
    const playerFocusRef = useRef(playerFocus);
    useEffect(() => {
        playerFocusRef.current = playerFocus;
    }, [playerFocus]);

    // Auto-hide dos controles.
    //
    // Antes o timer só era armado quando chegava uma tecla — quem abria um
    // filme pela Home (o OK é consumido pela página) e largava o controle
    // assistia o filme inteiro com a barra e o título por cima da imagem,
    // queimando elementos estáticos num painel OLED. Agora um effect é o dono:
    // ele arma na montagem, a cada play/pause e a cada sinal de atividade.
    const [activityTick, setActivityTick] = useState(0);

    const resetHideControlsTimer = useCallback(() => {
        // Qualquer sinal de vida zera a contagem de episódios emendados
        autoAdvanceRef.current = 0;
        setShowControls(true);
        setActivityTick(tick => tick + 1);
    }, [autoAdvanceRef]);

    useEffect(() => {
        if (!showControls) return;
        // Barra focada sem pulo pendente: espera mais e depois devolve o foco aos
        // botões e esconde. Esconder logo deixaria o seek às cegas; nunca esconder
        // deixava a imagem parada por horas num painel OLED (item 23)
        const naBarra = playerFocusRef.current === 'seekbar';
        const timeout = setTimeout(() => {
            if (!playing || menu) return;
            if (playerFocusRef.current === 'seekbar') {
                if (seekTargetRef.current != null) {
                    // Pulo ainda pendente: esconder agora o deixaria às cegas, mas sair
                    // sem rearmar prendia a barra na frente do filme para sempre
                    setActivityTick(tick => tick + 1);
                    return;
                }
                setPlayerFocus('controls');
            }
            setShowControls(false);
        }, naBarra ? SEEKBAR_OCIOSA_MS : 3000);
        return () => clearTimeout(timeout);
    }, [showControls, playing, menu, activityTick]);
    useEffect(() => {
        if (!canZap) return;
        if (!teclasAtivas) return;
        // Lista 📺 (T004): CH± saltam uma tela da lista, parando nas pontas —
        // antes a única forma de andar em milhares de canais era ↓ de um em um.
        // Rolar a lista descarta um número digitado: quem rola mudou de ideia.
        // (canZap garante channelList com pelo menos um canal.)
        const ultimo = channelList!.length - 1;
        const paginarLista = (passo: number) => {
            setDigitBuffer('');
            setVariantePendente(null);
            setZapIndex(prev => Math.max(0, Math.min(ultimo, prev + passo)));
        };
        const handleExtraKeys = (event: KeyboardEvent) => {
            const foco = playerFocusRef.current;
            if (foco !== 'controls' && foco !== 'zap-list') return;
            const key = event.key || String(event.keyCode);
            const code = event.keyCode;

            if (key === 'MediaChannelUp' || key === 'ChannelUp' || code === 427 || key === 'PageUp' || code === 33) {
                event.preventDefault();
                // Trocar de canal reexibe a barra: sem isso o usuário zapeava
                // sem nenhuma pista de onde tinha caído
                resetHideControlsTimer();
                if (foco === 'zap-list') paginarLista(-ZAP_WINDOW);
                else nudgeZap(-1);
            } else if (key === 'MediaChannelDown' || key === 'ChannelDown' || code === 428 || key === 'PageDown' || code === 34) {
                event.preventDefault();
                resetHideControlsTimer();
                if (foco === 'zap-list') paginarLista(ZAP_WINDOW);
                else nudgeZap(1);
            } else if (/^[0-9]$/.test(key) || (code >= 48 && code <= 57) || (code >= 96 && code <= 105)) {
                event.preventDefault();
                // Digitar um número muda de ideia: o CH± pendente não sai
                cancelZap();
                const digit = /^[0-9]$/.test(key) ? key : String(code >= 96 ? code - 96 : code - 48);
                setAvisoNumero(null);
                setVariantePendente(null);
                setDigitBuffer(prev => (prev + digit).slice(0, 4));
            }
        };
        window.addEventListener('keydown', handleExtraKeys);
        return () => window.removeEventListener('keydown', handleExtraKeys);
    }, [canZap, nudgeZap, cancelZap, resetHideControlsTimer, teclasAtivas, channelList]);

    // ----- Sleep timer -----
    // O estado "remaining" é setado no handler (cycleSleep) e no callback do
    // interval — nunca no corpo do effect (regra react-hooks/set-state-in-effect).
    useEffect(() => {
        if (!sleepUntil) return;
        const descartar = () => {
            setSleepRef.current(null);
            setSleepRemainingMin(null);
        };
        // A TV desligada/suspensa não é a pessoa dormindo no filme: o timer que
        // venceu ENQUANTO o app estava escondido é de outra noite e é descartado
        // na volta, sem fechar nada. O que não venceu continua valendo a hora.
        let escondeu = false;
        const aoMudarVisibilidade = () => {
            if (document.visibilityState === 'hidden') {
                escondeu = true;
                return;
            }
            escondeu = false;
            const remaining = sleepUntil - Date.now();
            if (remaining <= 0) descartar();
            else setSleepRemainingMin(Math.ceil(remaining / 60000));
        };
        document.addEventListener('visibilitychange', aoMudarVisibilidade);
        const interval = setInterval(() => {
            if (document.visibilityState === 'hidden') return;
            const remaining = sleepUntil - Date.now();
            if (remaining <= 0) {
                // O tique pode chegar antes do evento de volta
                if (escondeu) {
                    descartar();
                    return;
                }
                // Quem liga o timer vai dormir: só pausar deixava a TV a noite
                // inteira num quadro congelado, com o screensaver do sistema
                // segurado pelo app e o anti burn-in (theme.css) barrado pelo
                // data-playing. Solta o hold já (não depende do pai desmontar)
                // e fecha como o botão Fechar — que também salva o progresso.
                // O tique é desarmado pelo cleanup (sleepUntil vira null ou o
                // player desmonta).
                enviar({ tipo: 'pessoa_pausa', replayUrl: null });
                videoRef.current?.pause();
                holdSystemScreenSaver(false);
                descartar();
                handleCloseRef.current?.();
            } else {
                setSleepRemainingMin(Math.ceil(remaining / 60000));
            }
        }, 15000);
        return () => {
            clearInterval(interval);
            document.removeEventListener('visibilitychange', aoMudarVisibilidade);
        };
    }, [sleepUntil, enviar]);

    const cycleSleep = useCallback(() => {
        const nextIndex = (sleepChoiceIndex + 1) % SLEEP_CHOICES.length;
        const minutes = SLEEP_CHOICES[nextIndex];
        setSleepRef.current(minutes ? { ate: Date.now() + minutes * 60000, escolha: nextIndex } : null);
        setSleepRemainingMin(minutes ?? null);
    }, [sleepChoiceIndex]);

    // ----- Proporção/zoom -----
    const cycleAspect = useCallback(() => {
        setAspectMode(prev => {
            const next = ASPECT_MODES[(ASPECT_MODES.indexOf(prev) + 1) % ASPECT_MODES.length];
            if (contentKey) aspectPrefs.set(contentKey, next);
            return next;
        });
    }, [contentKey]);

    // Voltar ao edge do ao vivo (R1 item 42). Se a pessoa estava no timeshift da
    // pausa, a máquina larga o replay e volta ao canal ao vivo.
    const seekToLive = useCallback(() => {
        enviar({ tipo: 'pessoa_ao_vivo' });
        setIsBehindLive(false);
        // O botão golive some — foco não pode ficar órfão nele
        setFocusedControl(prev => (prev === 'golive' ? 'play' : prev));
    }, [enviar]);

    // ----- Overlay de zapping -----
    // Abrir ou fechar a lista zera o número pendente (T004): digitado na barra
    // ele trocaria de canal, na lista só move o foco — não pode atravessar a
    // fronteira. Fechar com "30" na tela e ver o canal trocar 1,4 s depois,
    // sem ter confirmado nada, era o pior dos dois. O cleanup do effect do
    // digit-jump desarma a pausa quando o buffer esvazia.
    const openZapList = useCallback(() => {
        setDigitBuffer('');
        setVariantePendente(null);
        setPlayerFocus('zap-list');
        setZapIndex(currentChannelIndex >= 0 ? currentChannelIndex : 0);
    }, [currentChannelIndex]);

    const closeZapList = useCallback(() => {
        setDigitBuffer('');
        setVariantePendente(null);
        setPlayerFocus('controls');
    }, []);

    // Resume time - apply once when video is ready
    useEffect(() => {
        // "Retomar de onde parou" é opcional (item 66): quem prefere sempre
        // do começo não quer ser jogado no meio do filme
        if (!playbackPrefs.get().resume) return;
        if (!resumeTime || !videoRef.current || resumeAppliedRef.current) return;

        const video = videoRef.current;

        const applyResumeTime = () => {
            if (video && resumeTime && !resumeAppliedRef.current) {
                // Recuar alguns segundos reancora a cena (item 49)
                const target = Math.max(0, resumeTime - RESUME_REWIND_SECONDS);
                if (Math.abs(video.currentTime - target) > 5) {
                    video.currentTime = target;
                }
                resumeAppliedRef.current = true;
            }
        };

        if (video.readyState >= 2) {
            applyResumeTime();
        } else {
            video.addEventListener('loadedmetadata', applyResumeTime, { once: true });
        }

        return () => video.removeEventListener('loadedmetadata', applyResumeTime);
    }, [resumeTime, src]);

    // Time update callback for progress tracking
    useEffect(() => {
        if (!onTimeUpdate || !videoRef.current) return;

        const video = videoRef.current;
        let lastReportedTime = 0;

        const handleTimeUpdate = () => {
            if (Math.abs(video.currentTime - lastReportedTime) >= 5) {
                onTimeUpdate(video.currentTime, video.duration || 0);
                lastReportedTime = video.currentTime;
            }
        };

        video.addEventListener('timeupdate', handleTimeUpdate);
        return () => video.removeEventListener('timeupdate', handleTimeUpdate);
    }, [onTimeUpdate]);

    // Fim do vídeo = assistido (item 50). Sem isso, o último timeupdate podia
    // ficar 5s antes do fim e o título nunca saía de "Continuar assistindo".
    useEffect(() => {
        const video = videoRef.current;
        if (!video || !onTimeUpdate) return;
        const handleEnded = () => {
            const total = video.duration || 0;
            if (total > 0) onTimeUpdate(total, total);
        };
        video.addEventListener('ended', handleEnded);
        return () => video.removeEventListener('ended', handleEnded);
    }, [onTimeUpdate]);

    // Auto go to next episode when video ends
    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;
        const handleEnded = () => {
            // Emendar o próximo é opcional (item 66); o botão ⏭ continua valendo.
            // Lido AQUI (não no render) pra não ler localStorage durante o render.
            const emendar = !!onNextEpisode && canGoNext && (autoAdvance ?? playbackPrefs.get().autoNextEpisode);
            if (!emendar) {
                // Filme ou último episódio: ninguém emenda, e o último quadro
                // ficaria na tela por horas. Canal ao vivo e replay da pausa
                // também podem dar 'ended', e ali o certo NÃO é fechar
                // Com próximo episódio (emendar desligado) o ⏭ segue à mão e a
                // folga do descanso de tela já cuida do último quadro.
                if (!isLiveContent && !(onNextEpisode && canGoNext)) setFimAviso(true);
                return;
            }
            autoAdvanceRef.current += 1;
            if (autoAdvanceRef.current >= AUTO_EPISODE_LIMIT) {
                // Não emenda: pergunta e para de consumir banda até responder
                setStillWatching(true);
                return;
            }
            onNextEpisode?.();
        };

        video.addEventListener('ended', handleEnded);
        return () => video.removeEventListener('ended', handleEnded);
    }, [onNextEpisode, canGoNext, autoAdvanceRef, autoAdvance, isLiveContent]);

    // Avisou o fim: fecha em ~10 s. Acorda a tela antes: sem tecla, o anti
    // burn-in já teria escurecido a página que volta (o data-playing sai junto)
    useEffect(() => {
        if (!fimAviso) return;
        const timeout = setTimeout(() => {
            burnIn.acordar();
            handleCloseRef.current?.();
        }, FIM_FECHA_MS);
        return () => clearTimeout(timeout);
    }, [fimAviso]);

    // Qualquer tecla cancela o aviso (e só cancela). Tecla segurada manda
    // repetições da mesma pressão: continuam engolidas até a próxima pressão
    // ou o keyup, como no burnIn. Com o aviso de lembrete por cima
    // (teclasAtivas falso) a tecla é dele: cancela sem engolir.
    const pararDeEngolirRef = useRef<(() => void) | null>(null);
    useEffect(() => () => pararDeEngolirRef.current?.(), []);
    useEffect(() => {
        if (!fimAviso) return;
        const cancelar = (e: Event) => {
            setFimAviso(false);
            if (!teclasAtivas) return;
            e.stopImmediatePropagation();
            e.preventDefault();
            const engolir = (ev: Event) => {
                if (ev.type === 'keydown' && (ev as KeyboardEvent).repeat) {
                    ev.stopImmediatePropagation();
                    ev.preventDefault();
                    return;
                }
                parar();
            };
            const parar = () => {
                window.removeEventListener('keydown', engolir, true);
                window.removeEventListener('keyup', engolir, true);
                pararDeEngolirRef.current = null;
            };
            window.addEventListener('keydown', engolir, true);
            window.addEventListener('keyup', engolir, true);
            pararDeEngolirRef.current = parar;
        };
        window.addEventListener('keydown', cancelar, true);
        return () => window.removeEventListener('keydown', cancelar, true);
    }, [fimAviso, teclasAtivas]);

    // Sem resposta = a TV ficou ligada sozinha: fecha o player
    useEffect(() => {
        if (!stillWatching) return;
        const timeout = setTimeout(() => handleCloseRef.current?.(), STILL_WATCHING_TIMEOUT_MS);
        return () => clearTimeout(timeout);
    }, [stillWatching]);

    // Cleanup on unmount
    useEffect(() => {
        const video = videoRef.current;
        return () => {
            cleanup();
            if (video) {
                video.pause();
                video.src = '';
                video.load();
            }
        };
    }, [cleanup]);

    // handleClose é declarado depois; o timeout do "ainda está assistindo"
    // precisa da versão mais recente sem virar dependência circular
    const handleCloseRef = useRef<(() => void) | null>(null);


    // Video event handlers
    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;

        const handlePlay = () => setPlaying(true);
        const handlePause = () => setPlaying(false);
        // load() troca a mídia e deixa o <video> pausado sem evento 'pause'
        const handleEmptied = () => setPlaying(!video.paused);
        const handleTimeUpdateLocal = () => setCurrentTime(video.currentTime);
        // Stream sem duração conhecida chega como Infinity: deixar isso passar
        // habilitava a barra de seek com ←→ que não faziam nada
        const handleDurationChange = () =>
            setDuration(Number.isFinite(video.duration) ? video.duration : 0);
        const handleProgress = () => {
            if (video.buffered.length > 0) {
                setBuffered(video.buffered.end(video.buffered.length - 1));
            }
        };
        const handleWaiting = () => setLoading(true);
        const handlePlaying = () => {
            setLoading(false);
            setJaTocou(true);
        };
        const handleCanPlay = () => setLoading(false);

        video.addEventListener('play', handlePlay);
        video.addEventListener('pause', handlePause);
        video.addEventListener('emptied', handleEmptied);
        video.addEventListener('timeupdate', handleTimeUpdateLocal);
        video.addEventListener('durationchange', handleDurationChange);
        video.addEventListener('progress', handleProgress);
        video.addEventListener('waiting', handleWaiting);
        video.addEventListener('playing', handlePlaying);
        video.addEventListener('canplay', handleCanPlay);

        return () => {
            video.removeEventListener('play', handlePlay);
            video.removeEventListener('pause', handlePause);
            video.removeEventListener('emptied', handleEmptied);
            video.removeEventListener('timeupdate', handleTimeUpdateLocal);
            video.removeEventListener('durationchange', handleDurationChange);
            video.removeEventListener('progress', handleProgress);
            video.removeEventListener('waiting', handleWaiting);
            video.removeEventListener('playing', handlePlaying);
            video.removeEventListener('canplay', handleCanPlay);
        };
    }, []);

    // Mouse move handler for controls (dev no navegador; a TV não tem mouse)
    useEffect(() => {
        const handleMouseMove = () => resetHideControlsTimer();
        document.addEventListener('mousemove', handleMouseMove);
        return () => document.removeEventListener('mousemove', handleMouseMove);
    }, [resetHideControlsTimer]);

    // Close handler
    const handleClose = useCallback(() => {
        if (onTimeUpdate && videoRef.current) {
            onTimeUpdate(videoRef.current.currentTime, videoRef.current.duration || 0);
        }
        cleanup();
        if (videoRef.current) {
            videoRef.current.pause();
            videoRef.current.src = '';
            videoRef.current.load();
        }
        onClose?.();
    }, [cleanup, onClose, onTimeUpdate]);

    useEffect(() => {
        handleCloseRef.current = handleClose;
    }, [handleClose]);

    /** Confirma que ainda há alguém assistindo e emenda o próximo episódio. */
    const confirmStillWatching = useCallback(() => {
        autoAdvanceRef.current = 0;
        setStillWatching(false);
        onNextEpisode?.();
    }, [onNextEpisode, autoAdvanceRef]);

    // Controls
    // Está tocando, para quem aperta o botão? Com o vídeo ABERTO vale o <video>
    // (cobre o play() que a TV recusou). Em "Carregando" e "Reconectando" o load()
    // da recarga já deixou o <video> pausado sem a pessoa pedir: vale a intenção.
    const estaTocando = useCallback((): boolean => {
        const st = estadoRef.current;
        // Na primeira carga, sem falha, o OK repetido cai num <video> pausado e vira play (como sempre foi)
        if ((st.fase === 'carregando' && !primeiraCarga(st)) || st.fase === 'esperando') return st.quer === 'tocar';
        return !!videoRef.current && !videoRef.current.paused;
    }, [estadoRef]);

    // Pausa da pessoa. Canal ao vivo com catch-up: troca pro timeshift do instante da
    // pausa, então retomar continua de onde parou (item 8)
    const pedirPausa = useCallback(() => {
        const url = isLiveContent && estadoRef.current.fonte === 'principal' && onRequestPauseLive
            ? onRequestPauseLive(Date.now())
            : null;
        enviar({ tipo: 'pessoa_pausa', replayUrl: url });
        if (url) setIsBehindLive(true);
    }, [isLiveContent, onRequestPauseLive, enviar, estadoRef]);

    const togglePlay = useCallback(() => {
        const video = videoRef.current;
        if (!video) return;
        if (estadoRef.current.fase === 'erro') {
            enviar({ tipo: 'pessoa_tenta' });
            return;
        }
        if (!estaTocando()) {
            enviar({ tipo: 'pessoa_toca' });
            return;
        }
        pedirPausa();
    }, [enviar, estaTocando, estadoRef, pedirPausa]);

    const seek = useCallback((time: number) => {
        const video = videoRef.current;
        if (video) {
            video.currentTime = time;
            enviar({ tipo: 'pessoa_pulou', pos: time });
        }
    }, [enviar]);

    // Aplica de uma vez o pulo acumulado. Cada tecla mexer no currentTime
    // faria o HLS re-buscar segmento a segmento e travar a TV.
    const commitSeek = useCallback(() => {
        const video = videoRef.current;
        const target = seekTargetRef.current;
        seekTargetRef.current = null;
        if (seekCommitRef.current) {
            clearTimeout(seekCommitRef.current);
            seekCommitRef.current = null;
        }
        setSeekDisplay(null);
        if (video && target != null) {
            video.currentTime = target;
            enviar({ tipo: 'pessoa_pulou', pos: target });
        }
    }, [enviar]);

    /** Um passo de seek; martelar a tecla acelera 10s → 30s → 1min (item 37). */
    const nudgeSeek = useCallback((direction: -1 | 1) => {
        const video = videoRef.current;
        if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
        const now = Date.now();
        const accel = seekAccelRef.current;
        accel.count = now - accel.last < SEEK_REPEAT_MS ? accel.count + 1 : 1;
        accel.last = now;
        const step = accel.count > 10 ? SEEK_STEPS[2] : accel.count > 4 ? SEEK_STEPS[1] : SEEK_STEPS[0];
        const base = seekTargetRef.current ?? video.currentTime;
        const target = Math.max(0, Math.min(video.duration, base + direction * step));
        seekTargetRef.current = target;
        setSeekDisplay({ target, step });
        if (seekCommitRef.current) clearTimeout(seekCommitRef.current);
        seekCommitRef.current = setTimeout(commitSeek, SEEK_COMMIT_MS);
    }, [commitSeek]);

    // Sair do player no meio de um seek deixaria o timeout pendente
    useEffect(() => {
        return () => {
            if (seekCommitRef.current) clearTimeout(seekCommitRef.current);
        };
    }, []);

    // Teclas de mídia do controle (item 38). Registradas no boot do App via
    // tvinputdevice; sem este listener elas não faziam nada no player.
    useEffect(() => {
        if (!teclasAtivas) return;
        const handleMediaKeys = (event: KeyboardEvent) => {
            const video = videoRef.current;
            if (!video) return;
            const key = event.key || '';
            const code = event.keyCode;

            if (key === 'MediaPlayPause' || code === 10252) {
                event.preventDefault();
                togglePlay();
            } else if (key === 'MediaPlay' || code === 415) {
                event.preventDefault();
                if (!estaTocando()) togglePlay();
            } else if (key === 'MediaPause' || code === 19) {
                event.preventDefault();
                // A tecla dedicada pausa também a primeira carga (quer tocar), onde o OK vira play
                const st = estadoRef.current;
                if (st.fase === 'erro') return;
                if (estaTocando() || (st.fase === 'carregando' && st.quer === 'tocar')) pedirPausa();
            } else if (key === 'MediaStop' || code === 413) {
                event.preventDefault();
                handleClose();
            } else if (key === 'MediaRewind' || code === 412) {
                event.preventDefault();
                if (!isLiveContent) {
                    nudgeSeek(-1);
                    if (playerFocusRef.current === 'seekbar') resetHideControlsTimer();
                }
            } else if (key === 'MediaFastForward' || code === 417) {
                event.preventDefault();
                if (!isLiveContent) {
                    nudgeSeek(1);
                    if (playerFocusRef.current === 'seekbar') resetHideControlsTimer();
                }
            } else if (key === 'MediaTrackNext' || code === 10233) {
                event.preventDefault();
                if (canGoNext) onNextEpisode?.();
            } else if (key === 'MediaTrackPrevious' || code === 10232) {
                event.preventDefault();
                if (canGoPrevious) onPreviousEpisode?.();
            } else if (key === 'ColorF0Red' || code === 403) {
                // 🔴 volta ao canal ANTERIOR. O histórico de zapping já era
                // gravado desde a R4 e nunca tinha sido lido por ninguém.
                // Só na camada de controles: com o menu ⚙, a lista 📺 ou um
                // aviso por cima, trocar de canal por baixo bagunçaria o foco
                // dessas camadas.
                if (!canZap) return;
                if (playerFocusRef.current !== 'controls') return;
                // CH± ainda pendente (T002): o 🔴 desfaz o zapping e fica no
                // canal que está tocando — o mesmo fim de quando cada CH± já
                // trocava na hora. Sem isto saíam DUAS trocas e ganhava o CH±.
                if (zapTargetRef.current != null) {
                    event.preventDefault();
                    resetHideControlsTimer();
                    cancelZap();
                    return;
                }
                const anterior = zapHistory.previous();
                if (anterior != null && anterior !== currentChannelId) {
                    event.preventDefault();
                    resetHideControlsTimer();
                    onSwitchChannel?.(anterior);
                }
            }
        };
        window.addEventListener('keydown', handleMediaKeys);
        return () => window.removeEventListener('keydown', handleMediaKeys);
    }, [togglePlay, estaTocando, pedirPausa, estadoRef, handleClose, nudgeSeek, isLiveContent, canGoNext, canGoPrevious,
        onNextEpisode, onPreviousEpisode, canZap, currentChannelId, onSwitchChannel,
        resetHideControlsTimer, teclasAtivas, cancelZap]);

    // ----- Menu de opções (qualidade / áudio / legenda / stats) -----
    const openMenu = useCallback((id: MenuId) => {
        setMenu(id);
        setMenuIndex(0);
        setPlayerFocus('menu');
    }, []);

    const closeMenu = useCallback(() => {
        setMenu(null);
        setPlayerFocus('controls');
    }, []);

    const selectQuality = useCallback((index: number) => {
        if (index === -1) {
            setAutoQuality();
            qualityByContent.set(contentKey, null);
        } else {
            setQuality(index);
            // Lembra por ALTURA pra sobreviver à troca de variante (item 46)
            const level = qualityLevels.find(entry => entry.index === index);
            if (level) qualityByContent.set(contentKey, level.height);
        }
        closeMenu();
    }, [setQuality, setAutoQuality, closeMenu, contentKey, qualityLevels]);

    const toggleStats = useCallback(() => {
        setShowStats(prev => {
            statsOverlay.set(!prev);
            return !prev;
        });
    }, []);

    const currentAudioLabel = audioTracks.find(track => track.id === currentAudioTrack)?.label || '—';
    const currentSubLabel = currentSubtitleTrack >= 0
        ? (subtitleTracks.find(track => track.id === currentSubtitleTrack)?.label || t('vp_subs_on'))
        : t('vp_subs_off');

    // Itens do menu aberto. A raiz só mostra o que o stream realmente oferece —
    // linha morta em menu de TV é pior que ausência.
    const menuEntries = useMemo<MenuEntry[]>(() => {
        if (menu === 'root') {
            const entries: MenuEntry[] = [];
            if (qualityLevels.length > 0) {
                entries.push({
                    label: t('vp_quality'),
                    hint: isAutoQuality ? t('vp_auto') : (qualityLevels.find(l => l.index === currentQualityIndex)?.label || t('vp_auto')),
                    run: () => openMenu('quality'),
                });
            }
            if (audioTracks.length > 1) {
                entries.push({ label: t('vp_audio'), hint: currentAudioLabel, run: () => openMenu('audio') });
            }
            if (subtitleTracks.length > 0) {
                entries.push({ label: t('vp_subs'), hint: currentSubLabel, run: () => openMenu('subs') });
                entries.push({
                    label: t('vp_subsize'),
                    hint: t(SUBTITLE_SIZE_KEYS[subSize]),
                    run: () => openMenu('subsize'),
                });
            }
            entries.push({
                label: t('vp_stats'),
                hint: showStats ? t('vp_stats_on') : t('vp_subs_off'),
                run: toggleStats,
            });
            return entries;
        }
        if (menu === 'quality') {
            return [
                {
                    label: t('vp_auto'),
                    hint: isAutoQuality && currentQualityIndex >= 0
                        ? qualityLevels.find(l => l.index === currentQualityIndex)?.label
                        : undefined,
                    selected: isAutoQuality,
                    run: () => selectQuality(-1),
                },
                ...qualityLevels.map(level => ({
                    label: level.label,
                    hint: `${Math.round(level.bitrate / 1000)} kbps`,
                    selected: !isAutoQuality && currentQualityIndex === level.index,
                    run: () => selectQuality(level.index),
                })),
            ];
        }
        if (menu === 'audio') {
            return audioTracks.map(track => ({
                label: track.label,
                hint: track.lang,
                selected: track.id === currentAudioTrack,
                run: () => { setAudioTrack(track.id); closeMenu(); },
            }));
        }
        if (menu === 'subs') {
            return [
                {
                    label: t('vp_subs_off'),
                    selected: currentSubtitleTrack < 0,
                    run: () => { setSubtitleTrack(-1); closeMenu(); },
                },
                ...subtitleTracks.map(track => ({
                    label: track.label,
                    hint: track.lang,
                    selected: track.id === currentSubtitleTrack,
                    run: () => { setSubtitleTrack(track.id); closeMenu(); },
                })),
            ];
        }
        if (menu === 'subsize') {
            return SUBTITLE_SIZES.map(size => ({
                label: t(SUBTITLE_SIZE_KEYS[size]),
                selected: size === subSize,
                run: () => {
                    subtitleSizePref.set(size);
                    setSubSize(size);
                    closeMenu();
                },
            }));
        }
        return [];
    }, [menu, qualityLevels, isAutoQuality, currentQualityIndex, audioTracks, currentAudioTrack,
        subtitleTracks, currentSubtitleTrack, subSize, showStats, currentAudioLabel, currentSubLabel,
        openMenu, selectQuality, setAudioTrack, setSubtitleTrack, closeMenu, toggleStats, t]);

    // As listas vêm do useHls, que as ESVAZIA em todo reload() (retry,
    // watchdog de travamento, volta do standby) — não só na troca de canal.
    // Sem isto, o foco continuava em 'menu' com o overlay já fora da tela:
    // ↑↓ e OK mortos, e Voltar abrindo menu em vez de fechar o player.
    // Ajuste durante o render (mesmo padrão do lastSrc); effect com setState
    // é proibido pela regra react-hooks/set-state-in-effect.
    const [lastEntryCount, setLastEntryCount] = useState(menuEntries.length);
    if (menuEntries.length !== lastEntryCount) {
        setLastEntryCount(menuEntries.length);
        if (menuEntries.length === 0) {
            setMenu(null);
            setMenuIndex(0);
            if (playerFocus === 'menu') setPlayerFocus('controls');
        } else if (menuIndex > menuEntries.length - 1) {
            setMenuIndex(menuEntries.length - 1);
        }
    }

    // A lista rola com o foco: linha fora da janela é escolha às cegas
    useEffect(() => {
        if (!menu) return;
        containerRef.current?.querySelector('.quality-menu-item.focused')?.scrollIntoView?.({ block: 'nearest' });
    }, [menu, menuIndex]);

    const MENU_TITLES: Record<MenuId, string> = {
        root: t('vp_menu_root'),
        quality: t('vp_quality'),
        audio: t('vp_audio'),
        subs: t('vp_subs'),
        subsize: t('vp_subsize'),
    };

    // Execute focused control action
    const executeControlAction = useCallback(() => {
        // Foco órfão (o botão sumiu, ex.: golive) age como o play
        switch (getControlButtons().includes(focusedControl) ? focusedControl : 'play') {
            case 'prev':
                onPreviousEpisode?.();
                break;
            case 'play':
                togglePlay();
                break;
            case 'next':
                onNextEpisode?.();
                break;
            case 'options':
                openMenu('root');
                break;
            case 'golive':
                seekToLive();
                break;
            case 'channels':
                openZapList();
                break;
            case 'sleep':
                cycleSleep();
                break;
            case 'aspect':
                cycleAspect();
                break;
        }
    }, [focusedControl, getControlButtons, onPreviousEpisode, togglePlay, onNextEpisode, openMenu, openZapList, cycleSleep, cycleAspect, seekToLive]);

    // TV Navigation handler
    const handleNavigate = useCallback((direction: 'up' | 'down' | 'left' | 'right') => {
        if (stillWatching) return; // só OK (continuar) ou Voltar (sair)
        // Só sequestra as setas quando NÃO há camada aberta. O menu ⚙ e a lista
        // 📺 desenham ACIMA do erro (z-index 100 contra 50) e continuam
        // visíveis e operáveis; com um `if (error) return` seco, ↑↓← morriam
        // sob um menu que o usuário está enxergando.
        if (error && playerFocus !== 'menu' && playerFocus !== 'zap-list') return;
        resetHideControlsTimer();

        if (playerFocus === 'zap-list') {
            const total = channelList?.length || 0;
            // Qualquer seta (mesmo na ponta, sem mudar a linha) cancela o "OK troca"
            setVariantePendente(null);
            // Voltar pro D-pad descarta um número digitado (T004): sem isso o
            // foco seria puxado pro número segundos depois de o usuário andar
            if (direction === 'up' || direction === 'down') setDigitBuffer('');
            if (direction === 'up') {
                setZapIndex(prev => Math.max(0, prev - 1));
            } else if (direction === 'down') {
                setZapIndex(prev => Math.min(total - 1, prev + 1));
            } else if (direction === 'left') {
                closeZapList();
            }
        } else if (playerFocus === 'menu') {
            const total = menuEntries.length;
            if (direction === 'up') {
                setMenuIndex(prev => Math.max(0, prev - 1));
            } else if (direction === 'down') {
                setMenuIndex(prev => Math.min(total - 1, prev + 1));
            } else if (direction === 'left') {
                // ← volta pra raiz (ou fecha, se já está nela)
                if (menu && menu !== 'root') openMenu('root'); else closeMenu();
            }
        } else if (playerFocus === 'seekbar') {
            // Barra focada: ←→ pulam com aceleração, ↓ volta pros botões
            if (direction === 'left') nudgeSeek(-1);
            else if (direction === 'right') nudgeSeek(1);
            else if (direction === 'down') {
                commitSeek();
                setPlayerFocus('controls');
            }
        } else {
            // ↑ sobe pra barra de progresso (só VOD tem barra)
            if (direction === 'up' && !isLiveContent && duration > 0) {
                setPlayerFocus('seekbar');
                return;
            }
            // Navigate controls with left/right
            if (direction === 'left' || direction === 'right') {
                const buttons = getControlButtons();
                // Botão focado pode ter sumido (ex.: golive após voltar ao
                // vivo) — reancora no play em vez de cair no índice 0
                const rawIndex = buttons.indexOf(focusedControl);
                const currentIndex = rawIndex === -1 ? buttons.indexOf('play') : rawIndex;
                if (direction === 'left') {
                    const newIndex = Math.max(0, currentIndex - 1);
                    setFocusedControl(buttons[newIndex]);
                } else {
                    const newIndex = Math.min(buttons.length - 1, currentIndex + 1);
                    setFocusedControl(buttons[newIndex]);
                }
            }
        }
    }, [playerFocus, menu, menuEntries.length, channelList?.length, focusedControl, getControlButtons,
        resetHideControlsTimer, closeZapList, openMenu, closeMenu, nudgeSeek, commitSeek, isLiveContent,
        duration, stillWatching, error]);

    const handleEnter = useCallback(() => {
        if (stillWatching) {
            confirmStillWatching();
            return;
        }
        // Com a tela de erro no ar, OK é "tentar de novo" — o único botão
        // que existia ali era de mouse, e a TV não tem mouse. Mas se houver
        // camada aberta por cima, o OK é dela: quem está olhando o menu espera
        // que o OK escolha o item focado, não que recarregue o stream.
        if (error && playerFocus !== 'menu' && playerFocus !== 'zap-list') {
            tentarDeNovo();
            return;
        }
        // Número + OK na barra: o OK confirma o número agora, como na lista de
        // canais. Pausar o canal por baixo deixava 'Pausado' junto do aviso
        if (playerFocus === 'controls' && digitBuffer) {
            const num = Number(digitBuffer);
            const index = indiceDoNumero(channelList, num);
            const variante = index < 0 ? indiceDoNumero(variantesDaLista, num) : -1;
            setDigitBuffer('');
            if (index < 0 && variante < 0) setAvisoNumero(num);
            else onSwitchChannel?.((index >= 0 ? channelList![index] : variantesDaLista![variante]).stream_id);
            return;
        }
        // Com a barra escondida, o primeiro OK só TRAZ os controles de volta.
        // Executar o botão que por acaso estava focado fechava o player na
        // cara de quem só queria ver a barra.
        if (!showControls && playerFocus === 'controls') {
            resetHideControlsTimer();
            return;
        }
        resetHideControlsTimer();

        if (playerFocus === 'zap-list') {
            // OK com número ainda na tela (T004) confirma o NÚMERO, não a
            // linha acesa: quem digita 33 e aperta OK quer o 33. Número que
            // não existe só some — trocar pra linha acesa seria um canal que
            // ninguém pediu.
            const num = Number(digitBuffer);
            const alvo = digitBuffer ? indiceDoNumero(channelList, num) : zapIndex;
            // Variante escondida pelo agrupamento: digitada agora ou já avisada
            const idVariante = digitBuffer
                ? (alvo < 0 ? variantesDaLista?.[indiceDoNumero(variantesDaLista, num)]?.stream_id ?? null : null)
                : variantePendente?.id ?? null;
            if (digitBuffer && alvo < 0 && idVariante == null) setAvisoNumero(num);
            setDigitBuffer('');
            const channel = channelList?.[alvo];
            if (idVariante != null) {
                setVariantePendente(null);
                onSwitchChannel?.(idVariante);
                closeZapList();
            } else if (channel) {
                onSwitchChannel?.(channel.stream_id);
                closeZapList();
            }
        } else if (playerFocus === 'menu') {
            menuEntries[menuIndex]?.run();
        } else if (playerFocus === 'seekbar') {
            // OK confirma o pulo pendente e devolve o foco aos botões, como diz a
            // dica. Deixá-lo na barra mantinha os controles na frente do filme
            // para sempre e fazia o OK seguinte pausar sem a pessoa ver o botão
            commitSeek();
            setPlayerFocus('controls');
        } else {
            executeControlAction();
        }
    }, [playerFocus, menuIndex, menuEntries, executeControlAction, resetHideControlsTimer,
        channelList, variantesDaLista, variantePendente, zapIndex, onSwitchChannel, closeZapList, commitSeek, digitBuffer,
        stillWatching, confirmStillWatching, showControls, error, tentarDeNovo]);

    const handleBack = useCallback(() => {
        if (stillWatching) {
            handleClose();
            return;
        }
        // Idem para o Voltar: com o menu aberto ele FECHA O MENU (o degrau de
        // sempre, tratado logo abaixo). Fechar o player inteiro aqui perdia o
        // canal sem que o usuário tivesse pedido isso — ele só queria sair da
        // camada que abriu.
        if (error && onClose && playerFocus !== 'menu' && playerFocus !== 'zap-list') {
            handleClose();
            return;
        }
        if (playerFocus === 'zap-list') {
            closeZapList();
        } else if (playerFocus === 'menu') {
            // Voltar sobe um nível antes de fechar — submenu não pode
            // jogar o usuário direto pra fora do player
            if (menu && menu !== 'root') openMenu('root');
            else closeMenu();
        } else if (playerFocus === 'seekbar') {
            commitSeek();
            setPlayerFocus('controls');
            // Sem isto a barra ficava na tela pra sempre: o effect do auto-hide
            // não re-arma sozinho quando só o playerFocus muda
            resetHideControlsTimer();
        } else if (onClose) {
            handleClose();
        }
    }, [playerFocus, closeZapList, closeMenu, openMenu, menu, commitSeek, handleClose, onClose,
        stillWatching, resetHideControlsTimer, error]);

    // TV Navigation hook
    useTVNavigation({
        onNavigate: handleNavigate,
        onEnter: handleEnter,
        onBack: handleBack,
        enabled: teclasAtivas
    });

    const handleProgressClick = (e: React.MouseEvent<HTMLDivElement>) => {
        if (isLive || contentType === 'live') return;
        const rect = e.currentTarget.getBoundingClientRect();
        const clickPosition = (e.clientX - rect.left) / rect.width;
        seek(clickPosition * duration);
    };

    const handleProgressHover = (e: React.MouseEvent<HTMLDivElement>) => {
        if (isLive || contentType === 'live' || !progressRef.current) return;
        const rect = progressRef.current.getBoundingClientRect();
        const position = (e.clientX - rect.left) / rect.width;
        setHoverPosition(e.clientX - rect.left);
        setHoverTime(position * duration);
    };

    // Helpers
    const formatTime = (seconds: number): string => {
        if (!isFinite(seconds)) return '0:00';
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = Math.floor(seconds % 60);
        if (h > 0) {
            return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
        }
        return `${m}:${s.toString().padStart(2, '0')}`;
    };

    const percentage = (value: number, total: number): number => {
        return total > 0 ? (value / total) * 100 : 0;
    };

    const getCurrentQualityLabel = (): string => {
        if (isAutoQuality) {
            const current = qualityLevels.find(l => l.index === currentQualityIndex);
            return current ? t('vp_auto_cur', { label: current.label }) : t('vp_auto');
        }
        const level = qualityLevels.find(l => l.index === currentQualityIndex);
        return level?.label || t('vp_auto');
    };

    // Com a lista 📺 aberta o título e a barra saem do desenho (sem mexer em
    // showControls): ficavam por cima da lista e cada seta os reacendia
    const barraVisivel = showControls && playerFocus !== 'zap-list';
    // Um só foco aceso: com a tela de erro o OK é "Tentar de novo"
    const focoEfetivo: ControlButton = getControlButtons().includes(focusedControl) ? focusedControl : 'play';
    const botaoFocado = (botao: ControlButton) => focoEfetivo === botao && playerFocus === 'controls' && !error;
    // Arquivo da TV ao vivo: ⏮/⏭ levam a outro programa do canal, não a episódio
    const ehArquivoDoCanal = !!logo || !!contentKey?.startsWith('live-');
    // Aviso do OSD: número que não existe, ou a variante escondida que o OK vai abrir
    const textoDoAviso = avisoNumero != null
        ? t('vp_chan_missing', { n: avisoNumero })
        : (playerFocus === 'zap-list' && variantePendente
            ? t('vp_chan_variant', { n: variantePendente.num, name: variantePendente.nome })
            : null);
    const etiquetaDoBotao = (botao: ControlButton): string => {
        switch (botao) {
            case 'prev': return ehArquivoDoCanal ? t('vp_lbl_prev_prog') : t('vp_lbl_prev_ep');
            case 'play': return mostraPausa ? t('vp_lbl_pause') : t('vp_lbl_play');
            case 'golive': return t('vp_lbl_golive');
            case 'next': return ehArquivoDoCanal ? t('vp_lbl_next_prog') : t('vp_lbl_next_ep');
            case 'options': {
                const itens = [
                    qualityLevels.length > 0 && t('vp_lbl_opt_quality'),
                    audioTracks.length > 1 && t('vp_lbl_opt_audio'),
                    subtitleTracks.length > 0 && t('vp_lbl_opt_subs'),
                ].filter(Boolean);
                return itens.length ? t('vp_lbl_options_with', { lista: itens.join(', ') }) : t('vp_lbl_options');
            }
            case 'channels': return t('vp_lbl_channels');
            case 'sleep': return sleepRemainingMin != null ? t('vp_lbl_sleep_on', { n: sleepRemainingMin }) : t('vp_lbl_sleep_off');
            case 'aspect': return t('vp_lbl_aspect', { modo: t(ASPECT_KEYS[aspectMode]) });
        }
    };

    return (
        <div
            ref={containerRef}
            className="video-player-container"
            onMouseMove={resetHideControlsTimer}
        >
            {/* Só mouse: o ✕ não está na fileira de setas, a saída no controle é o Voltar */}
            {onClose && barraVisivel && (
                <button
                    className="video-player-close"
                    onClick={handleClose}
                    aria-label={t('vp_lbl_close_player')}
                >
                    ✕
                </button>
            )}

            {/* Title */}
            {title && barraVisivel && (
                <div className="video-player-title">{title}</div>
            )}

            {/* Video Wrapper */}
            <div className="video-wrapper">
                {/* Proporção via classes (o CSS base usa !important; style
                    inline sem !important perderia — achado da revisão) */}
                <video
                    ref={videoRef}
                    className={`video-element aspect-${aspectMode} sub-${subSize} ${isRadio ? 'radio-hidden' : ''}`}
                    poster={isRadio || logoDoCanal ? undefined : poster}
                    onClick={togglePlay}
                    playsInline
                />
                {/* Modo rádio (item 13): sem imagem no stream — logo + relógio */}
                {isRadio && (
                    <div className="radio-stage">
                        <LogoCanal src={poster} alt={title || t('vp_radio')} className="radio-logo" classeVazio="radio-logo radio-logo-fallback" vazio="📻" />
                        <div className="radio-name">{title}</div>
                        <RadioClock />
                        <div className="radio-hint">{loading && !error ? t('vp_loading') : t('vp_radio_hint')}</div>
                    </div>
                )}
            </div>

            {/* Aviso "a seguir" perto do fim do programa (item 9) */}
            {nextSoon && !showControls && liveEpg?.now && (
                <div className="next-soon-banner">
                    {t('vp_next_in', { min: Math.max(1, Math.ceil((liveEpg.now.end - Date.now()) / 60000)), title: nextSoon.title })}
                </div>
            )}

            {/* Onde eu caí? (banner curto na troca de canal) */}
            {canZap && zapBanner && !showControls && playerFocus !== 'zap-list' && (
                <div className="zap-banner">
                    {zapBanner.num != null && <span className="zap-banner-num">{zapBanner.num}</span>}
                    <span className="zap-banner-name">{zapBanner.name}</span>
                </div>
            )}

            {/* Canal-alvo do CH+/CH− enquanto a tecla não assenta (T002) */}
            {canZap && zapPreview && (
                <div className="zap-banner zap-banner-alvo">
                    {zapPreview.num != null && <span className="zap-banner-num">{zapPreview.num}</span>}
                    <span className="zap-banner-name">{zapPreview.name}</span>
                </div>
            )}

            {/* OSD do digit-jump (troca de canal por número) */}
            {digitBuffer && (
                <div className="digit-osd">{digitBuffer}</div>
            )}
            {!digitBuffer && textoDoAviso && (
                <div className="digit-osd digit-osd-aviso" role="status">{textoDoAviso}</div>
            )}

            {/* Overlay de zapping (lista de canais) */}
            {playerFocus === 'zap-list' && channelList && channelList.length > 0 && (() => {
                const half = Math.floor(ZAP_WINDOW / 2);
                const start = Math.max(0, Math.min(zapIndex - half, channelList.length - ZAP_WINDOW));
                const visible = channelList.slice(start, start + ZAP_WINDOW);
                return (
                    <div className="zap-overlay">
                        <div className="zap-overlay-header">{t('vp_zap_title')}</div>
                        <div className="zap-overlay-list">
                            {visible.map((channel, i) => {
                                const realIndex = start + i;
                                return (
                                    <div
                                        key={channel.stream_id}
                                        className={`zap-item ${realIndex === zapIndex ? 'focused' : ''} ${channel.stream_id === currentChannelId ? 'current' : ''}`}
                                        onClick={() => {
                                            onSwitchChannel?.(channel.stream_id);
                                            closeZapList();
                                        }}
                                    >
                                        {channel.num != null && <span className="zap-num">{channel.num}</span>}
                                        <span className="zap-name">
                                            {channel.name}
                                            {realIndex === zapIndex && zapEpg?.id === channel.stream_id && (
                                                <span className="zap-epg-now">{t('vp_zap_now', { title: zapEpg.title })}</span>
                                            )}
                                        </span>
                                        {channel.stream_id === currentChannelId && <span className="zap-playing">▶</span>}
                                    </div>
                                );
                            })}
                        </div>
                        <div className="zap-overlay-hint">{t('vp_zap_hint')}</div>
                    </div>
                );
            })()}

            {/* Ainda está assistindo? (item 51) */}
            {stillWatching && (
                <div className="still-watching">
                    <div className="still-watching-title">{t('vp_still_title')}</div>
                    <div className="still-watching-sub">
                        {t('vp_still_sub', { n: AUTO_EPISODE_LIMIT })}
                    </div>
                    <button className="still-watching-btn" onClick={confirmStillWatching}>
                        {t('vp_still_continue')}
                    </button>
                    <div className="still-watching-hint">{t('vp_still_hint')}</div>
                </div>
            )}

            {fimAviso && (
                <div className="still-watching">
                    <div className="still-watching-title">{t('vp_fim_title')}</div>
                    <div className="still-watching-hint">{t('vp_fim_hint')}</div>
                </div>
            )}

            {/* Pulo acumulado do seek por D-pad (item 37) */}
            {seekDisplay && (
                <div className="seek-osd">
                    <span className="seek-osd-target">{formatTime(seekDisplay.target)}</span>
                    <span className="seek-osd-step">{t('vp_seek_step', { s: seekDisplay.step })}</span>
                </div>
            )}

            {/* Estatísticas do stream (item 48) */}
            {showStats && stats && (
                <div className="stats-overlay">
                    <div>{stats.width}×{stats.height}</div>
                    <div>{stats.bitrate > 0 ? `${Math.round(stats.bitrate / 1000)} kbps` : '— kbps'}</div>
                    <div>buffer {stats.buffer.toFixed(1)}s</div>
                    <div>drops {stats.dropped}</div>
                </div>
            )}

            {/* Central Play Button */}
            {!playing && !loading && !error && !seekDisplay && (
                <div className="central-play-button" onClick={togglePlay}>
                    <div className="central-play-icon">
                        <FaPlay />
                    </div>
                </div>
            )}

            {/* Loading Spinner */}
            {loading && !error && !isRadio && !reconnecting && (
                <div className="video-player-loading">
                    {logoDoCanal && !jaTocou && (
                        <>
                            <LogoCanal src={logoDoCanal} alt="" className="loading-logo" classeVazio="loading-logo loading-logo-fallback" vazio="📺" />
                            {title && <div className="loading-nome">{title}</div>}
                        </>
                    )}
                    <div className="modern-spinner">
                        <div className="spinner-ring"></div>
                        <div className="spinner-ring"></div>
                        <div className="spinner-ring"></div>
                    </div>
                    <span className="loading-text">{t('vp_loading')}</span>
                </div>
            )}

            {/* Pausado no ao vivo (item 8) */}
            {emReplay && !playing && vista.quer === 'pausar' && (
                <div className="paused-live-badge">
                    {t('vp_paused_live')}
                </div>
            )}

            {aviso && !error && !reconnecting && (
                <div className="paused-live-badge">⏸ {aviso}</div>
            )}

            {/* Reconectando (R1 item 44) */}
            {reconnecting && !error && (
                <div className="reconnect-overlay">
                    {t('vp_reconnecting', { n: reconnectAttempt, max: MAX_RECONNECT_ATTEMPTS })}
                </div>
            )}

            {/* Error State */}
            {error && (
                <div className="video-player-error">
                    <p>⚠️ {error}</p>
                    <div className="video-player-error-actions">
                        <button className={playerFocus === 'menu' || playerFocus === 'zap-list' ? undefined : 'tv-focused'} onClick={tentarDeNovo}>{t('vp_retry')}</button>
                        {onClose && <button onClick={handleClose}>{t('vp_close')}</button>}
                    </div>
                </div>
            )}

            {/* Menu de opções (qualidade / áudio / legendas / stats) */}
            {menu && menuEntries.length > 0 && (
                <div className="quality-menu">
                    <div className="quality-menu-header">
                        <FaCog /> <span>{MENU_TITLES[menu]}</span>
                    </div>
                    <div className="quality-menu-items">
                        {menuEntries.map((entry, index) => (
                            <div
                                key={`${entry.label}-${index}`}
                                className={`quality-menu-item ${menuIndex === index ? 'focused' : ''} ${entry.selected ? 'selected' : ''}`}
                                onClick={entry.run}
                            >
                                {entry.label}
                                {entry.hint && <span className="quality-bitrate">{entry.hint}</span>}
                            </div>
                        ))}
                    </div>
                    <div className="quality-menu-hint">{t('vp_menu_hint')}</div>
                </div>
            )}

            {/* Controls */}
            <div className={`video-player-controls ${barraVisivel ? 'visible' : 'hidden'}`}>
                {/* Nome e estado do botão focado: os botões são só desenho (item 38) */}
                {barraVisivel && playerFocus === 'controls' && !error && (
                    <div className={`controls-etiqueta ${['options', 'channels', 'sleep', 'aspect'].includes(focoEfetivo) ? 'controls-etiqueta-dir' : ''}`}>{etiquetaDoBotao(focoEfetivo)}</div>
                )}
                {/* Mini-EPG (live) */}
                {isLiveContent && liveEpg?.now && (
                    <div className="player-mini-epg">
                        <div className="mini-epg-row">
                            <span className="mini-epg-title">{liveEpg.now.title}</span>
                            <span className="mini-epg-time">
                                {formatClock(liveEpg.now.start)} – {formatClock(liveEpg.now.end)}
                            </span>
                        </div>
                        <div className="mini-epg-progress">
                            <div
                                className="mini-epg-progress-fill"
                                style={{ width: `${epgProgressPct(liveEpg.now)}%` }}
                            />
                        </div>
                        {liveEpg.next && (
                            <div className="mini-epg-next">{t('vp_next', { title: liveEpg.next.title })}</div>
                        )}
                    </div>
                )}

                {/* Progress Bar (VOD only) */}
                {!isLive && contentType !== 'live' && (
                    <div
                        ref={progressRef}
                        className={`progress-container ${playerFocus === 'seekbar' && !error ? 'seek-focused' : ''}`}
                        onClick={handleProgressClick}
                        onMouseMove={handleProgressHover}
                        onMouseLeave={() => setHoverTime(null)}
                    >
                        {playerFocus === 'seekbar' && !error && (
                            <div className="seek-hint">{t('vp_seek_hint')}</div>
                        )}
                        {hoverTime !== null && (
                            <div
                                className="time-preview-tooltip"
                                style={{ left: `${hoverPosition}px` }}
                            >
                                {formatTime(hoverTime)}
                            </div>
                        )}
                        <div className="progress-bar">
                            <div
                                className="progress-buffered"
                                style={{ width: `${percentage(buffered, duration)}%` }}
                            />
                            <div
                                className="progress-played"
                                style={{ width: `${percentage(seekDisplay?.target ?? currentTime, duration)}%` }}
                            />
                            <div
                                className="progress-handle"
                                style={{ left: `${percentage(seekDisplay?.target ?? currentTime, duration)}%` }}
                            />
                        </div>
                    </div>
                )}

                {/* Controls Row */}
                <div className="controls-row">
                    <div className="controls-left">
                        {/* Previous Episode */}
                        {canGoPrevious && onPreviousEpisode && (
                            <button
                                className={`control-btn ${botaoFocado('prev') ? 'focused' : ''}`}
                                onClick={onPreviousEpisode}
                                aria-label={etiquetaDoBotao('prev')}
                            >
                                <FaStepBackward />
                            </button>
                        )}

                        {/* Play/Pause */}
                        <button
                            className={`control-btn ${botaoFocado('play') ? 'focused' : ''}`}
                            onClick={togglePlay}
                            aria-label={etiquetaDoBotao('play')}
                        >
                            {mostraPausa ? <FaPause /> : <FaPlay />}
                        </button>

                        {/* Next Episode */}
                        {canGoNext && onNextEpisode && (
                            <button
                                className={`control-btn ${botaoFocado('next') ? 'focused' : ''}`}
                                onClick={onNextEpisode}
                                aria-label={etiquetaDoBotao('next')}
                            >
                                <FaStepForward />
                            </button>
                        )}

                        {/* Time / Live Badge */}
                        {isLiveContent ? (
                            isBehindLive ? (
                                <button
                                    className={`live-badge live-badge-behind ${botaoFocado('golive') ? 'focused' : ''}`}
                                    onClick={seekToLive}
                                >
                                    <span className="live-dot" />
                                    {/* Texto solto vira item flex anônimo e o
                                        fallback de gap não o alcança */}
                                    <span>{t('vp_golive')}</span>
                                </button>
                            ) : (
                                <span className="live-badge">
                                    <span className="live-dot" />
                                    <span>{t('vp_live')}</span>
                                </span>
                            )
                        ) : (
                            <span className="time-display">
                                {formatTime(currentTime)} / {formatTime(duration)}
                            </span>
                        )}
                    </div>

                    <div className="controls-right">
                        {/* Options Button (qualidade, áudio, legendas, stats) */}
                        <button
                            className={`control-btn quality-btn ${botaoFocado('options') ? 'focused' : ''}`}
                            onClick={() => openMenu('root')}
                            title={t('vp_tip_options')}
                            aria-label={t('vp_tip_options')}
                        >
                            <FaCog />
                            {qualityLevels.length > 0 && (
                                <span className="quality-label">{getCurrentQualityLabel()}</span>
                            )}
                        </button>

                        {/* Channel List Button (live) */}
                        {canZap && (
                            <button
                                className={`control-btn ${botaoFocado('channels') ? 'focused' : ''}`}
                                onClick={openZapList}
                                title={t('vp_tip_channels')}
                                aria-label={t('vp_tip_channels')}
                            >
                                <FaListUl />
                            </button>
                        )}

                        {/* Sleep Timer Button */}
                        <button
                            className={`control-btn ${sleepUntil ? 'active' : ''} ${botaoFocado('sleep') ? 'focused' : ''}`}
                            onClick={cycleSleep}
                            title={t('vp_tip_sleep')}
                            aria-label={etiquetaDoBotao('sleep')}
                        >
                            <FaMoon />
                            {sleepRemainingMin != null && (
                                <span className="quality-label">{sleepRemainingMin}m</span>
                            )}
                        </button>

                        {/* Aspect Ratio Button */}
                        <button
                            className={`control-btn ${botaoFocado('aspect') ? 'focused' : ''}`}
                            onClick={cycleAspect}
                            title={t('vp_tip_aspect')}
                            aria-label={etiquetaDoBotao('aspect')}
                        >
                            <FaExpand />
                            {aspectMode !== 'original' && (
                                <span className="quality-label">{t(ASPECT_KEYS[aspectMode])}</span>
                            )}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
