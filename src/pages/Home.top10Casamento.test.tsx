// @vitest-environment jsdom
//
// T034 — o Top 10 da Home normalizava o catálogo INTEIRO para casar no máximo
// 40 nomes, e de novo a cada vez que a Home montava.
//
// O casamento montava um Map com uma entrada por título (filmes + séries),
// cada chave um `normalizeSearch` (NFD + regex de acento + minúsculas). A Home
// desmonta e remonta a cada ida e volta pelo menu, e a api devolve o MESMO
// catálogo do cache de memória: o NFD de milhares de títulos era pago de novo
// toda vez, para resolver ≤ 40 chaves. O conserto inverte o casamento (as
// entradas do uso viram as chaves) e lê o nome de cada título pelo
// `searchNameOf`, o memo por objeto que a busca de Filmes/Séries já usa.
//
// A Home é a de verdade; só a rede é de mentira (e devolve o mesmo array a
// cada chamada, como o cache de memória da api). O uso é gravado pelo
// `usageStats` de verdade, do jeito que os players gravam.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import type { Series, VODStream } from '../types';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { usageStats } from '../services/usageStats';
import { Home } from './Home';

// Capa própria por objeto: é por ela que se vê QUAL dos homônimos entrou
function filme(id: number, nome: string): VODStream {
    return {
        num: id, name: nome, stream_type: 'movie', stream_id: id, stream_icon: `f${id}.jpg`,
        container_extension: 'mp4', custom_sid: '', direct_source: '', added: '0',
        category_id: '1', rating: '', rating_5based: 0,
    } as unknown as VODStream;
}

function serie(id: number, nome: string): Series {
    return {
        series_id: id, name: nome, cover: `s${id}.jpg`, category_id: '2', last_modified: '0',
        plot: '', genre: '', rating: '', release_date: '',
    } as unknown as Series;
}

// Catálogo grande o bastante para o custo por título aparecer na conta, com
// acento de propósito (é o caso em que o NFD trabalha de verdade)
const FILMES: VODStream[] = [
    ...Array.from({ length: 3000 }, (_, i) => filme(i + 1, `Ação ${i + 1}`)),
    filme(90001, 'Coração Valente'),
    // Mesmo nome de um canal ao vivo assistido: o uso do CANAL não o promove
    filme(90003, 'Cine Clássico'),
    // Homônimo de uma série: a série vence (a regra de antes, preservada)
    filme(90004, 'Duplo'),
    // Nome repetido no catálogo: o ÚLTIMO vence (a regra de antes, preservada)
    filme(90006, 'Repetido'),
    filme(90007, 'Repetido'),
    // Título com " - " no próprio nome: o nome COMPLETO vence o prefixo
    filme(90008, 'Missão'),
    filme(90009, 'Missão - Parte 2'),
];
const SERIES: Series[] = [
    ...Array.from({ length: 1000 }, (_, i) => serie(i + 1, `Série ${i + 1}`)),
    serie(90002, 'Série Boa'),
    serie(90005, 'Duplo'),
];
const TITULOS_DO_CATALOGO = FILMES.length + SERIES.length;

/** Uso gravado como os players gravam: `kind`, nome exibido e segundos. */
function gravarUso(): void {
    // Sem acento e em outra caixa: só casa se a normalização valer dos dois lados
    usageStats.record('movie', 'CORACAO VALENTE', 5000);
    // Canal ao vivo não entra no Top 10, nem quando há um filme de mesmo nome
    usageStats.record('live', 'Cine Clássico', 4900);
    usageStats.record('movie', 'Duplo', 4800);
    usageStats.record('movie', 'Repetido', 4700);
    usageStats.record('movie', 'Missão - Parte 2', 4600);
    // Episódio: o nome gravado é "Série - T1 E2"; casa pelo prefixo
    usageStats.record('series', 'Série Boa - T1 E2', 4000);
    // Outro episódio da MESMA série não ocupa uma segunda vaga
    usageStats.record('series', 'Série Boa - T1 E3', 3500);
    // Título que saiu do catálogo: não casa e não ocupa vaga
    usageStats.record('movie', 'Não Existe Mais', 3000);
    for (let i = 1; i <= 12; i++) usageStats.record('movie', `Ação ${i}`, 2000 - i);
}

const ESPERADO: Array<[string, string]> = [
    ['Coração Valente', 'f90001.jpg'],
    ['Duplo', 's90005.jpg'],
    ['Repetido', 'f90007.jpg'],
    ['Missão - Parte 2', 'f90009.jpg'],
    ['Série Boa', 's90002.jpg'],
    ...Array.from({ length: 5 }, (_, i): [string, string] => [`Ação ${i + 1}`, `f${i + 1}.jpg`]),
];

const top10 = () => Array.from(document.querySelectorAll('#home-top10 .content-card')).map(card => [
    card.querySelector('.card-title')?.textContent?.trim() ?? '',
    card.querySelector('img')?.getAttribute('src') ?? '',
]);

async function montarHomeAteOTop10(): Promise<void> {
    render(<Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />);
    await waitFor(() => expect(top10()).toEqual(ESPERADO));
}

/** Deixa a carga pendente da Home (cache de boot) terminar antes de seguir. */
async function drenar(): Promise<void> {
    await new Promise(r => setTimeout(r, 0));
}

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue([]);
    // O MESMO array a cada chamada, como o cache de memória da api devolve
    vi.spyOn(api, 'getVODStreams').mockResolvedValue(FILMES);
    vi.spyOn(api, 'getSeries').mockResolvedValue(SERIES);
    gravarUso();
});

afterEach(async () => {
    cleanup();
    await drenar();
    vi.restoreAllMocks();
});

describe('Home — Top 10 casado com o catálogo', () => {
    it('casa pelo nome normalizado (completo antes do prefixo do episódio), resolve homônimos como antes, pula ao vivo, repetido e sem par, e para em 10', async () => {
        await montarHomeAteOTop10();
        expect(top10()).toHaveLength(10);
    });

    it('voltar para a Home com o MESMO catálogo não normaliza os títulos de novo', async () => {
        // 1ª visita: o catálogo chega e o Top 10 aparece
        await montarHomeAteOTop10();
        cleanup();
        await drenar();

        // Ida e volta pelo menu: a Home remonta sobre o mesmo catálogo
        const normalize = vi.spyOn(String.prototype, 'normalize');
        const guardaNoMap = vi.spyOn(Map.prototype, 'set');
        await montarHomeAteOTop10();
        const chamadas = normalize.mock.calls.length;
        const doCatalogo = new Set<unknown>([...FILMES, ...SERIES]);
        const entradasNoMap = guardaNoMap.mock.calls.filter(([, valor]) => doCatalogo.has(valor)).length;
        normalize.mockRestore();
        guardaNoMap.mockRestore();

        // Antes: uma chamada por título do catálogo (4009) a cada visita.
        // Consertado: só as entradas do uso são normalizadas de novo.
        expect(TITULOS_DO_CATALOGO).toBeGreaterThan(4000);
        expect(chamadas).toBeLessThanOrEqual(usageStats.summary(40).topItems.length);
        // E o casamento não monta mais um Map com uma entrada por título: só
        // os títulos que casam com o uso entram nele
        expect(entradasNoMap).toBeLessThanOrEqual(usageStats.summary(40).topItems.length);
    });
});
