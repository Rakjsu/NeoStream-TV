// @vitest-environment jsdom
//
// O aviso de lembrete assume a zona de foco 'overlay' e a TV inteira tem de
// obedecer: só o painel ⏰ Meus lembretes desligava o próprio controle nessa
// zona. Com o guia, a agenda, ⭐ Agora nos favoritos ou ⚽ Jogos de hoje abertos,
// o OK do aviso ("Assistir agora") agia TAMBÉM no painel de baixo: criava
// lembrete na célula do guia, abria o canal errado, e o Voltar fechava o guia.
//
// Cada painel é montado DE VERDADE dentro de um FocusContext em 'overlay' e a
// tecla é disparada como a TV dispara. Nada pode acontecer; em 'content', sim.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import type { ReactElement } from 'react';
import { EpgGrid } from './EpgGrid';
import { ChannelAgendaOverlay } from './ChannelAgendaOverlay';
import { FavoritesNowPanel, SportsPanel } from './LivePanels';
import { FocusContext, type FocusZone } from '../contexts/FocusContext';
import { epgService, type EpgProgram } from '../services/epgService';
import { KidsCategoriasEditor } from './KidsCategoriasEditor';
import { api } from '../services/api';
import { parentalService } from '../services/parentalService';
import type { LiveStream } from '../types';

beforeAll(() => {
    if (!Element.prototype.scrollIntoView) {
        Element.prototype.scrollIntoView = function () { /* jsdom */ };
    }
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

const canal = (id: number): LiveStream => ({
    num: id, name: `Canal ${id}`, stream_type: 'live', stream_id: id, stream_icon: '',
    epg_channel_id: '', added: '', category_id: '1', custom_sid: '', tv_archive: 0,
    direct_source: '', tv_archive_duration: 0,
});

const MIN = 60_000;
/** Um programa no ar e outro no futuro: o OK age (assiste ou lembra) em qualquer um. */
const programas = (): EpgProgram[] => {
    const agora = Date.now();
    return [
        { title: 'Flamengo x Vasco', description: '', start: agora - 10 * MIN, end: agora + 20 * MIN },
        { title: 'Santos x Bahia', description: '', start: agora + 20 * MIN, end: agora + 80 * MIN },
    ];
};

function emZona(zona: FocusZone, filho: ReactElement) {
    return render(
        <FocusContext.Provider value={{ focusZone: zona, setFocusZone: () => { /* não interessa */ } }}>
            {filho}
        </FocusContext.Provider>
    );
}

function tecla(keyCode: number) {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', keyCode, bubbles: true, cancelable: true }));
    });
}
const OK = 13;
const BAIXO = 40;
const VOLTAR = 10009;
const esvaziar = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

interface Caso {
    nome: string;
    montar: (zona: FocusZone, acao: () => void) => ReturnType<typeof render>;
}

const CASOS: Caso[] = [
    {
        nome: 'guia 📊 (EpgGrid)',
        montar: (zona, acao) => {
            vi.spyOn(epgService, 'getDayEpg').mockResolvedValue(programas());
            return emZona(zona, (
                <EpgGrid
                    channels={[canal(1), canal(2)]}
                    initialChannelId={1}
                    onClose={acao}
                    onPlay={acao}
                    onPlayArchive={acao}
                    onToggleReminder={() => { acao(); return true; }}
                    isReminded={() => false}
                />
            ));
        },
    },
    {
        nome: 'agenda do canal',
        montar: (zona, acao) => {
            vi.spyOn(epgService, 'getDayEpg').mockResolvedValue(programas());
            return emZona(zona, (
                <ChannelAgendaOverlay
                    channel={canal(1)}
                    onClose={acao}
                    onPlay={acao}
                    onPlayArchive={acao}
                    onToggleReminder={() => { acao(); return true; }}
                />
            ));
        },
    },
    {
        nome: '⭐ Agora nos favoritos',
        montar: (zona, acao) => {
            vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue({ now: null, next: null, programs: [] });
            return emZona(zona, <FavoritesNowPanel channels={[canal(1), canal(2)]} onClose={acao} onPlay={acao} />);
        },
    },
    {
        nome: '⚽ Jogos de hoje',
        montar: (zona, acao) => {
            vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue({ now: null, next: null, programs: programas() });
            return emZona(zona, (
                <SportsPanel
                    channels={[canal(1)]}
                    onClose={acao}
                    onPlay={acao}
                    onRemind={acao}
                    isReminded={() => false}
                />
            ));
        },
    },
    {
        // O OK do aviso não pode liberar/bloquear categoria do Kids por baixo
        nome: 'categorias do Kids (Controle parental)',
        montar: (zona, acao) => {
            localStorage.setItem('neostream_tv_profiles', JSON.stringify({
                activeProfileId: 'k1',
                profiles: [{ id: 'k1', name: 'Pequeno', avatar: '🧒', isKids: true }],
            }));
            vi.spyOn(api, 'getLiveCategories').mockResolvedValue([{ category_id: '1', category_name: 'ESPORTES', parent_id: 0 }]);
            vi.spyOn(api, 'getVodCategories').mockResolvedValue([]);
            vi.spyOn(api, 'getSeriesCategories').mockResolvedValue([]);
            vi.spyOn(parentalService, 'setKidsEscolha').mockImplementation(() => { acao(); return true; });
            return emZona(zona, <KidsCategoriasEditor onClose={acao} />);
        },
    },
];

describe('com o aviso de lembrete na tela, o painel de baixo não ouve o controle', () => {
    for (const caso of CASOS) {
        it(`${caso.nome}: OK, ↓ e Voltar não fazem nada em 'overlay'`, async () => {
            const acao = vi.fn();
            caso.montar('overlay', acao);
            await esvaziar();

            tecla(BAIXO);
            tecla(OK);
            tecla(VOLTAR);

            expect(acao).not.toHaveBeenCalled();
        });

        it(`${caso.nome}: em 'content' o mesmo OK age`, async () => {
            const acao = vi.fn();
            caso.montar('content', acao);
            await esvaziar();

            tecla(OK);

            expect(acao).toHaveBeenCalled();
        });
    }
});
