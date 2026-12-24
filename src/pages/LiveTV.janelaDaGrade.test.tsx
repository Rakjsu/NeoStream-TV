// @vitest-environment jsdom
//
// 🧱 A grade da TV ao vivo crescia sem teto (T080) — o mesmo defeito que o
// T020 consertou em Filmes e que ficou pra trás aqui.
//
// `visibleCount` subia 24 cards a cada ↓ perto do fim (e a cada → perto do
// fim, e 12 na rolagem do mouse perto dos 80%) e NUNCA encolhia. Segurar ↓
// numa lista de milhares de canais montava todos, do índice 0 ao cursor. E o
// foco do "último canal assistido" caía além da fatia inicial: o anel ficava
// num card que nem existia.
//
// O card de canal é BAIXO (~86 px com o gap): a tela mostra ~12 fileiras, não
// as ~4 da grade de pôsteres. Uma janela com as medidas de Filmes cortaria o
// topo no meio do que a tela mostra — por isso o teste cobra, a cada passo,
// que as fileiras à vista acima do focado estejam montadas.
//
// Aqui roda a página DE VERDADE (só a rede e o player são dublês). O jsdom
// não faz layout, então o teste dá a cada card o `offsetTop` que ele teria na
// grade INTEIRA (fileira × passo).
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent, waitFor } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { epgService } from '../services/epgService';
import { storage } from '../services/storage';
import { FocusContext, type FocusZone } from '../contexts/FocusContext';
import type { LiveStream, Category } from '../types';

vi.mock('../components/VideoPlayer', () => ({
    VideoPlayer: (props: { title: string }) => <div data-testid="player">{props.title}</div>,
}));

import { LiveTV } from './LiveTV';
import { COLUNAS_DA_GRADE } from './liveTvGrade';

const TOTAL = 600;           // o dobro do teto do teste
const COLUNAS = COLUNAS_DA_GRADE; // as mesmas do CSS e do D-pad
const PASSO = 86;            // card de canal (~74 px) + gap de 12 px
const TOPO_DA_GRADE = 12;    // padding-top do .livetv-content
const ALTURA_DA_TELA = 1000; // o que sobra de 1080p abaixo do cabeçalho
/** Fileiras que a tela mostra: descendo, estão todas ACIMA do focado. */
const FILEIRAS_A_VISTA = Math.floor(ALTURA_DA_TELA / PASSO);
/**
 * Teto de cards montados que o teste aceita: 50 fileiras (300 cards). A tela
 * mostra ~12; o resto é folga. O número exato é do código; o teste só cobra
 * que EXISTE — e a lista tem o dobro dele.
 */
const TETO = 50 * COLUNAS;
/** Centenas de teclas, cada uma com um render da página: folga pro CI mais lento. */
const LONGO = 60_000;

function canal(id: number): LiveStream {
    return {
        num: id,
        name: `Canal n${id}`, // sem sufixo de qualidade: o 🧬 não junta dois
        stream_type: 'live',
        stream_id: id,
        stream_icon: '',
        epg_channel_id: `epg.${id}`,
        added: '',
        category_id: '1',
        custom_sid: '',
        tv_archive: 0,
        direct_source: '',
        tv_archive_duration: 0,
    };
}
const CATEGORIAS: Category[] = [{ category_id: '1', category_name: 'Variedades', parent_id: 0 }];

/** Índice ABSOLUTO (0-based) do canal que o card mostra — sai do nome (sem os selos). */
function indiceDoCard(card: Element): number {
    const nome = card.querySelector('.channel-name');
    const texto = Array.from(nome?.childNodes ?? [])
        .filter(node => node.nodeType === Node.TEXT_NODE)
        .map(node => node.textContent ?? '')
        .join('')
        .trim();
    const m = /^Canal n(\d+)$/.exec(texto);
    if (!m) throw new Error(`card com nome inesperado: "${texto}" — o teste não sabe onde ele fica`);
    return Number(m[1]) - 1;
}

// ---- geometria falsa ----------------------------------------------------
let offsetTopOriginal: PropertyDescriptor | undefined;
beforeAll(() => {
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
    offsetTopOriginal = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop');
    Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
        configurable: true,
        get(this: HTMLElement) {
            if (this.classList.contains('channels-grid')) return TOPO_DA_GRADE;
            if (this.classList.contains('channel-card')) {
                return TOPO_DA_GRADE + Math.floor(indiceDoCard(this) / COLUNAS) * PASSO;
            }
            return 0;
        },
    });
});
afterAll(() => {
    if (offsetTopOriginal) Object.defineProperty(HTMLElement.prototype, 'offsetTop', offsetTopOriginal);
});

let setFocusZone: ReturnType<typeof vi.fn<(zone: FocusZone) => void>>;

beforeEach(() => {
    installFakeStorage();
    sessionStorage.clear();
    setFocusZone = vi.fn<(zone: FocusZone) => void>();
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(Array.from({ length: TOTAL }, (_, i) => canal(i + 1)));
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(api, 'getLiveStreamUrl').mockImplementation(id => `http://provedor.invalid/live/${id}.ts`);
    vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue({ now: null, next: null, programs: [] });
});
afterEach(async () => {
    cleanup();
    // A carga da página desmontada ainda grava a lista no cache de boot depois
    // do cleanup: deixa terminar aqui, senão cai no teste seguinte (PR #92)
    await new Promise(resolve => setTimeout(resolve, 0));
    vi.restoreAllMocks();
});

// ---- ajudantes ----------------------------------------------------------
const cards = () => [...document.querySelectorAll('.channel-card')];
const grade = () => document.querySelector('.channels-grid') as HTMLElement;
const rolagem = () => document.querySelector('.livetv-content') as HTMLElement;
const focado = () => cards().filter(c => c.classList.contains('tv-focused'));

async function renderizar() {
    const pagina = render(
        <FocusContext.Provider value={{ focusZone: 'content', setFocusZone }}>
            <LiveTV />
        </FocusContext.Provider>,
    );
    await waitFor(() => expect(api.getLiveStreams).toHaveBeenCalled());
    await waitFor(() => expect(cards().length).toBeGreaterThan(COLUNAS));
    return pagina;
}

async function montar() {
    const pagina = await renderizar();
    // A CONDIÇÃO final: a grade DESTE teste com o anel no 1º canal
    await waitFor(() => {
        expect(indiceDoCard(cards()[0])).toBe(0);
        expect(focado().map(indiceDoCard)).toEqual([0]);
    });
    return pagina;
}

// Cada tecla num act ASSÍNCRONO: a página responde a promessas resolvidas
// fora do act (EPG, logos) e o useTVNavigation troca o ouvinte num effect
async function tecla(key: string) {
    await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        await Promise.resolve();
    });
}
const baixo = () => tecla('ArrowDown');
const cima = () => tecla('ArrowUp');

/** Os invariantes que valem a CADA passo, com o índice que deveria estar focado. */
function conferir(focoEsperado: number, passo: string, aVistaAcima = FILEIRAS_A_VISTA) {
    const montados = cards();
    expect(montados.length, `${passo}: ${montados.length} cards montados (teto ${TETO})`).toBeLessThanOrEqual(TETO);

    const focados = focado();
    expect(focados, `${passo}: o card focado tem de estar MONTADO (senão o scroll não acha)`).toHaveLength(1);
    expect(indiceDoCard(focados[0]), `${passo}: o anel está no canal errado`).toBe(focoEsperado);

    // Os montados são uma faixa contínua da lista, começando no início de uma fileira
    const indices = montados.map(indiceDoCard);
    const primeiro = indices[0];
    expect(primeiro % COLUNAS, `${passo}: janela começando no meio de uma fileira`).toBe(0);
    indices.forEach((indice, i) => expect(indice).toBe(primeiro + i));

    // O que a tela mostra ACIMA do focado também está montado: com fileiras
    // baixas, é mais que o dobro do que Filmes precisa
    const linhaDoFoco = Math.floor(focoEsperado / COLUNAS);
    const primeiraAVista = Math.max(0, linhaDoFoco - aVistaAcima);
    expect(primeiro / COLUNAS, `${passo}: a fileira ${primeiraAVista}, à vista acima do focado, não está montada`)
        .toBeLessThanOrEqual(primeiraAVista);

    // O espaçador ocupa exatamente as fileiras que NÃO estão montadas acima
    const espacador = parseFloat(grade().style.paddingTop || '0');
    expect(espacador, `${passo}: espaçador não bate com as ${primeiro / COLUNAS} fileiras de cima`)
        .toBe((primeiro / COLUNAS) * PASSO);
}

describe('TV ao vivo — a grade de canais tem teto de cards montados (T080)', () => {
    it('a grade recebe o número de colunas da constante do D-pad (o CSS lê esta variável)', async () => {
        await montar();
        const grade = document.querySelector('.channels-grid') as HTMLElement;
        expect(grade.style.getPropertyValue('--ns-colunas-grade')).toBe(String(COLUNAS_DA_GRADE));
    });

    it('de saída, a primeira tela inteira de canais está montada', async () => {
        await montar();
        const indices = new Set(cards().map(indiceDoCard));
        for (let linha = 0; linha <= FILEIRAS_A_VISTA; linha++) {
            expect(indices.has(linha * COLUNAS), `fileira ${linha} na primeira tela e não montada`).toBe(true);
        }
    });

    it('segurar ↓ até o fim de 600 canais nunca passa do teto; o focado e a tela acima dele estão sempre montados', async () => {
        await montar();
        conferir(0, 'início');
        for (let linha = 1; linha < TOTAL / COLUNAS; linha++) {
            await baixo();
            conferir(linha * COLUNAS, `↓ nº ${linha}`);
        }
        expect(cards().some(c => indiceDoCard(c) === TOTAL - 1)).toBe(true);
    }, LONGO);

    it('e subir de volta com ↑ remonta as fileiras de cima (e a tela abaixo do foco) até o topo', async () => {
        await montar();
        const fundo = 80;
        for (let linha = 1; linha <= fundo; linha++) await baixo();
        expect(indiceDoCard(cards()[0]), 'a janela nem chegou a andar').toBeGreaterThan(0);
        for (let linha = fundo - 1; linha >= 0; linha--) {
            await cima();
            conferir(linha * COLUNAS, `↑ até a fileira ${linha}`, 0);
            // Subindo, o focado está no TOPO da tela: o que ela mostra abaixo
            // dele também tem de estar montado
            const ultimoMontado = indiceDoCard(cards()[cards().length - 1]);
            const ultimaAVista = Math.min(TOTAL / COLUNAS - 1, linha + FILEIRAS_A_VISTA);
            expect(Math.floor(ultimoMontado / COLUNAS), `↑ fileira ${linha}: a fileira ${ultimaAVista}, à vista abaixo, não está montada`)
                .toBeGreaterThanOrEqual(ultimaAVista);
        }
        expect(indiceDoCard(cards()[0])).toBe(0);
        expect(parseFloat(grade().style.paddingTop || '0')).toBe(0);
    }, LONGO);

    it('o foco no último canal assistido (lá embaixo na lista) cai num card MONTADO, sem montar tudo acima', async () => {
        storage.setLastChannel(451); // índice 450, fileira 75
        await renderizar();
        await waitFor(() => expect(focado().map(indiceDoCard), 'o anel não está num card montado do último canal').toEqual([450]));
        conferir(450, 'último canal');
    });

    it('rolar com o mouse até o meio monta a região da tela, não tudo que ficou acima', async () => {
        await montar();
        const caixa = rolagem();
        const linhaNoTopo = 70;
        Object.defineProperty(caixa, 'clientHeight', { configurable: true, value: ALTURA_DA_TELA });
        Object.defineProperty(caixa, 'scrollTop', {
            configurable: true, writable: true, value: TOPO_DA_GRADE + linhaNoTopo * PASSO,
        });
        act(() => { caixa.dispatchEvent(new Event('scroll')); });

        const montados = cards();
        expect(montados.length).toBeLessThanOrEqual(TETO);
        const indices = new Set(montados.map(indiceDoCard));
        for (let linha = linhaNoTopo; linha <= linhaNoTopo + FILEIRAS_A_VISTA; linha++) {
            expect(indices.has(linha * COLUNAS), `fileira ${linha} na tela e não montada`).toBe(true);
        }
        const primeiro = indiceDoCard(montados[0]);
        expect(parseFloat(grade().style.paddingTop || '0')).toBe((primeiro / COLUNAS) * PASSO);
    });

    it('a rolagem que o próprio ↓ provoca não desmonta o que ele acabou de montar', async () => {
        // Na TV o D-pad também rola a grade (o efeito que traz o focado pra
        // tela), e esse `scroll` cai no MESMO ouvinte do mouse. Se ele usasse
        // as medidas da grade de pôsteres (teto de 16 fileiras), cada ↓
        // montaria ~13 fileiras e o scroll logo depois as desmontaria: dezenas
        // de cards nascendo e morrendo a cada tecla. O jsdom não rola sozinho,
        // então o teste faz o scroll que a página faria.
        await montar();
        const fileira = 40;
        for (let linha = 1; linha <= fileira; linha++) await baixo();
        conferir(fileira * COLUNAS, `↓ até a fileira ${fileira}`);
        const antes = cards().map(indiceDoCard);

        // Onde o efeito de scroll da página deixa o focado: com o pé dele
        // MARGEM_DO_SCROLL acima do pé da tela (o "+ 80" do LiveTV.tsx)
        const MARGEM_DO_SCROLL = 80;
        const caixa = rolagem();
        Object.defineProperty(caixa, 'clientHeight', { configurable: true, value: ALTURA_DA_TELA });
        Object.defineProperty(caixa, 'scrollTop', {
            configurable: true, writable: true,
            value: TOPO_DA_GRADE + (fileira + 1) * PASSO + MARGEM_DO_SCROLL - ALTURA_DA_TELA,
        });
        act(() => { caixa.dispatchEvent(new Event('scroll')); });

        const depois = new Set(cards().map(indiceDoCard));
        const desmontados = antes.filter(indice => !depois.has(indice));
        expect(desmontados, 'o scroll do próprio D-pad desmontou cards que o ↓ tinha acabado de montar').toEqual([]);
        conferir(fileira * COLUNAS, 'depois do scroll do D-pad');
    }, LONGO);

    it('rolar com o mouse até o fundo e depois buscar mostra o resultado, não uma grade vazia', async () => {
        await montar();
        const caixa = rolagem();
        Object.defineProperty(caixa, 'clientHeight', { configurable: true, value: ALTURA_DA_TELA });
        Object.defineProperty(caixa, 'scrollTop', {
            configurable: true, writable: true, value: TOPO_DA_GRADE + 90 * PASSO,
        });
        act(() => { caixa.dispatchEvent(new Event('scroll')); });
        expect(indiceDoCard(cards()[0]), 'a rolagem nem levou a janela pra baixo').toBeGreaterThan(0);

        const busca = document.querySelector('.search-input') as HTMLInputElement;
        act(() => { fireEvent.change(busca, { target: { value: 'Canal n7' } }); });

        // "Canal n7" e "Canal n70".."Canal n79"
        await waitFor(() => {
            const achados = cards().map(indiceDoCard).sort((a, b) => a - b);
            expect(achados, 'a busca achou 11 canais e a grade não mostra todos').toEqual(
                [6, ...Array.from({ length: 10 }, (_, i) => 69 + i)],
            );
        });
        expect(parseFloat(grade().style.paddingTop || '0'), 'espaçador sobrou acima do resultado').toBe(0);
    });

    it('sair da página desarma o ouvinte de rolagem', async () => {
        const armados = new Set<EventListenerOrEventListenerObject>();
        const add = EventTarget.prototype.addEventListener;
        const remove = EventTarget.prototype.removeEventListener;
        vi.spyOn(EventTarget.prototype, 'addEventListener').mockImplementation(function (this: EventTarget, tipo, fn, opcoes) {
            if (tipo === 'scroll' && this instanceof HTMLElement && this.classList.contains('livetv-content') && fn) armados.add(fn);
            return add.call(this, tipo, fn, opcoes);
        });
        vi.spyOn(EventTarget.prototype, 'removeEventListener').mockImplementation(function (this: EventTarget, tipo, fn, opcoes) {
            if (tipo === 'scroll' && fn) armados.delete(fn);
            return remove.call(this, tipo, fn, opcoes);
        });

        const pagina = await montar();
        await baixo();
        expect(armados.size, 'a grade precisa ouvir a rolagem do mouse').toBeGreaterThan(0);
        pagina.unmount();
        expect(armados.size, 'ouvinte de rolagem vivo depois de sair da página').toBe(0);
    });
});

// Execução: npx vitest run src/pages/LiveTV.janelaDaGrade.test.tsx
