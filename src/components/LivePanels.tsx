// Painéis da TV ao vivo (backlog itens 7 e 12):
// - "Agora nos favoritos": programa atual + progresso de cada canal ⭐
// - "Jogos de hoje": eventos esportivos detectados no EPG
// Ambos buscam EPG sob demanda, com teto de canais pra não estourar a TV.

import { useState, useEffect, useRef } from 'react';
import { epgService, type EpgProgram } from '../services/epgService';
import { collectTodaysEvents, type SportsEvent } from '../services/liveDiscovery';
import { useTVNavigation } from '../hooks/useTVNavigation';
import { useFocusZone } from '../contexts/FocusContext';
import { useTranslation } from '../hooks/useTranslation';
import { quando } from '../services/diaDoPrograma';
import type { LiveStream } from '../types';
import './LivePanels.css';

const MAX_FAVORITES = 20; // teto de requisições numa TV fraca
const MAX_SPORTS_CHANNELS = 25;
/** Linhas puladas por CH+/CH− (o painel mostra ~14 por vez). */
const PAGINA = 10;

function formatClock(ms: number): string {
    const d = new Date(ms);
    return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
}

interface FavoritesNowPanelProps {
    channels: LiveStream[];
    onClose: () => void;
    onPlay: (channel: LiveStream) => void;
    /** Modo reordenar (item 17): ←→ movem o canal focado */
    onMove?: (channel: LiveStream, direction: -1 | 1) => void;
}

export function FavoritesNowPanel({ channels, onClose, onPlay, onMove }: FavoritesNowPanelProps) {
    const { focusZone } = useFocusZone();
    const { t } = useTranslation();
    const [epgByChannel, setEpgByChannel] = useState<Map<number, EpgProgram | null>>(new Map());
    const [focusedIndex, setFocusedIndex] = useState(0);
    const [reordering, setReordering] = useState(false);
    const listRef = useRef<HTMLDivElement>(null);
    const visible = channels.slice(0, MAX_FAVORITES);

    // EPG de cada favorito, em sequência (paralelo derruba TV fraca)
    useEffect(() => {
        let cancelled = false;
        (async () => {
            for (const channel of visible) {
                if (cancelled) return;
                const epg = await epgService.getChannelEpg(channel.stream_id);
                if (cancelled) return;
                setEpgByChannel(prev => new Map(prev).set(channel.stream_id, epg.now));
            }
        })();
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [channels.length]);

    useEffect(() => {
        const focused = listRef.current?.querySelector('.fav-now-row.tv-focused');
        focused?.scrollIntoView({ block: 'nearest' });
    }, [focusedIndex]);

    const safeIndex = Math.min(focusedIndex, Math.max(0, visible.length - 1));

    useTVNavigation({
        onNavigate: (direction) => {
            // ← fecha (a dica diz "← Fechar"), menos no modo reordenar: lá ←→ movem o canal
            if (direction === 'left' && !(reordering && onMove)) { onClose(); return; }
            if (visible.length === 0) return;
            if (direction === 'up') setFocusedIndex(prev => Math.max(0, prev - 1));
            else if (direction === 'down') setFocusedIndex(prev => Math.min(visible.length - 1, prev + 1));
            else if (reordering && onMove && (direction === 'left' || direction === 'right')) {
                const channel = visible[safeIndex];
                if (!channel) return;
                onMove(channel, direction === 'left' ? -1 : 1);
                setFocusedIndex(prev => Math.max(0, Math.min(visible.length - 1, prev + (direction === 'left' ? -1 : 1))));
            }
        },
        onPage: (direction) => {
            if (visible.length === 0) return;
            const passo = direction === 'up' ? -PAGINA : PAGINA;
            setFocusedIndex(prev => Math.max(0, Math.min(visible.length - 1, prev + passo)));
        },
        onEnter: () => {
            const channel = visible[safeIndex];
            if (channel) onPlay(channel);
        },
        onBack: onClose,
        onAction: (action) => {
            // 🟡 alterna o modo reordenar (item 17)
            if (action === 'yellow' && onMove) setReordering(prev => !prev);
        },
        // O aviso de lembrete assume a zona 'overlay': o OK dele não pode
        // assistir, por baixo, ao canal focado aqui
        enabled: focusZone === 'content',
    });

    return (
        <div className="live-panel-overlay">
            <div className="live-panel">
                <div className="live-panel-header">
                    <h2 className="live-panel-title">{t('lp_fav_title')}</h2>
                </div>

                <div ref={listRef} className="live-panel-list">
                    {visible.length === 0 && (
                        <div className="live-panel-empty">
                            {t('lp_fav_empty')}
                        </div>
                    )}
                    {visible.map((channel, index) => {
                        const program = epgByChannel.get(channel.stream_id);
                        const pct = program ? epgService.progressPct(program) ?? 0 : 0;
                        return (
                            <div
                                key={channel.stream_id}
                                className={`fav-now-row ${safeIndex === index ? 'tv-focused' : ''} ${reordering ? 'reordering' : ''}`}
                                onClick={() => onPlay(channel)}
                            >
                                <span className="fav-now-name">{channel.name}</span>
                                <span className="fav-now-program">
                                    {program ? program.title : (epgByChannel.has(channel.stream_id) ? t('epg_none') : t('common_loading'))}
                                </span>
                                {program && (
                                    <>
                                        <span className="fav-now-time">
                                            {formatClock(program.start)}–{formatClock(program.end)}
                                        </span>
                                        <span className="fav-now-progress">
                                            <span className="fav-now-progress-fill" style={{ width: `${pct}%` }} />
                                        </span>
                                    </>
                                )}
                                {reordering && <span className="fav-now-move">↔</span>}
                            </div>
                        );
                    })}
                </div>

                <div className="live-panel-hints">
                    <span>{t('hint_nav2')}</span>
                    <span>{t('hint_ch_page')}</span>
                    <span>{t('hint_ok_watch')}</span>
                    {onMove && <span>{reordering ? t('lp_hint_reorder_on') : t('lp_hint_reorder_off')}</span>}
                    <span>{reordering && onMove ? t('lp_hint_back_close') : t('hint_close')}</span>
                </div>
            </div>
        </div>
    );
}

interface SportsPanelProps {
    channels: LiveStream[];
    onClose: () => void;
    onPlay: (channel: LiveStream) => void;
    onRemind: (event: SportsEvent) => void;
    isReminded: (event: SportsEvent) => boolean;
}

const chaveDe = (event: SportsEvent) => `${event.channel.stream_id}-${event.program.start}`;

export function SportsPanel({ channels, onClose, onPlay, onRemind, isReminded }: SportsPanelProps) {
    const { focusZone } = useFocusZone();
    const { t } = useTranslation();
    const [events, setEvents] = useState<SportsEvent[]>([]);
    // Ainda perguntando ao guia (os jogos aparecem conforme cada canal responde)
    const [buscando, setBuscando] = useState(true);
    // O foco é preso ao JOGO (canal + início), não à posição: a lista se
    // reordena a cada canal que responde e o OK abriria outro jogo
    const [focoChave, setFocoChave] = useState<string | null>(null);
    const [remindTick, setRemindTick] = useState(0);
    const listRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            const entries: Array<{ channel: LiveStream; programs: EpgProgram[] }> = [];
            for (const channel of channels.slice(0, MAX_SPORTS_CHANNELS)) {
                if (cancelled) return;
                const epg = await epgService.getChannelEpg(channel.stream_id, 12);
                if (cancelled) return;
                if (epg.programs.length === 0) continue;
                entries.push({ channel, programs: epg.programs });
                const lista = collectTodaysEvents(entries, Date.now());
                setEvents(lista);
                // Prende o foco no jogo que está em cima já na primeira lista:
                // sem seta, a posição 0 pularia para qualquer jogo mais cedo
                // que chegasse de outro canal e o OK agiria em outro jogo
                if (lista.length > 0) setFocoChave(prev => prev ?? chaveDe(lista[0]));
            }
            if (!cancelled) setBuscando(false);
        })();
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [channels.length]);

    const list = events;
    const achado = focoChave === null ? -1 : list.findIndex(event => chaveDe(event) === focoChave);
    const safeIndex = achado >= 0 ? achado : 0;
    const focarEm = (index: number) => {
        const alvo = list[Math.max(0, Math.min(list.length - 1, index))];
        if (alvo) setFocoChave(chaveDe(alvo));
    };

    useEffect(() => {
        const focused = listRef.current?.querySelector('.sports-row.tv-focused');
        focused?.scrollIntoView({ block: 'nearest' });
    }, [safeIndex, focoChave]);

    useTVNavigation({
        onNavigate: (direction) => {
            // A dica diz "← Fechar": fecha até enquanto procura os eventos
            if (direction === 'left') { onClose(); return; }
            if (list.length === 0) return;
            if (direction === 'up') focarEm(safeIndex - 1);
            else if (direction === 'down') focarEm(safeIndex + 1);
        },
        onPage: (direction) => {
            if (list.length === 0) return;
            const passo = direction === 'up' ? -PAGINA : PAGINA;
            focarEm(safeIndex + passo);
        },
        onEnter: () => {
            const event = list[safeIndex];
            if (!event) return;
            // No ar → assiste; futuro → lembrete
            if (event.program.start <= Date.now()) onPlay(event.channel);
            else {
                onRemind(event);
                setRemindTick(n => n + 1);
            }
        },
        onBack: onClose,
        enabled: focusZone === 'content',
    });

    void remindTick; // força re-render após ligar/desligar lembrete

    return (
        <div className="live-panel-overlay">
            <div className="live-panel">
                <div className="live-panel-header">
                    <h2 className="live-panel-title">{t('lp_sports_title')}</h2>
                </div>

                <div ref={listRef} className="live-panel-list">
                    {buscando && list.length === 0 && <div className="live-panel-empty">{t('lp_sports_loading')}</div>}
                    {!buscando && list.length === 0 && (
                        <div className="live-panel-empty">
                            {t('lp_sports_empty')}
                        </div>
                    )}
                    {list.map((event, index) => {
                        const live = event.program.start <= Date.now();
                        const reminded = isReminded(event);
                        return (
                            <div
                                key={`${event.channel.stream_id}-${event.program.start}`}
                                className={`sports-row ${safeIndex === index ? 'tv-focused' : ''}`}
                                onClick={() => (live ? onPlay(event.channel) : onRemind(event))}
                            >
                                <span className="sports-time">{quando(event.program.start, Date.now())}</span>
                                <span className="sports-title">{event.program.title}</span>
                                <span className="sports-channel">{event.channel.name}</span>
                                {live
                                    ? <span className="sports-badge-live">{t('agenda_live')}</span>
                                    : reminded
                                        ? <span className="sports-badge-bell">{t('agenda_reminder_on')}</span>
                                        : <span className="sports-badge-hint">{t('agenda_reminder_set')}</span>}
                            </div>
                        );
                    })}
                    {buscando && list.length > 0 && (
                        <div className="live-panel-empty">{t('aovivo_mais_jogos')}</div>
                    )}
                </div>

                <div className="live-panel-hints">
                    <span>{t('hint_nav2')}</span>
                    <span>{t('hint_ch_page')}</span>
                    <span>{t('lp_sports_hint_ok')}</span>
                    <span>{t('hint_close')}</span>
                </div>
            </div>
        </div>
    );
}
