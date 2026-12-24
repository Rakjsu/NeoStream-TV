// Card de canal da grade da TV ao vivo (T022): React.memo, mesmo motivo do
// CardDePoster. Numa seta só `focado` muda, e só em dois cards.

import { memo, type RefObject } from 'react';
import { PosterPreguicoso } from '../PosterPreguicoso';
import { useTranslation } from '../../hooks/useTranslation';
import type { LiveStream } from '../../types';

interface Props {
    stream: LiveStream;
    /** Posição na LISTA (não na janela): escalona a animação de entrada. */
    indice: number;
    focado: boolean;
    selecionado: boolean;
    favorito: boolean;
    logoQuebrado: boolean;
    raiz: RefObject<Element | null>;
    onAbrir: (stream: LiveStream) => void;
    onErroLogo: (id: number) => void;
}

export const CardDeCanal = memo(function CardDeCanal({
    stream, indice, focado, selecionado, favorito, logoQuebrado, raiz, onAbrir, onErroLogo,
}: Props) {
    const { t } = useTranslation();
    return (
        <div
            className={`channel-card ${focado ? 'tv-focused' : ''} ${selecionado ? 'selected' : ''}`}
            onClick={() => onAbrir(stream)}
            style={{ animationDelay: `${Math.min(indice * 0.03, 0.5)}s` }}
        >
            {/* O logo só existe com o card perto da tela: a grade só
                cresce e o bitmap tem o tamanho do arquivo, não dos 48px (T088). */}
            <PosterPreguicoso
                className="channel-logo"
                src={logoQuebrado ? null : stream?.stream_icon}
                alt={stream?.name || t('common_channel')}
                raiz={raiz}
                onError={() => onErroLogo(stream.stream_id)}
            >
                {(!stream.stream_icon || logoQuebrado) && (
                    <span className="channel-placeholder">📺</span>
                )}
            </PosterPreguicoso>
            <div className="channel-info">
                <div className="channel-name">
                    {favorito && <span className="channel-fav">⭐ </span>}
                    {stream?.name || t('common_unnamed_channel')}
                    {Number(stream.tv_archive) > 0 && <span className="channel-catchup"> ⏮</span>}
                </div>
            </div>
            <div className="channel-live-indicator" />
        </div>
    );
});
