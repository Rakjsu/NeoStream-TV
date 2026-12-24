// @vitest-environment jsdom
//
// Ficha do canal (a tela de OK no card): foco, qualidades, ocultar e guia.
//   #32  Depois de tocar uma variante (FHD/HD/SD) a ficha perdia os botões de
//        qualidade e o foco; ocultar escondia só uma qualidade por toque; e o
//        🔴 (canal anterior) caía na própria variante que acabou de cair.
//   #33  A ficha ficava no programa de horas atrás, e no CH+ a barra do player
//        mostrava o guia do canal ANTERIOR até a resposta chegar.
//   T016 Quando o guia chegava, o ⏮ Reiniciar entrava debaixo do foco: quem
//        estava em 📋 Agenda passava a estar em ⏮ Reiniciar.
//
// O teste monta a PÁGINA DE VERDADE e dirige tudo pelo controle. Só a rede e o
// player são dublês; o dublê expõe o que o player de verdade recebe.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, screen, waitFor } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { storage } from '../services/storage';
import { epgService } from '../services/epgService';
import { hiddenChannels, zapHistory } from '../services/liveExtras';
import { FocusContext } from '../contexts/FocusContext';
import type { LiveStream, Category } from '../types';
import type { ChannelEpg } from '../services/epgService';

const dublê = vi.hoisted(() => ({
    onStreamFailed: undefined as undefined | (() => void),
    onSwitchChannel: undefined as undefined | ((streamId: number) => void),
    onClose: undefined as undefined | (() => void),
    guiaNaBarra: null as string | null,
}));

vi.mock('../components/VideoPlayer', () => ({
    VideoPlayer: (props: {
        title: string;
        liveEpg?: { now: { title: string } | null } | null;
        onStreamFailed?: () => void;
        onSwitchChannel?: (streamId: number) => void;
        onClose?: () => void;
    }) => {
        dublê.onStreamFailed = props.onStreamFailed;
        dublê.onSwitchChannel = props.onSwitchChannel;
        dublê.onClose = props.onClose;
        dublê.guiaNaBarra = props.liveEpg?.now?.title ?? null;
        return <div data-testid="player">{props.title}</div>;
    },
}));

import { LiveTV } from './LiveTV';

function canal(stream_id: number, name: string, extra: Partial<LiveStream> = {}): LiveStream {
    return {
        num: stream_id, name, stream_type: 'live', stream_id, stream_icon: '', epg_channel_id: `epg.${stream_id}`,
        added: '', category_id: '1', custom_sid: '', tv_archive: 0, direct_source: '', tv_archive_duration: 0,
        ...extra,
    };
}
const CATEGORIAS: Category[] = [{ category_id: '1', category_name: 'Esportes', parent_id: 0 }];
const MIN = 60_000;

function tecla(key: string) {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
}
async function assentar() {
    await act(async () => { await Promise.resolve(); });
}
async function abrir(canais: LiveStream[], primeiroCard = canais[0].name) {
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(canais);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(api, 'getLiveStreamUrl').mockImplementation(id => `http://provedor.invalid/live/${id}.ts`);
    const tela = render(
        <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: () => { /* não interessa */ } }}>
            <LiveTV />
        </FocusContext.Provider>
    );
    await screen.findByText(primeiroCard);
    await assentar();
    return tela;
}
const focado = () => document.querySelector('.preview-actions .tv-focused, .preview-variants .tv-focused')?.textContent?.trim();
const vazio: ChannelEpg = { now: null, next: null, programs: [] };

beforeEach(() => {
    installFakeStorage();
    sessionStorage.clear();
    dublê.onStreamFailed = undefined;
    dublê.onSwitchChannel = undefined;
    dublê.onClose = undefined;
    dublê.guiaNaBarra = null;
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

const ESPN = [canal(1, 'ESPN FHD'), canal(2, 'ESPN HD'), canal(3, 'ESPN SD'), canal(4, 'Globo HD')];

describe('ficha do canal com qualidades (#32)', () => {
    it('depois de tocar a SD e voltar, a ficha ainda tem as qualidades e o foco está na SD', async () => {
        vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue(vazio);
        await abrir(ESPN);
        tecla('Enter');
        await assentar();
        // Assistir, Favoritar, Ocultar, Agenda, FHD, HD, SD
        for (let i = 0; i < 6; i++) tecla('ArrowRight');
        expect(focado()).toBe('SD');
        tecla('Enter');
        expect(screen.getByTestId('player').textContent).toBe('ESPN SD');

        act(() => dublê.onClose!());
        await assentar();

        expect(document.querySelectorAll('.variant-btn').length).toBe(3);
        expect(focado()).toBe('SD');
    });

    it('🔵 oculta todas as qualidades de uma vez e diz quantas', async () => {
        vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue(vazio);
        await abrir(ESPN);

        tecla('ColorF3Blue');
        await assentar();

        expect([...hiddenChannels.get()].sort()).toEqual([1, 2, 3]);
        expect(screen.queryByText(/^ESPN/)).toBeNull();
        expect(screen.getByText(/3 qualidades/)).toBeTruthy();
    });

    it('o canal anterior (🔴) não é a variante que caiu: o histórico guarda o grupo', async () => {
        vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue(vazio);
        await abrir([...ESPN]);
        // Globo HD é o 4º card; ESPN é o 1º
        tecla('ArrowRight');
        tecla('Enter'); tecla('Enter'); // abre a ficha e assiste
        await assentar();
        expect(screen.getByTestId('player').textContent).toBe('Globo HD');
        act(() => dublê.onSwitchChannel!(1));
        await assentar();
        act(() => dublê.onStreamFailed!());
        await waitFor(() => expect(screen.getByTestId('player').textContent).toBe('ESPN HD'));

        // O 🔴 do player vai pro "anterior" do histórico: tem de ser a Globo
        expect(zapHistory.previous()).toBe(4);
    });
});

describe('guia da ficha e do player (#33)', () => {
    it('fechar o player atualiza a ficha: o programa de 2 h atrás sai e entra o que está no ar', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const base = new Date(2026, 8, 25, 19, 30, 0).getTime();
        vi.setSystemTime(base);
        const as20 = new Date(2026, 8, 25, 20, 0, 0).getTime();
        const as21 = new Date(2026, 8, 25, 21, 0, 0).getTime();
        const as19 = new Date(2026, 8, 25, 19, 0, 0).getTime();
        const as22 = new Date(2026, 8, 25, 22, 0, 0).getTime();
        const novela = { title: 'Novela', start: as19, end: as20, hasArchive: true } as never;
        const jornal = { title: 'Jornal', start: as21, end: as22, hasArchive: true } as never;
        vi.spyOn(epgService, 'getChannelEpg').mockImplementation(async () =>
            Date.now() < as20 ? { now: novela, next: null, programs: [novela] } : { now: jornal, next: null, programs: [novela, jornal] });
        await abrir([canal(1, 'Canal Um')]);
        tecla('Enter');
        await assentar();
        expect(screen.getByText('Novela')).toBeTruthy();
        tecla('Enter'); // Assistir
        await assentar();

        vi.setSystemTime(as21 + 30 * MIN);
        act(() => dublê.onClose!());
        await assentar();

        expect(screen.getByText('Jornal')).toBeTruthy();
        expect(screen.queryByText('Novela')).toBeNull();
    });

    it('CH+: a barra do player não mostra o guia do canal anterior enquanto o novo não chega', async () => {
        let responderB: (epg: ChannelEpg) => void = () => { /* trocado abaixo */ };
        const programa = (title: string) => ({ title, start: Date.now() - MIN, end: Date.now() + MIN, hasArchive: true }) as never;
        vi.spyOn(epgService, 'getChannelEpg').mockImplementation(id => id === 1
            ? Promise.resolve({ now: programa('Programa do A'), next: null, programs: [] })
            : new Promise<ChannelEpg>(resolve => { responderB = resolve; }));
        await abrir([canal(1, 'Alfa'), canal(2, 'Bravo')]);
        tecla('Enter'); tecla('Enter');
        await assentar();
        await waitFor(() => expect(dublê.guiaNaBarra).toBe('Programa do A'));

        act(() => dublê.onSwitchChannel!(2));
        await assentar();
        expect(screen.getByTestId('player').textContent).toBe('Bravo');
        expect(dublê.guiaNaBarra).toBeNull();

        await act(async () => { responderB({ now: programa('Programa do B'), next: null, programs: [] }); });
        await waitFor(() => expect(dublê.guiaNaBarra).toBe('Programa do B'));
    });
});

describe('T016: a chegada do guia não mexe no botão focado', () => {
    it('quem está em 📋 Agenda continua nela quando o ⏮ Reiniciar aparece', async () => {
        const programa = { title: 'Jornal', start: Date.now() - 10 * MIN, end: Date.now() + 50 * MIN, hasArchive: true } as never;
        let chegou: (epg: ChannelEpg) => void = () => { /* trocado abaixo */ };
        vi.spyOn(epgService, 'getChannelEpg').mockImplementation(
            () => new Promise<ChannelEpg>(resolve => { chegou = resolve; }));
        await abrir([canal(1, 'Canal Um', { tv_archive: 1, tv_archive_duration: 3 })]);
        tecla('Enter');
        await assentar();
        // Assistir, Favoritar, Ocultar, Agenda — o guia ainda não chegou
        tecla('ArrowRight'); tecla('ArrowRight'); tecla('ArrowRight');
        expect(focado()).toBe('📋 Agenda');

        await act(async () => { chegou({ now: programa, next: null, programs: [programa] }); });

        expect(screen.getByText('⏮ Reiniciar')).toBeTruthy();
        expect(focado()).toBe('📋 Agenda');
    });
});

describe('ficha de canal SEM guia não herda o programa de outro canal (#33)', () => {
    it('OK, OK no canal B antes de o guia chegar: a ficha de B não mostra o programa de A nem o Reiniciar', async () => {
        const programa = { title: 'Programa do A', start: Date.now() - MIN, end: Date.now() + 40 * MIN, hasArchive: true } as never;
        // O player também pede o guia de B: todos os pedidos de B ficam pendentes juntos
        const pendentesB: Array<(epg: ChannelEpg) => void> = [];
        vi.spyOn(epgService, 'getChannelEpg').mockImplementation(id => id === 1
            ? Promise.resolve({ now: programa, next: null, programs: [programa] })
            : new Promise<ChannelEpg>(resolve => { pendentesB.push(resolve); }));
        await abrir([canal(1, 'Alfa', { tv_archive: 1, tv_archive_duration: 3 }), canal(2, 'Bravo', { tv_archive: 1, tv_archive_duration: 3 })]);
        tecla('Enter'); // ficha de A
        await assentar();
        expect(screen.getByText('Programa do A')).toBeTruthy();
        tecla('Backspace');
        tecla('ArrowRight');
        tecla('Enter'); tecla('Enter'); // ficha de B e Assistir, antes de o guia chegar
        await assentar();
        expect(screen.getByTestId('player').textContent).toBe('Bravo');

        await act(async () => { pendentesB.forEach(responder => responder(vazio)); });
        act(() => dublê.onClose!());
        await assentar();

        expect(screen.getByText('Sem programação disponível')).toBeTruthy(); // a ficha é a de B
        expect(screen.queryByText('Programa do A')).toBeNull();
        expect(screen.queryByText('⏮ Reiniciar')).toBeNull();
    });
});

describe('ocultar e mostrar pela ficha (#32)', () => {
    it('Ocultar e depois Mostrar no mesmo botão devolve as 3 qualidades', async () => {
        vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue(vazio);
        await abrir(ESPN);
        tecla('Enter');
        await assentar();
        tecla('ArrowRight'); tecla('ArrowRight'); // Assistir → Favoritar → Ocultar
        expect(focado()).toBe('🙈 Ocultar');
        tecla('Enter');
        await assentar();
        expect([...hiddenChannels.get()].sort()).toEqual([1, 2, 3]);

        tecla('Enter'); // o mesmo botão, agora "Mostrar"
        await assentar();

        expect([...hiddenChannels.get()]).toEqual([]);
    });

    it('🔵 duas vezes dentro da ficha também volta ao estado de antes', async () => {
        vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue(vazio);
        await abrir(ESPN);
        tecla('Enter');
        await assentar();
        tecla('ColorF3Blue'); await assentar();
        expect([...hiddenChannels.get()].sort()).toEqual([1, 2, 3]);
        tecla('ColorF3Blue'); await assentar();
        expect([...hiddenChannels.get()]).toEqual([]);
    });
});

describe('🔴 canal anterior com a variante no histórico (#32)', () => {
    it('SD escolhida na ficha, troca para a Globo: o 🔴 volta à SD, não à FHD', async () => {
        vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue(vazio);
        await abrir(ESPN);
        tecla('Enter');
        await assentar();
        for (let i = 0; i < 6; i++) tecla('ArrowRight');
        tecla('Enter'); // ESPN SD
        await assentar();
        act(() => dublê.onSwitchChannel!(4));
        await assentar();
        expect(zapHistory.previous()).toBe(3);
    });

    it('ligar no último canal sendo uma variante: o histórico não guarda as outras do grupo', async () => {
        vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue(vazio);
        sessionStorage.setItem('neostream_autoplay_last', '1');
        zapHistory.push(4);
        zapHistory.push(1);
        storage.setLastChannel(3);
        await abrir(ESPN);
        await waitFor(() => expect(screen.getByTestId('player').textContent).toBe('ESPN SD'));
        expect(zapHistory.get()).toEqual([3, 4]);
    });

    it('queda para uma qualidade de OUTRA categoria (sem agrupar): o 🔴 volta ao canal anterior', async () => {
        vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue(vazio);
        localStorage.setItem('neostream_group_variants', 'off');
        await abrir([canal(1, 'ESPN FHD'), canal(2, 'ESPN HD', { category_id: '2' }), canal(4, 'Globo HD')]);
        // Globo é o 3º card
        tecla('ArrowRight'); tecla('ArrowRight');
        tecla('Enter'); tecla('Enter');
        await assentar();
        expect(screen.getByTestId('player').textContent).toBe('Globo HD');
        act(() => dublê.onSwitchChannel!(1));
        await assentar();
        act(() => dublê.onStreamFailed!());
        await waitFor(() => expect(screen.getByTestId('player').textContent).toBe('ESPN HD'));
        expect(zapHistory.previous()).toBe(4);
    });
});

describe('🔴 e Mostrar nos casos de borda (#32)', () => {
    it('sem agrupar, FHD → HD pela ficha e 🔴: volta à FHD, que é outro card', async () => {
        vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue(vazio);
        localStorage.setItem('neostream_group_variants', 'off');
        await abrir(ESPN);
        tecla('Enter'); tecla('Enter'); // ficha e assistir: ESPN FHD
        await assentar();
        expect(screen.getByTestId('player').textContent).toBe('ESPN FHD');
        act(() => dublê.onSwitchChannel!(2));
        await assentar();
        expect(screen.getByTestId('player').textContent).toBe('ESPN HD');
        expect(zapHistory.previous()).toBe(1);
    });

    it('Ocultar e Mostrar não devolve a qualidade que a pessoa já tinha escondido antes', async () => {
        vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue(vazio);
        hiddenChannels.toggle(1); // só a FHD ruim já estava oculta
        await abrir(ESPN, 'ESPN HD');
        tecla('Enter');
        await assentar();
        tecla('ArrowRight'); tecla('ArrowRight');
        expect(focado()).toBe('🙈 Ocultar');
        tecla('Enter');
        await assentar();
        expect([...hiddenChannels.get()].sort()).toEqual([1, 2, 3]);
        expect(screen.getByText(/oculto \(2 qualidades\)/)).toBeTruthy();

        tecla('Enter'); // Mostrar
        await assentar();

        expect([...hiddenChannels.get()]).toEqual([1]);
        expect(screen.getByText(/visível de novo \(2 qualidades\)/)).toBeTruthy();
    });
});

describe('T016: botão focado que some e volta', () => {
    it('Reiniciar some (guia vazio) e volta: o foco fica em Assistir, não pula de volta', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
        const programa = { title: 'Jornal', start: Date.now() - 10 * MIN, end: Date.now() + 50 * MIN, hasArchive: true } as never;
        const respostas: ChannelEpg[] = [];
        vi.spyOn(epgService, 'getChannelEpg').mockImplementation(async () =>
            respostas.shift() ?? { now: programa, next: null, programs: [programa] });
        await abrir([canal(1, 'Canal Um', { tv_archive: 1, tv_archive_duration: 3 })]);
        tecla('Enter');
        await assentar();
        // Assistir, Favoritar, Ocultar, Reiniciar
        tecla('ArrowRight'); tecla('ArrowRight'); tecla('ArrowRight');
        expect(focado()).toBe('⏮ Reiniciar');

        // o programa acaba: a busca seguinte vem sem programa no ar
        vi.setSystemTime(Date.now() + 55 * MIN);
        respostas.push(vazio);
        await act(async () => { vi.advanceTimersByTime(60000); });
        await assentar();
        expect(focado()).toBe('▶ Assistir');

        // na busca seguinte o guia volta com o botão
        const novo = { title: 'Novela', start: Date.now() - MIN, end: Date.now() + 50 * MIN, hasArchive: true } as never;
        respostas.push({ now: novo, next: null, programs: [novo] });
        await act(async () => { vi.advanceTimersByTime(60000); });
        await assentar();
        expect(screen.getByText('⏮ Reiniciar')).toBeTruthy();
        expect(focado()).toBe('▶ Assistir');
    });
});
