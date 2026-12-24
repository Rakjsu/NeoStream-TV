// Agenda do dia do canal (backlog itens 2+4): programação completa via
// get_simple_data_table, navegável por D-pad. Programas passados com arquivo
// (catch-up) tocam via timeshift; o atual mostra NO AR.

import { Fragment, useState, useEffect, useRef } from 'react';
import { epgService, type EpgProgram } from '../services/epgService';
import { useTVNavigation } from '../hooks/useTVNavigation';
import { useFocusZone } from '../contexts/FocusContext';
import { useTranslation } from '../hooks/useTranslation';
import { rotuloDoDia, chaveDoDia } from '../services/diaDoPrograma';
import { dentroDoArquivo, diasDeArquivo, avisoArquivoExpirado } from '../services/janelaDeArquivo';
import type { LiveStream } from '../types';
import './ChannelAgendaOverlay.css';

interface ChannelAgendaOverlayProps {
    channel: LiveStream;
    onClose: () => void;
    /** Assistir ao canal ao vivo (OK no programa NO AR sem arquivo) */
    onPlay?: () => void;
    /** Tocar um programa do arquivo (a página monta a URL de timeshift) */
    onPlayArchive: (programs: EpgProgram[], index: number) => void;
    /** Liga/desliga lembrete de programa futuro (item 3); devolve se ficou ativo */
    onToggleReminder?: (program: EpgProgram) => boolean;
    isReminded?: (program: EpgProgram) => boolean;
}

/** Programas pulados por CH+/CH− (a lista mostra ~14 por vez). */
const PAGINA = 10;

function formatClock(ms: number): string {
    const d = new Date(ms);
    return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
}

export function ChannelAgendaOverlay({ channel, onClose, onPlay, onPlayArchive, onToggleReminder, isReminded }: ChannelAgendaOverlayProps) {
    const { focusZone } = useFocusZone();
    const { t } = useTranslation();
    const [programs, setPrograms] = useState<EpgProgram[] | null>(null);
    // Falha de rede ≠ canal sem agenda: o OK na mensagem pede de novo
    const [falhou, setFalhou] = useState(false);
    const [tentativa, setTentativa] = useState(0);
    const [focusedIndex, setFocusedIndex] = useState(0);
    const listRef = useRef<HTMLDivElement>(null);
    // Quando a nova tentativa (pedida pelo OK) terminou: a tecla segurada ainda
    // chega por um instante e abriria o arquivo do programa sem a pessoa pedir
    const fimTentativaRef = useRef(0);
    // Date.now() no render viola react-hooks/purity — congelado em state
    // e atualizado por tick de 30s (o NO AR acompanha o relógio)
    const [nowMs, setNowMs] = useState(() => Date.now());
    const [reminderTick, setReminderTick] = useState(0);
    // Aviso de arquivo expirado (T056): some ao andar, sem timer
    const [aviso, setAviso] = useState('');
    // A lista já foi posicionada no programa de agora? Só a PRIMEIRA vez centraliza;
    // as setas seguintes rolam o mínimo. Zera quando a lista vai ser buscada de novo.
    const posicionadoRef = useRef(false);
    void reminderTick; // força re-render depois de ligar/desligar lembrete
    useEffect(() => {
        const interval = setInterval(() => setNowMs(Date.now()), 30000);
        return () => clearInterval(interval);
    }, []);

    const channelHasArchive = Number(channel.tv_archive) > 0;

    useEffect(() => {
        let cancelled = false;
        posicionadoRef.current = false;
        const terminou = () => { if (tentativa > 0) fimTentativaRef.current = Date.now(); };
        epgService.getDayEpg(channel.stream_id).then(list => {
            if (cancelled) return;
            terminou();
            setFalhou(false);
            setPrograms(list);
            // Foco inicial no programa NO AR; sem ele, no próximo a começar
            // (ou no último, se tudo já passou)
            const now = Date.now();
            const currentIndex = list.findIndex(p => p.start <= now && p.end > now);
            const proximoIndex = list.findIndex(p => p.start > now);
            if (currentIndex >= 0) setFocusedIndex(currentIndex);
            else if (proximoIndex >= 0) setFocusedIndex(proximoIndex);
            else if (list.length > 0) setFocusedIndex(list.length - 1);
        }).catch(() => {
            // O getDayEpg rejeita na falha de rede: sem isto a agenda ficava
            // em "Carregando programação..." pra sempre. Vazio seria mentira
            // ("sem programação"): marca a falha e o OK tenta de novo.
            if (cancelled) return;
            terminou();
            setPrograms([]);
            setFalhou(true);
        });
        return () => { cancelled = true; };
    }, [channel.stream_id, tentativa]);

    // Mantém o item focado visível. Ao abrir, 'nearest' deixava o programa no ar
    // colado no rodapé e escondia tudo o que vem depois: a primeira vez centraliza.
    useEffect(() => {
        if (!programs || programs.length === 0) return;
        const focused = listRef.current?.querySelector<HTMLElement>('.agenda-item.tv-focused');
        if (focusedIndex === 0 && listRef.current && posicionadoRef.current) {
            // 'nearest' encostava a linha no topo e deixava o título do primeiro
            // dia escondido acima dela
            listRef.current.scrollTop = 0;
        } else if (focused && typeof focused.scrollIntoView === 'function') {
            focused.scrollIntoView({ block: posicionadoRef.current ? 'nearest' : 'center' });
        }
        posicionadoRef.current = true;
    }, [focusedIndex, programs]);

    const isPlayable = (program: EpgProgram): boolean => {
        const isPastOrCurrent = program.start < nowMs;
        return isPastOrCurrent && channelHasArchive && (program.hasArchive !== false)
            && dentroDoArquivo(program, channel, nowMs);
    };

    /** Passado, canal com arquivo, mas mais velho que a janela que o provedor guarda (T056). */
    const isExpired = (program: EpgProgram): boolean =>
        program.start < nowMs && channelHasArchive && !dentroDoArquivo(program, channel, nowMs);

    useTVNavigation({
        onNavigate: (direction) => {
            // A dica diz "← Fechar": fecha até com a agenda carregando ou vazia
            if (direction === 'left') { onClose(); return; }
            if (!programs || programs.length === 0) return;
            setAviso('');
            if (direction === 'up') setFocusedIndex(prev => Math.max(0, prev - 1));
            else if (direction === 'down') setFocusedIndex(prev => Math.min(programs.length - 1, prev + 1));
        },
        onPage: (direction) => {
            if (!programs || programs.length === 0) return;
            setAviso('');
            const passo = direction === 'up' ? -PAGINA : PAGINA;
            setFocusedIndex(prev => Math.max(0, Math.min(programs.length - 1, prev + passo)));
        },
        onEnter: () => {
            if (!programs) return;
            if (Date.now() - fimTentativaRef.current < 700) return;
            if (falhou) {
                setPrograms(null);
                setTentativa(n => n + 1);
                return;
            }
            const program = programs[focusedIndex];
            if (!program) return;
            if (isPlayable(program)) {
                onPlayArchive(programs, focusedIndex);
            } else if (isExpired(program)) {
                // Explica em vez de abrir o player numa URL que o provedor já apagou
                setAviso(avisoArquivoExpirado(diasDeArquivo(channel)));
            } else if (program.start <= nowMs && program.end > nowMs) {
                // NO AR sem arquivo: o que a pessoa quer é assistir (como no guia)
                onPlay?.();
            } else if (program.end <= nowMs) {
                setAviso(t('epg_no_archive'));
            } else if (program.start > nowMs && onToggleReminder) {
                // Programa futuro: OK vira 🔔 lembrete (item 3)
                onToggleReminder(program);
                setReminderTick(n => n + 1);
            }
        },
        onBack: onClose,
        onAction: (acao) => { if (acao === 'info') onClose(); },
        // O aviso de lembrete assume a zona 'overlay': o OK dele não pode
        // agir, por baixo, na agenda
        enabled: focusZone === 'content',
    });

    const now = nowMs;

    return (
        <div className="agenda-overlay">
            <div className="agenda-panel">
                <div className="agenda-header">
                    <h2 className="agenda-title">📋 {channel.name}</h2>
                    {/* O separador rola junto com a lista e quase nunca está na
                        tela (cabem ~15 linhas, um dia tem 30 a 48 programas):
                        o dia do programa focado fica sempre aqui no cabeçalho */}
                    {programs && programs[focusedIndex] && (
                        <span className="agenda-header-dia">{rotuloDoDia(programs[focusedIndex].start, now)}</span>
                    )}
                </div>

                <div ref={listRef} className="agenda-list">
                    {programs === null && (
                        <div className="agenda-empty">{t('agenda_loading')}</div>
                    )}
                    {programs !== null && programs.length === 0 && falhou && (
                        <div className="agenda-empty">{t('aovivo_falhou_tentar')}</div>
                    )}
                    {programs !== null && programs.length === 0 && !falhou && (
                        <div className="agenda-empty">{t('agenda_empty')}</div>
                    )}
                    {programs?.map((program, index) => {
                        const novoDia = index === 0
                            || chaveDoDia(program.start) !== chaveDoDia(programs[index - 1].start);
                        const isCurrent = program.start <= now && program.end > now;
                        const isPast = program.end <= now;
                        const playable = isPlayable(program);
                        return (
                            <Fragment key={`${program.start}-${index}`}>
                            {novoDia && <div className="agenda-day">{rotuloDoDia(program.start, now)}</div>}
                            <div
                                className={`agenda-item ${focusedIndex === index ? 'tv-focused' : ''} ${isCurrent ? 'current' : ''} ${isPast && !playable ? 'past-locked' : ''}`}
                                onClick={() => playable && onPlayArchive(programs, index)}
                            >
                                <span className="agenda-time">
                                    {formatClock(program.start)}–{formatClock(program.end)}
                                </span>
                                <span className="agenda-name">{program.title}</span>
                                {isCurrent && <span className="agenda-badge-live">{t('agenda_live')}</span>}
                                {playable && !isCurrent && <span className="agenda-badge-replay">{t('agenda_replay')}</span>}
                                {isPast && isExpired(program) && <span className="agenda-badge-expired">{t('aovivo_expirou')}</span>}
                                {program.start > now && onToggleReminder && (
                                    <span className="agenda-badge-bell">
                                        {isReminded?.(program) ? t('agenda_reminder_on') : t('agenda_reminder_set')}
                                    </span>
                                )}
                            </div>
                            </Fragment>
                        );
                    })}
                </div>

                {aviso && <div className="agenda-aviso">{aviso}</div>}

                <div className="agenda-hints">
                    <span>{t('hint_nav2')}</span>
                    <span>{t('hint_ch_page')}</span>
                    <span>{t('agenda_hint_ok')}</span>
                    <span>{t('hint_close')}</span>
                </div>
            </div>
        </div>
    );
}
