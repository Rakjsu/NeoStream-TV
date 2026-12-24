// Card de capa das grades de Filmes e de Séries (T022, item 88).
//
// Antes cada seta do D-pad re-renderizava a página inteira e, com ela, TODOS os
// cards montados (até 96): só duas classes CSS tinham mudado, mas cada card
// refazia as regex de tag e, em Séries, relia o localStorage. Aqui o card é
// React.memo e só recebe valores PRIMITIVOS (e o `item`, que é o mesmo objeto
// enquanto a lista não muda): numa seta só `focado` muda, e só em dois cards.

import { memo, useMemo, type RefObject } from 'react';
import { PosterPreguicoso } from '../PosterPreguicoso';
import { tagsOf } from '../../services/vodVariants';
import { useTranslation } from '../../hooks/useTranslation';

// Nomes por extenso (e não `${tipo}-card`): o guarda de classe órfã só enxerga texto literal
const CLASSES = {
    movie: { card: 'movie-card', poster: 'movie-poster', rating: 'movie-rating', title: 'movie-title' },
    series: { card: 'series-card', poster: 'series-poster', rating: 'series-rating', title: 'series-title' },
};

export type SeloDeNovo = 'novo' | 'eps' | null;

interface Props<T> {
    /** Define as classes (movie-*, series-*) e o texto de reserva. */
    tipo: 'movie' | 'series';
    item: T;
    id: number;
    /** Posição na LISTA (não na janela): escalona a animação de entrada. */
    indice: number;
    nome: string;
    capa: string | undefined;
    capaQuebrada: boolean;
    nota: string | undefined;
    novo: SeloDeNovo;
    /** Só Filmes: quantas versões o grupo tem (o selo aparece com mais de 1). */
    versoes: number;
    focado: boolean;
    selecionado: boolean;
    raiz: RefObject<Element | null>;
    onAbrir: (item: T) => void;
    onErroCapa: (id: number) => void;
}

function CardDePosterBase<T>({
    tipo, item, id, indice, nome, capa, capaQuebrada, nota, novo, versoes, focado, selecionado, raiz, onAbrir, onErroCapa,
}: Props<T>) {
    // Dentro do card: com React.memo a troca de idioma só chega por aqui
    const { t } = useTranslation();
    // Uma vez por card (e não por seta): são as regex que o D-pad refazia
    const tags = useMemo(
        () => (tipo === 'movie' ? tagsOf(nome).filter(tag => tag !== 'H265').slice(0, 2).join(' ') : ''),
        [tipo, nome],
    );
    const c = CLASSES[tipo];
    return (
        <div
            className={`${c.card} ${focado ? 'tv-focused' : ''} ${selecionado ? 'selected' : ''}`}
            onClick={() => onAbrir(item)}
            style={{ animationDelay: `${Math.min(indice * 0.03, 0.5)}s` }}
        >
            {/* A capa só existe com o card perto da tela: `loading="lazy"`
                não existe no Chromium 69 e a grade só cresce (T088). */}
            <PosterPreguicoso
                className={c.poster}
                src={capaQuebrada ? null : capa}
                alt={nome}
                raiz={raiz}
                onError={() => onErroCapa(id)}
            >
                {capaQuebrada && (
                    <div className="poster-placeholder">{tipo === 'movie' ? '🎬' : '🍿'}</div>
                )}
                {novo === 'eps' && <div className="new-badge new-badge-episodes">{t('home_new_eps_badge')}</div>}
                {novo === 'novo' && <div className="new-badge">{t('common_new')}</div>}
                {versoes > 1 && <div className="version-badge">{t('movies_versions', { n: versoes })}</div>}
                {tags && <div className="tag-badge">{tags}</div>}
                {nota && parseFloat(nota) > 0 && <div className={c.rating}>⭐ {nota}</div>}
            </PosterPreguicoso>
            <div className={c.title}>{nome || (tipo === 'movie' ? t('common_unnamed_movie') : t('common_unnamed_series'))}</div>
        </div>
    );
}

export const CardDePoster = memo(CardDePosterBase) as typeof CardDePosterBase;
