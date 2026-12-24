// Perfil Kids numa lista em que NENHUMA categoria está liberada (nenhuma foi
// reconhecida como infantil, ou o adulto bloqueou todas): sem isto a grade
// ficava vazia e a criança (ou o adulto) achava que a lista estava quebrada.
// Mostra o porquê e onde o adulto libera. Quando se aplica, SUBSTITUI o texto
// genérico da grade vazia (children): "tente buscar por outro termo" seria falso.

import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../services/api';
import { useTranslation } from '../hooks/useTranslation';
import type { TranslationKey } from '../i18n';
import { kidsFilter } from '../services/kidsFilter';
import { readCatalog, type CatalogKind } from '../services/catalogCache';
import type { Category } from '../types';
import './KidsSemCategoriaAviso.css';

type Tipo = 'live' | 'vod' | 'series' | 'todos';

const AVISO_DE: Record<Tipo, TranslationKey> = {
    live: 'kidssem_live',
    vod: 'kidssem_vod',
    series: 'kidssem_series',
    todos: 'kidssem_todos',
};

const CACHE_DE: Record<Tipo, CatalogKind[]> = {
    live: ['live-cats'],
    vod: ['vod-cats'],
    series: ['series-cats'],
    todos: ['live-cats', 'vod-cats', 'series-cats'],
};

// Na Home só vale o aviso quando NENHUM tipo tem categoria liberada
function semLiberada(listas: Category[][]): boolean {
    const comCategorias = listas.filter(categorias => categorias.length > 0);
    return comCategorias.length > 0 && comCategorias.every(categorias => kidsFilter.nenhumaLiberada(categorias));
}

export function KidsSemCategoriaAviso({ tipo, children }: { tipo: Tipo; children?: ReactNode }) {
    const { t } = useTranslation();
    // Começa pelas categorias guardadas na TV: a tela que abre pelo catálogo
    // guardado não pode mostrar "tente buscar por outro termo" enquanto a rede
    // não responde (ou se ela nunca responder)
    const [sem, setSem] = useState(() => kidsFilter.isKidsActive()
        && semLiberada(CACHE_DE[tipo].map(tipoDoCache => readCatalog<Category>(tipoDoCache) ?? [])));

    useEffect(() => {
        if (!kidsFilter.isKidsActive()) return;
        let vivo = true;
        const pedidos = tipo === 'live' ? [api.getLiveCategories()]
            : tipo === 'vod' ? [api.getVodCategories()]
                : tipo === 'series' ? [api.getSeriesCategories()]
                    : [api.getLiveCategories(), api.getVodCategories(), api.getSeriesCategories()];
        Promise.all(pedidos)
            .then(listas => {
                if (!vivo) return;
                setSem(semLiberada(listas));
            })
            .catch(() => { /* a própria tela já mostra o erro de rede */ });
        return () => { vivo = false; };
    }, [tipo]);

    if (!sem) return <>{children}</>;
    return (
        <div className="kids-sem-categoria" role="status">
            <strong>{t(AVISO_DE[tipo])}</strong>
            <span className="kids-sem-categoria-dica">
                {t('kidssem_dica')}
            </span>
        </div>
    );
}
