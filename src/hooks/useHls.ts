// useHls hook - Manages HLS.js for streaming playback with quality selection
import { useEffect, useRef, useCallback, useState, type MutableRefObject, type RefObject } from 'react';
import Hls from 'hls.js';
import { qualityCap } from '../services/playerPrefs';
import { playbackPrefs } from '../services/playbackPrefs';

export interface QualityLevel {
    index: number;
    height: number;
    width: number;
    bitrate: number;
    label: string;
}

export type { StreamErrorCause } from '../services/playerDecisions';
import { classificarHls, chooseCappedLevel } from '../services/playerDecisions';
import type { StreamErrorCause } from '../services/playerDecisions';
import { tt } from '../i18n';

/** O que o hls.js diz à máquina de reconexão (ela decide tudo; este hook só traduz). */
export type EventoHls =
    | { tipo: 'byte'; trecho?: boolean }
    | { tipo: 'falha'; causa: StreamErrorCause; hls: true }
    /** Trecho que chegou mas não é vídeo (página de bloqueio, trecho ilegível): não fatal no hls.js. */
    | { tipo: 'trecho_ilegivel' };

/** Faixa embutida no stream (áudio ou legenda) — itens 39 e 40 */
export interface MediaTrack {
    id: number;
    label: string;
    lang?: string;
}

/** AudioTrackList do <video>: só algumas TVs expõem (Chrome e o Tizen antigo, não). */
interface AudioTrackDoVideo { enabled: boolean; label?: string; language?: string }
interface AudioTrackListDoVideo {
    length: number;
    [indice: number]: AudioTrackDoVideo;
    addEventListener?: (tipo: string, ouvinte: () => void) => void;
    removeEventListener?: (tipo: string, ouvinte: () => void) => void;
}
const faixasDeAudioDoVideo = (video: HTMLVideoElement): AudioTrackListDoVideo | null => {
    const lista = (video as unknown as { audioTracks?: AudioTrackListDoVideo }).audioTracks;
    return lista && typeof lista.length === 'number' ? lista : null;
};

interface UseHlsOptions {
    src: string;
    videoRef: RefObject<HTMLVideoElement | null>;
    /** Tudo o que o hls.js informa (byte, falha fatal, trecho ilegível) vai para a máquina de reconexão */
    onEvento?: (evento: EventoHls) => void;
    /** false = a máquina mandou não carregar (tela apagada): destrói o pipeline e não cria outro */
    ativo?: boolean;
    /** Live usa buffers menores — TVs Tizen antigas têm ~1GB de RAM */
    isLive?: boolean;
}

interface UseHlsReturn {
    hlsRef: MutableRefObject<Hls | null>;
    cleanup: () => void;
    /** Re-inicializa o pipeline do zero (mesmo src) — usado pelo retry */
    reload: () => void;
    qualityLevels: QualityLevel[];
    currentQualityIndex: number;
    setQuality: (index: number) => void;
    isAutoQuality: boolean;
    setAutoQuality: () => void;
    /** Faixas de áudio embutidas (dublado/original/SAP) — item 39 */
    audioTracks: MediaTrack[];
    currentAudioTrack: number;
    setAudioTrack: (id: number) => void;
    /** Legendas embutidas; -1 = desligadas — item 40 */
    subtitleTracks: MediaTrack[];
    currentSubtitleTrack: number;
    setSubtitleTrack: (id: number) => void;
}

export function useHls({
    src,
    videoRef,
    onEvento,
    isLive = false,
    ativo = true
}: UseHlsOptions): UseHlsReturn {
    const hlsRef = useRef<Hls | null>(null);
    const srcRef = useRef<string>('');
    const onEventoRef = useRef(onEvento);
    // Escolha manual de faixa precisa sobreviver ao reload() (retry, watchdog,
    // volta do standby): o pipeline é recriado do zero e o hls.js reescolhe a
    // faixa default. Amarrada ao src pra NÃO vazar pro canal seguinte.
    const preferredTracksSrcRef = useRef<string>('');
    const preferredAudioRef = useRef<number | null>(null);
    const preferredSubtitleRef = useRef<number | null>(null);

    // Re-init sob demanda (retry/watchdog): bump re-roda o effect principal
    const [reloadTick, setReloadTick] = useState(0);

    // Quality state
    const [qualityLevels, setQualityLevels] = useState<QualityLevel[]>([]);
    const [currentQualityIndex, setCurrentQualityIndex] = useState(-1); // -1 = auto
    const [isAutoQuality, setIsAutoQuality] = useState(true);

    // Faixas embutidas (itens 39/40)
    const [audioTracks, setAudioTracks] = useState<MediaTrack[]>([]);
    const [currentAudioTrack, setCurrentAudioTrack] = useState(-1);
    const [subtitleTracks, setSubtitleTracks] = useState<MediaTrack[]>([]);
    const [currentSubtitleTrack, setCurrentSubtitleTrack] = useState(-1);

    const destroyHlsInstance = useCallback(() => {
        if (hlsRef.current) {
            hlsRef.current.destroy();
            hlsRef.current = null;
        }
    }, []);

    useEffect(() => {
        onEventoRef.current = onEvento;
    }, [onEvento]);

    const cleanup = useCallback(() => {
        destroyHlsInstance();
        setQualityLevels([]);
        setCurrentQualityIndex(-1);
        setIsAutoQuality(true);
        setAudioTracks([]);
        setCurrentAudioTrack(-1);
        setSubtitleTracks([]);
        setCurrentSubtitleTrack(-1);
    }, [destroyHlsInstance]);

    const reload = useCallback(() => {
        srcRef.current = ''; // fura o guard de mesmo-src
        setReloadTick(t => t + 1);
    }, []);

    // Set quality level
    const setQuality = useCallback((index: number) => {
        if (hlsRef.current) {
            hlsRef.current.currentLevel = index;
            setCurrentQualityIndex(index);
            setIsAutoQuality(index === -1);
        }
    }, []);

    // Set auto quality
    const setAutoQuality = useCallback(() => {
        if (hlsRef.current) {
            hlsRef.current.currentLevel = -1;
            setCurrentQualityIndex(-1);
            setIsAutoQuality(true);
        }
    }, []);

    // Troca a faixa de áudio (dublado ↔ original)
    const setAudioTrack = useCallback((id: number) => {
        if (!hlsRef.current) {
            // Arquivo direto (filme/episódio): liga a faixa pelo próprio <video>
            const video = videoRef.current;
            const lista = video ? faixasDeAudioDoVideo(video) : null;
            if (!lista || id < 0 || id >= lista.length) return;
            preferredAudioRef.current = id;
            for (let i = 0; i < lista.length; i++) lista[i].enabled = i === id;
            setCurrentAudioTrack(id);
            return;
        }
        preferredAudioRef.current = id;
        hlsRef.current.audioTrack = id;
        setCurrentAudioTrack(id);
    }, [videoRef]);

    // -1 desliga a legenda. subtitleDisplay tem que acompanhar: só mudar o
    // índice deixa a faixa selecionada porém invisível em algumas builds.
    const setSubtitleTrack = useCallback((id: number) => {
        if (!hlsRef.current) return;
        preferredSubtitleRef.current = id;
        hlsRef.current.subtitleDisplay = id >= 0;
        hlsRef.current.subtitleTrack = id;
        setCurrentSubtitleTrack(id);
    }, []);

    // Helper to create quality label
    const getQualityLabel = (height: number, bitrate = 0): string => {
        // Playlist de mídia única (o caso mais comum em Xtream) não declara
        // RESOLUTION — "0p" no menu não diz nada a ninguém
        if (!height) return bitrate > 0 ? `${Math.round(bitrate / 1000)} kbps` : tt('vp_quality_default');
        if (height >= 2160) return '4K';
        if (height >= 1440) return '1440p';
        if (height >= 1080) return '1080p';
        if (height >= 720) return '720p';
        if (height >= 480) return '480p';
        if (height >= 360) return '360p';
        return `${height}p`;
    };

    useEffect(() => {
        const video = videoRef.current;
        if (!video || !src) return;
        if (!ativo) {
            destroyHlsInstance();
            srcRef.current = '';
            return;
        }

        // Avoid re-initializing if same src
        if (srcRef.current === src && hlsRef.current) {
            return;
        }

        // Cleanup previous instance
        destroyHlsInstance();
        // Conteúdo diferente = escolhas anteriores não valem mais. reload()
        // mantém o mesmo src, então a preferência sobrevive a ele de propósito.
        if (preferredTracksSrcRef.current !== src) {
            preferredTracksSrcRef.current = src;
            preferredAudioRef.current = null;
            preferredSubtitleRef.current = null;
        }
        srcRef.current = src;
        let soltarFaixasDoArquivo: (() => void) | null = null;

        // Reset video state
        video.pause();
        video.src = '';
        video.removeAttribute('src');
        video.load();

        // Check if source is HLS
        const isHls = src.includes('.m3u8');
        if (isHls) {
            if (Hls.isSupported()) {
                // Live usa buffers curtos: 90s de back-buffer em RAM derruba
                // TVs Tizen antigas (OOM). VOD mantém buffer maior pra seek.
                // O perfil de buffer é escolhido nas Configurações (item 66);
                // 'equilibrado' reproduz exatamente os valores anteriores
                const buffers = playbackPrefs.buffers();
                const seconds = isLive ? buffers.live : buffers.vod;
                const maxSeconds = isLive ? buffers.maxLive : buffers.maxVod;
                const hls = new Hls({
                    enableWorker: true,
                    lowLatencyMode: false,
                    backBufferLength: isLive ? seconds : seconds + 30,
                    maxBufferLength: seconds,
                    maxMaxBufferLength: maxSeconds,
                    // Teto em BYTES além dos segundos: stream 4K de bitrate
                    // alto estourava a RAM de TVs de 1GB só com o buffer
                    maxBufferSize: seconds * 1000 * 1000,
                    startLevel: -1, // Auto quality selection
                });

                hls.loadSource(src);
                hls.attachMedia(video);

                // Legenda só aparece quando o usuário escolhe (item 40)
                hls.subtitleDisplay = false;

                // Faixas de áudio embutidas (item 39)
                hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_event, data) => {
                    setAudioTracks(data.audioTracks.map((track, index) => ({
                        id: index,
                        label: track.name || track.lang || tt('vp_track_n', { n: index + 1 }),
                        lang: track.lang,
                    })));
                    // Reconexão não pode desfazer o "Dublado" que o usuário escolheu
                    const wanted = preferredAudioRef.current;
                    if (wanted != null && wanted >= 0 && wanted < data.audioTracks.length) {
                        hls.audioTrack = wanted;
                        setCurrentAudioTrack(wanted);
                    } else {
                        setCurrentAudioTrack(hls.audioTrack);
                    }
                });
                hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_event, data) => {
                    setCurrentAudioTrack(data.id);
                });

                // Legendas embutidas (item 40)
                hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_event, data) => {
                    setSubtitleTracks(data.subtitleTracks.map((track, index) => ({
                        id: index,
                        label: track.name || track.lang || tt('vp_sub_n', { n: index + 1 }),
                        lang: track.lang,
                    })));
                    const wanted = preferredSubtitleRef.current;
                    if (wanted != null && wanted >= 0 && wanted < data.subtitleTracks.length) {
                        hls.subtitleDisplay = true;
                        hls.subtitleTrack = wanted;
                        setCurrentSubtitleTrack(wanted);
                    }
                });
                hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, (_event, data) => {
                    // O hls.js seleciona sozinho a faixa DEFAULT=YES mesmo com
                    // subtitleDisplay=false. Reportar esse id deixaria o menu
                    // dizendo "Português" com a tela sem legenda nenhuma.
                    setCurrentSubtitleTrack(hls.subtitleDisplay ? data.id : -1);
                });

                // Capture quality levels when manifest is parsed
                hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
                    const levels: QualityLevel[] = data.levels.map((level, index) => ({
                        index,
                        height: level.height,
                        width: level.width,
                        bitrate: level.bitrate,
                        label: getQualityLabel(level.height, level.bitrate),
                    }));

                    // Sort by height descending (best first)
                    levels.sort((a, b) => b.height - a.height);
                    setQualityLevels(levels);

                    // Teto global de qualidade (item 47). height === 0 significa
                    // "o manifesto não declarou RESOLUTION" — e não "é enorme".
                    // Sem NENHUMA altura declarada não dá pra aplicar teto: fazer
                    // isso travaria o canal inteiro na pior variante do provedor.
                    const escolhido = chooseCappedLevel(
                        data.levels.map((level, index) => ({ index, height: level.height || 0 })),
                        qualityCap.get()
                    );
                    if (escolhido !== null) hls.autoLevelCapping = escolhido;

                    // Nada de play() aqui: quem toca e quem pausa é a máquina de
                    // reconexão (services/reconexao.ts), pelo `loadedmetadata`
                    onEventoRef.current?.({ tipo: 'byte' });
                });

                // Track quality changes
                hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
                    setCurrentQualityIndex(data.level);
                });

                // Trecho inteiro chegou: prova de que o provedor está entregando
                hls.on(Hls.Events.FRAG_LOADED, () => {
                    onEventoRef.current?.({ tipo: 'byte', trecho: true });
                });

                hls.on(Hls.Events.ERROR, (_event, data) => {
                    if (!data.fatal) {
                        // 200 com algo que não é vídeo (página de bloqueio): o hls.js só repete
                        if (data.details === 'fragParsingError') onEventoRef.current?.({ tipo: 'trecho_ilegivel' });
                        return;
                    }
                    console.error('[HLS] Fatal error:', data.type, data.details);
                    onEventoRef.current?.({
                        tipo: 'falha',
                        causa: classificarHls(data, Hls.ErrorTypes),
                        hls: true,
                    });
                });

                hlsRef.current = hls;
            } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
                // Safari native HLS support (no quality selection)
                video.src = src;
            }
        } else {
            // Direct video source (MP4, etc.). O erro do <video> (filme e episódio
            // não passam pelo hls.js) é traduzido pela máquina de reconexão (T121).
            video.src = src;
            // Mais de uma faixa de áudio só entra no menu se a TV as expuser;
            // legenda embutida de arquivo não é lida aqui (não confirmada na TV)
            const lista = faixasDeAudioDoVideo(video);
            if (lista) {
                const ler = () => {
                    if (lista.length < 2) return;
                    const wanted = preferredAudioRef.current;
                    if (wanted != null && wanted >= 0 && wanted < lista.length) {
                        for (let i = 0; i < lista.length; i++) lista[i].enabled = i === wanted;
                    }
                    setAudioTracks(Array.from({ length: lista.length }, (_, index) => ({
                        id: index,
                        label: lista[index].label || lista[index].language || tt('vp_track_n', { n: index + 1 }),
                        lang: lista[index].language || undefined,
                    })));
                    const ligada = Array.from({ length: lista.length }, (_, i) => i).find(i => lista[i].enabled);
                    setCurrentAudioTrack(ligada ?? 0);
                };
                video.addEventListener('loadedmetadata', ler);
                lista.addEventListener?.('addtrack', ler);
                soltarFaixasDoArquivo = () => {
                    video.removeEventListener('loadedmetadata', ler);
                    lista.removeEventListener?.('addtrack', ler);
                };
            }
        }

        return () => {
            soltarFaixasDoArquivo?.();
            cleanup();
            srcRef.current = '';
        };
     
    }, [src, isLive, ativo, cleanup, destroyHlsInstance, videoRef, reloadTick]);

    return {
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
    };
}
