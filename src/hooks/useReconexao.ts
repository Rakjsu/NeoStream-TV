// Adaptador entre o mundo real (<video>, hls.js, rede, tela, teclas) e a máquina
// pura de services/reconexao.ts. Ele NÃO decide nada: lê o instantâneo, traduz
// o que aconteceu em evento, chama `reduzir` e executa os efeitos que voltam.
//
// Duas garantias de execução:
//  - fila: um evento que chega DURANTE a execução de efeitos (o hls.js dispara
//    `loadedmetadata` dentro de `recoverMediaError`) espera a lista terminar;
//  - UM timer: `armar` sempre cancela o anterior.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { classifyMediaElementError } from '../services/playerDecisions';
import {
    estadoInicial, reduzir, viewDe, mesmaVista,
    type Causa, type Efeito, type Estado, type Evento, type Vista,
} from '../services/reconexao';
import type { EventoHls } from './useHls';

/** Evento sem o instantâneo: o adaptador o acrescenta. */
export type EventoDeFora = Evento extends infer E ? E extends { s: unknown } ? Omit<E, 's'> : never : never;

/** O que só o VideoPlayer (dono do useHls e das props) sabe fazer. */
export interface Acoes {
    recarregar: () => void;
    soltar: (tudo: boolean) => void;
    recuperarMidia: () => void;
    religar: () => void;
    irAoVivo: () => void;
    desistir: (causa: Causa) => void;
    /** endSN da lista de trechos do canal ao vivo (HLS), ou null */
    lista: () => number | null;
    /** Marca do trecho em download (cresce enquanto chegam bytes), ou null */
    bytes: () => string | null;
    /** Há uma instância do hls.js ligada ao <video>? (senão o <video> fala sozinho) */
    comHls: () => boolean;
}

const semAcoes: Acoes = {
    recarregar: () => {}, soltar: () => {}, recuperarMidia: () => {}, religar: () => {}, irAoVivo: () => {},
    desistir: () => {}, lista: () => null, bytes: () => null, comHls: () => false,
};

/** Trechos ilegíveis seguidos (200 com HTML) numa carga que não abre antes de contar falha de mídia. */
const TRECHOS_ILEGIVEIS = 3;

interface Opcoes {
    videoRef: RefObject<HTMLVideoElement | null>;
    src: string;
    vivo: boolean;
    autoPlay: boolean;
}

export function useReconexao({ videoRef, src, vivo, autoPlay }: Opcoes) {
    const estadoRef = useRef<Estado>(estadoInicial({ vivo, autoPlay, src, oculta: typeof document !== 'undefined' && document.hidden }));
    const [vista, setVista] = useState<Vista>(() => viewDe(estadoRef.current));
    const vistaRef = useRef<Vista>(vista);
    const acoesRef = useRef<Acoes>(semAcoes);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const filaRef = useRef<Evento[]>([]);
    const rodandoRef = useRef(false);
    const ultimoByteRef = useRef<string | null>(null);
    const ilegiveisRef = useRef(0);
    const autoPlayRef = useRef(autoPlay);
    // Ref escrita em effect (não no render): o último autoPlay visto
    useEffect(() => { autoPlayRef.current = autoPlay; }, [autoPlay]);

    const instante = useCallback((video: HTMLVideoElement | null) => ({
        t: Date.now(),
        pos: video?.currentTime ?? 0,
        paused: video?.paused ?? true,
        lista: acoesRef.current.lista(),
        oculta: typeof document !== 'undefined' && document.hidden,
        erro: video?.error?.code === 3,
        fim: !!video?.ended,
    }), []);

    const enviarRef = useRef<(ev: EventoDeFora) => void>(() => {});

    const executar = useCallback((efeitos: Efeito[]) => {
        const video = videoRef.current;
        for (const ef of efeitos) {
            // lido a cada efeito: o VideoPlayer só liga as ações depois do 1º render
            const acoes = acoesRef.current;
            switch (ef.tipo) {
                case 'armar':
                    if (timerRef.current) clearTimeout(timerRef.current);
                    timerRef.current = setTimeout(() => {
                        timerRef.current = null;
                        // Bytes de um trecho ainda em download contam como vida (servidor lento, não mudo)
                        const marca = acoesRef.current.bytes();
                        if (marca && marca !== ultimoByteRef.current) {
                            ultimoByteRef.current = marca;
                            enviarRef.current({ tipo: 'byte' });
                        }
                        enviarRef.current({ tipo: 'timer', id: ef.id });
                    }, ef.ms);
                    break;
                case 'cancelar':
                    if (timerRef.current) clearTimeout(timerRef.current);
                    timerRef.current = null;
                    break;
                case 'recarregar':
                    ultimoByteRef.current = null;
                    ilegiveisRef.current = 0;
                    acoes.recarregar();
                    break;
                case 'recuperarMidia':
                    ultimoByteRef.current = null;
                    ilegiveisRef.current = 0;
                    acoes.recuperarMidia();
                    break;
                case 'religar': acoes.religar(); break;
                case 'soltar':
                    ultimoByteRef.current = null;
                    acoes.soltar(ef.tudo);
                    break;
                case 'tocar': {
                    // .catch obrigatório: play() rejeita com AbortError quando um
                    // load()/troca de src acontece perto
                    const p = video?.play() as Promise<void> | undefined;
                    p?.catch(() => { });
                    break;
                }
                case 'pausar': video?.pause(); break;
                case 'buscar': if (video) video.currentTime = ef.pos; break;
                case 'irAoVivo': acoes.irAoVivo(); break;
                case 'desistir': if (ef.avisarPai) acoes.desistir(ef.causa); break;
            }
        }
    }, [videoRef]);

    const enviar = useCallback((ev: EventoDeFora) => {
        // O instantâneo é lido AGORA, antes de qualquer efeito em andamento
        filaRef.current.push({ ...ev, s: instante(videoRef.current) } as Evento);
        if (rodandoRef.current) return;
        rodandoRef.current = true;
        try {
            while (filaRef.current.length) {
                const proximo = filaRef.current.shift()!;
                const r = reduzir(estadoRef.current, proximo);
                estadoRef.current = r.estado;
                const nova = viewDe(r.estado);
                if (!mesmaVista(nova, vistaRef.current)) {
                    vistaRef.current = nova;
                    setVista(nova);
                }
                executar(r.efeitos);
            }
        } finally {
            rodandoRef.current = false;
        }
    }, [instante, executar, videoRef]);
    useEffect(() => { enviarRef.current = enviar; }, [enviar]);

    /** O VideoPlayer entrega o que só ele sabe fazer (recarregar o hls, chamar o pai…). */
    const ligar = useCallback((acoes: Acoes) => { acoesRef.current = acoes; }, []);

    /** O que o useHls conta (byte, falha fatal, trecho ilegível). */
    const aoHls = useCallback((ev: EventoHls) => {
        if (ev.tipo === 'trecho_ilegivel') {
            // Só numa carga que ainda não abriu; depois disso o hls.js se vira
            if (estadoRef.current.fase !== 'carregando') return;
            ilegiveisRef.current += 1;
            if (ilegiveisRef.current < TRECHOS_ILEGIVEIS) return;
            ilegiveisRef.current = 0;
            enviar({ tipo: 'falha', causa: 'media', hls: true });
            return;
        }
        enviar(ev);
    }, [enviar]);

    // Troca de fonte (canal, episódio, montagem): o estado todo recomeça
    useEffect(() => {
        // Trocar de canal zera tudo: os contadores de fora da máquina também
        ilegiveisRef.current = 0;
        ultimoByteRef.current = null;
        enviar({ tipo: 'fonte', vivo, autoPlay: autoPlayRef.current, src });
    }, [src, vivo, enviar]);

    // Sensores do <video>, da rede e da tela
    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;
        const aoAbrir = () => { ilegiveisRef.current = 0; enviar({ tipo: 'meta' }); };
        const aoTocar = () => enviar({ tipo: 'tocando' });
        const aoChegarByte = () => enviar({ tipo: 'byte' });
        const aoAcabar = () => enviar({ tipo: 'acabou' });
        const aoErrar = () => {
            // Com o hls.js ligado, o erro fatal equivalente chega por ele; entregar os
            // dois contaria a falha duas vezes. Sem src (acabou de ser solto) não há o que dizer.
            if (acoesRef.current.comHls() || !video.getAttribute('src')) return;
            const st = estadoRef.current;
            const jaCarregou = st.viu.principal >= 1 || st.viu.replay >= 1;
            const causa = classifyMediaElementError(video.error, jaCarregou);
            if (causa) enviar({ tipo: 'falha', causa });
            else enviar({ tipo: 'erro_generico' });
        };
        const aoVoltarARede = () => enviar({ tipo: 'rede_voltou' });
        const aoMudarTela = () => enviar({ tipo: 'tela', acesa: !document.hidden });
        video.addEventListener('loadedmetadata', aoAbrir);
        video.addEventListener('playing', aoTocar);
        video.addEventListener('progress', aoChegarByte);
        video.addEventListener('ended', aoAcabar);
        video.addEventListener('error', aoErrar);
        window.addEventListener('online', aoVoltarARede);
        document.addEventListener('visibilitychange', aoMudarTela);
        return () => {
            video.removeEventListener('loadedmetadata', aoAbrir);
            video.removeEventListener('playing', aoTocar);
            video.removeEventListener('progress', aoChegarByte);
            video.removeEventListener('ended', aoAcabar);
            video.removeEventListener('error', aoErrar);
            window.removeEventListener('online', aoVoltarARede);
            document.removeEventListener('visibilitychange', aoMudarTela);
        };
    }, [videoRef, enviar]);

    // Ao desmontar nenhum timer sobrevive
    useEffect(() => () => {
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = null;
    }, []);

    return { vista, enviar, aoHls, ligar, estadoRef };
}
