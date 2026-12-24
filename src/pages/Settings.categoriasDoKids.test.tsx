// @vitest-environment jsdom
//
// Item 53: o adulto libera ou bloqueia categorias do Kids em Configurações >
// Controle parental, atrás do PIN quando existe. A escolha fica guardada por
// perfil Kids e por lista, pelo nome da categoria.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, screen, act } from '@testing-library/react';
import { webcrypto } from 'node:crypto';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { parentalService } from '../services/parentalService';
import { chaveDaCategoria, kidsFilter } from '../services/kidsFilter';
import { playlistService } from '../services/playlistService';
import { Settings } from './Settings';

if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => undefined;

const cat = (id: string, name: string) => ({ category_id: id, category_name: name, parent_id: 0 });

beforeEach(() => {
    installFakeStorage();
    localStorage.setItem('neostream_tv_profiles', JSON.stringify({
        activeProfileId: 'adulto',
        profiles: [
            { id: 'adulto', name: 'Pai', avatar: '👤', isKids: false },
            { id: 'k1', name: 'Pequeno', avatar: '🧒', isKids: true },
        ],
    }));
    vi.spyOn(playlistService, 'getActiveId').mockReturnValue('lista-1');
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue([cat('1', 'CANAIS | INFANTIS'), cat('2', 'ESPORTES')]);
    vi.spyOn(api, 'getVodCategories').mockResolvedValue([cat('7', 'FILMES | TERROR'), cat('8', '🔞 ADULTOS')]);
    vi.spyOn(api, 'getSeriesCategories').mockResolvedValue([cat('5', 'ESPORTES')]);
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

const tecla = (key: string) => fireEvent.keyDown(window, { key });
async function assentar() { await act(async () => { await Promise.resolve(); }); }

function valorDaLinha(rotulo: RegExp): HTMLElement {
    const valor = screen.getByText(rotulo).parentElement?.querySelector<HTMLElement>('.settings-value');
    if (!valor) throw new Error(`linha sem valor: ${rotulo}`);
    return valor;
}
const LINHA = /^Categorias que o Kids pode ver/;
function descerAteALinha(): void {
    for (let passos = 0; !valorDaLinha(LINHA).classList.contains('focused'); passos++) {
        if (passos > 40) throw new Error('o D-pad não chegou na linha');
        tecla('ArrowDown');
    }
}

describe('Configurações > Controle parental > categorias do Kids', () => {
    it('sem PIN: abre, lista as categorias (nome repetido junto), OK libera e OK de novo desfaz', async () => {
        render(<Settings />);
        await assentar();
        descerAteALinha();
        tecla('Enter');
        await assentar();
        await screen.findByText('CANAIS | INFANTIS');

        // ESPORTES existe em canais e séries: uma linha só, dizendo onde
        expect(screen.getAllByText('ESPORTES')).toHaveLength(1);
        expect(screen.getByText('Canais · Séries')).toBeTruthy();
        expect(screen.getByText(/1 de 4 categorias liberadas/)).toBeTruthy();

        // A primeira linha (ordem alfabética) é a adulta: nem o OK a libera
        tecla('Enter');
        await assentar();
        expect(screen.getByText(/Categoria adulta/)).toBeTruthy();
        expect(parentalService.getKidsEscolhas('k1', 'lista-1').liberadas).toEqual([]);

        // Desce até ESPORTES (CANAIS | INFANTIS, ESPORTES): libera
        tecla('ArrowDown');
        tecla('ArrowDown');
        await assentar();
        tecla('Enter');
        await assentar();
        expect(parentalService.getKidsEscolhas('k1', 'lista-1').liberadas).toEqual([chaveDaCategoria('ESPORTES')]);
        expect(screen.getByText(/2 de 4 categorias liberadas/)).toBeTruthy();

        // E o filtro enxerga a escolha, só nesta lista
        vi.spyOn(kidsFilter, 'isKidsActive').mockReturnValue(true);
        vi.spyOn(kidsFilter, 'getEscolhas').mockReturnValue({
            liberadas: new Set(parentalService.getKidsEscolhas('k1', 'lista-1').liberadas), bloqueadas: new Set(),
        });
        expect(kidsFilter.apply([{ category_id: '2' }], [cat('2', 'ESPORTES')]).items).toHaveLength(1);

        // OK de novo volta à regra de fábrica e apaga a escolha
        tecla('Enter');
        await assentar();
        expect(parentalService.getKidsEscolhas('k1', 'lista-1')).toEqual({ liberadas: [], bloqueadas: [] });

        // Voltar fecha o editor e devolve as Configurações
        tecla('Escape');
        tecla('Backspace');
        await assentar();
        expect(screen.queryByText('🧒 Categorias do Kids')).toBeNull();
    });

    it('com PIN: pede o PIN antes de abrir e não mostra as categorias sem ele', async () => {
        expect(await parentalService.set('4271')).toBe(true);
        parentalService.setGates({ settings: false });
        render(<Settings />);
        await assentar();
        descerAteALinha();
        tecla('Enter');
        await assentar();
        expect(screen.getByText(/Confirmar com o PIN/)).toBeTruthy();
        expect(screen.getByText(/categorias do Kids/)).toBeTruthy();
        expect(screen.queryByText('CANAIS | INFANTIS')).toBeNull();
    });
});
