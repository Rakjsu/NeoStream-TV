// @vitest-environment jsdom
//
// #11 — os cards da Home: a barra de progresso e o selo NOVOS EPS eram
// `position: absolute` sem nenhum ancestral posicionado dentro do card, e se
// prendiam à página inteira (um risco de 4px atravessando a tela e um selo
// solto no canto, em cima da data). Capa vazia mostrava o ícone de imagem
// quebrada com o nome em texto. O primeiro cartão do topo ficava sem anel.
//
// A Home é a de verdade, com a folha Home.css carregada no jsdom: o que se
// confere é o que o navegador resolveria (quem é o ancestral posicionado).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import { readFileSync } from 'fs';
import path from 'path';
import type { Series, VODStream } from '../types';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { progressService } from '../services/progressService';
import { newEpisodes } from '../services/catalogExtras';
import { Home } from './Home';
import { expandirVariaveis } from '../testing/variaveisDoTema';

function serie(id: number, nome: string, cover: string, lastModified: string): Series {
    return {
        series_id: id, name: nome, cover, category_id: '2', last_modified: lastModified,
        plot: '', genre: '', rating: '', release_date: '',
    } as unknown as Series;
}

let estilo: HTMLStyleElement;

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    estilo = document.createElement('style');
    estilo.textContent = readFileSync(path.join(__dirname, 'Home.css'), 'utf-8');
    document.head.appendChild(estilo);
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue([
        { stream_id: 1, name: 'Filme Sem Capa', stream_icon: '', cover: '', category_id: '1', added: '0' } as unknown as VODStream,
    ]);
    // Série 7: seguida (tem progresso) e com episódio novo; série 8 sem capa
    vi.spyOn(api, 'getSeries').mockResolvedValue([
        serie(7, 'Série Nova', 'capa7.jpg', '200'),
        serie(8, 'Série Sem Capa', '', '0'),
    ]);
    progressService.saveSeries({
        seriesId: '7', seriesName: 'Série Nova', poster: 'capa7.jpg', season: 1, episode: 1,
        episodeId: '7-e1', time: 600, duration: 2700,
    });
    newEpisodes.seed([{ seriesId: '7', lastModified: '100' }]);
});

afterEach(async () => {
    cleanup();
    estilo.remove();
    await new Promise(r => setTimeout(r, 0));
    vi.restoreAllMocks();
});

async function montar(): Promise<void> {
    render(<Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />);
    await waitFor(() => expect(document.querySelector('#home-newepisodes .content-card')).not.toBeNull());
}

/** Primeiro ancestral que o navegador usaria como referência do absolute. */
function referencia(el: Element): Element | null {
    for (let p = el.parentElement; p; p = p.parentElement) {
        if (getComputedStyle(p).position !== 'static') return p;
    }
    return null;
}

describe('Home — cards', () => {
    it('a barra de progresso e o selo NOVOS EPS se prendem ao card, não à página', async () => {
        await montar();
        const barra = document.querySelector('.continue-progress')!;
        const selo = document.querySelector('.new-episodes-badge')!;
        expect(referencia(barra)?.closest('.content-card')).not.toBeNull();
        expect(referencia(selo)?.closest('.content-card')).not.toBeNull();
    });

    it('o nome cabe em duas linhas dentro da caixa de 65px, sem terceira linha', async () => {
        await montar();
        const estilo = getComputedStyle(document.querySelector('#home-newepisodes .card-title')!);
        // 55 de altura + 10 de margem = os 65px de que o número do Top 10 depende
        expect(estilo.height).toBe('55px');
        expect(estilo.marginBottom).toBe('10px');
    });

    it('capa vazia não monta <img> quebrada, em nenhuma fileira', async () => {
        await montar();
        for (const secao of ['home-series', 'home-movies']) {
            const card = Array.from(document.querySelectorAll(`#${secao} .content-card`))
                .find(c => /Sem Capa/.test(c.textContent || ''))!;
            expect(card.querySelector('img')).toBeNull();
            expect(card.querySelector('.card-placeholder')).not.toBeNull();
        }
    });

    it('o contador focado do topo (Canais) tem anel, não só sombra', async () => {
        await montar();
        const sombra = expandirVariaveis(getComputedStyle(document.querySelector('.stat-card-live.tv-focused')!).boxShadow);
        expect(sombra).toMatch(/0 0 0 4px/);
    });

    it('não repete a margem do menu lateral (o App já a dá): sem faixa preta entre o menu e a Home', async () => {
        await montar();
        const margem = getComputedStyle(document.querySelector('.home-page')!).marginLeft;
        expect(['', '0', '0px']).toContain(margem);
    });
});
