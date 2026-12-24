// Player de série com fila de episódios: próximo/anterior, auto-play no fim
// e progresso salvo (continuar assistindo). Usado por Series, MyList,
// Favorites e Home.

import { useRef, useState } from 'react';
import { VideoPlayer, type SleepTimer } from './VideoPlayer';
import { progressService } from '../services/progressService';
import { useWatchSession } from '../hooks/useWatchSession';
import {
    type EpisodeQueue,
    currentEpisode,
    playbackUrl,
    playbackTitle,
    hasNext,
    hasPrevious,
} from '../services/seriesPlayback';

interface SeriesQueuePlayerProps {
    queue: EpisodeQueue;
    onClose: () => void;
    /** Repassa pro VideoPlayer: aberto de dentro de um overlay (Busca Global) */
    isOverlayOwner?: boolean;
    /** Falso = o player não ouve o controle (aviso de lembrete por cima) */
    navEnabled?: boolean;
}

export function SeriesQueuePlayer({ queue: initialQueue, onClose, isOverlayOwner, navEnabled }: SeriesQueuePlayerProps) {
    const [queue, setQueue] = useState(initialQueue);
    // Vive aqui porque o VideoPlayer é remontado a cada episódio (key={ep.id});
    // dentro dele o contador voltaria a zero e o item 51 nunca dispararia
    const autoAdvanceCountRef = useRef(0);
    // Pelo mesmo motivo: o timer de dormir armado num episódio tem de valer
    // no seguinte. Morre com a fila (fechar o player) ou ao vencer
    const [sleepTimer, setSleepTimer] = useState<SleepTimer | null>(null);
    const ep = currentEpisode(queue);
    useWatchSession('series', queue.seriesName);
    const resumeTime = progressService.getSeriesResumeTime(queue.seriesId, ep.season, ep.episode);

    return (
        <VideoPlayer
            isOverlayOwner={isOverlayOwner}
            navEnabled={navEnabled}
            key={ep.id}
            autoAdvanceCountRef={autoAdvanceCountRef}
            sleepTimer={sleepTimer}
            onSleepTimerChange={setSleepTimer}
            src={playbackUrl(queue)}
            title={playbackTitle(queue)}
            poster={queue.poster}
            autoPlay
            contentType="series"
            // Chave da SÉRIE, não do episódio: é o que faz a proporção e a
            // qualidade escolhidas atravessarem o remount de cada episódio (T005)
            contentKey={`series-${queue.seriesId}`}
            resumeTime={resumeTime}
            onTimeUpdate={(time, duration) => {
                progressService.saveSeries({
                    seriesId: queue.seriesId,
                    seriesName: queue.seriesName,
                    poster: queue.poster,
                    season: ep.season,
                    episode: ep.episode,
                    episodeId: ep.id,
                    container: ep.container,
                    time,
                    duration,
                    isLastEpisode: !hasNext(queue),
                    proximo: hasNext(queue)
                        ? { season: queue.episodes[queue.index + 1].season, episode: queue.episodes[queue.index + 1].episode }
                        : undefined,
                });
            }}
            onNextEpisode={() => setQueue(q => (hasNext(q) ? { ...q, index: q.index + 1 } : q))}
            onPreviousEpisode={() => setQueue(q => (hasPrevious(q) ? { ...q, index: q.index - 1 } : q))}
            canGoNext={hasNext(queue)}
            canGoPrevious={hasPrevious(queue)}
            onClose={onClose}
        />
    );
}
