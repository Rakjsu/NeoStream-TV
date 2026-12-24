// @vitest-environment jsdom
// Editor de categorias do Kids com mais de uma lista: bloquear vale em todas (inclusive onde a
// categoria tinha sido liberada), um OK desfeito na hora devolve o que mexeu nas outras listas, e
// quem alterna de provedor por sair e entrar não perde o bloqueio que ficaria escrito na outra.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { api } from '../services/api';
import { parentalService } from '../services/parentalService';
import { playlistService } from '../services/playlistService';
import { listaAtivaId, listaIdDe } from '../services/kidsFilter';
import { KidsCategoriasEditor } from './KidsCategoriasEditor';

const cat = (id: string, name: string) => ({ category_id: id, category_name: name, parent_id: 0 });
const tecla = (key: string) => fireEvent.keyDown(window, { key });
const assentar = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
const entradas = [
    { id: 'a', alias: 'A', addedAt: 1, url: 'http://a.tv:8080', username: 'u', password: 'p' },
    { id: 'b', alias: 'B', addedAt: 2, url: 'http://b.tv:8080', username: 'u', password: 'p' },
];

function abrir(categorias: string[], cadastradas = entradas, ativa = 'a') {
    vi.spyOn(playlistService, 'list').mockReturnValue(cadastradas);
    vi.spyOn(playlistService, 'getActiveId').mockReturnValue(ativa);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(categorias.map((n, i) => cat(String(i + 1), n)));
    vi.spyOn(api, 'getVodCategories').mockResolvedValue([]);
    vi.spyOn(api, 'getSeriesCategories').mockResolvedValue([]);
    return render(<KidsCategoriasEditor onClose={() => undefined} />);
}

beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('neostream_tv_profiles', JSON.stringify({
        activeProfileId: 'k1', profiles: [{ id: 'k1', name: 'Pequeno', avatar: '🧒', isKids: true }],
    }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

describe('KidsCategoriasEditor com várias listas', () => {
    it('bloquear vale em todas as listas: tira a liberação que a categoria tinha nas outras', async () => {
        const idA = listaIdDe(entradas[0]);
        const idB = listaIdDe(entradas[1]);
        vi.spyOn(playlistService, 'list').mockReturnValue(entradas);
        for (const id of [idA, idB]) parentalService.setKidsEscolha('k1', id, 'esportes', 'liberar', [idA, idB]);
        vi.restoreAllMocks();
        abrir(['ESPORTES']);
        await assentar();
        tecla('Enter'); // bloqueia na A
        expect(parentalService.getKidsEscolhas('k1', idA).liberadas).toEqual([]);
        expect(parentalService.getKidsEscolhas('k1', idB).liberadas).toEqual([]);
    });

    it('OK desfeito na hora devolve a categoria como estava nas outras listas', async () => {
        const idB = listaIdDe(entradas[1]);
        const { container } = abrir(['INFANTIL']);
        await assentar();
        tecla('Enter'); // bloqueia na A
        expect(parentalService.getKidsEscolhas('k1', idB).bloqueadas).toEqual(['infantil']);
        tecla('Enter'); // desfaz
        expect(container.querySelector('.kids-cats-estado')?.textContent).toContain('Liberada');
        expect(parentalService.getKidsEscolhas('k1', idB).bloqueadas).toEqual([]);
        expect(parentalService.getKidsEscolhas('k1', listaAtivaId()).bloqueadas).toEqual([]);
    });

    it('desfazer um bloqueio devolve também a liberação que ele tirou da outra lista', async () => {
        const idA = listaIdDe(entradas[0]);
        const idB = listaIdDe(entradas[1]);
        parentalService.setKidsEscolha('k1', idA, 'esportes', 'liberar', [idA, idB]);
        parentalService.setKidsEscolha('k1', idB, 'esportes', 'liberar', [idA, idB]);
        abrir(['ESPORTES']);
        await assentar();
        tecla('Enter'); // bloqueia na A (e tira a liberação da B)
        expect(parentalService.getKidsEscolhas('k1', idB).liberadas).toEqual([]);
        tecla('Enter'); // desfaz
        expect(parentalService.getKidsEscolhas('k1', idA).liberadas).toEqual(['esportes']);
        expect(parentalService.getKidsEscolhas('k1', idB).liberadas).toEqual(['esportes']);
    });

    it('quem alterna de provedor por sair e entrar: a lista que saiu do cadastro ainda recebe o bloqueio', async () => {
        const idA = listaIdDe(entradas[0]);
        const idB = listaIdDe(entradas[1]);
        // DESENHOS bloqueada na A; depois sair e entrar na B (só ela no cadastro): o editor anota a B
        parentalService.setKidsEscolha('k1', idA, 'desenhos', 'bloquear', [idA]);
        const naB = abrir(['DESENHOS'], [entradas[1]], 'b');
        await assentar();
        naB.unmount();
        vi.restoreAllMocks();
        // sair e entrar na A (só ela no cadastro): liberar não solta na B
        const naA = abrir(['DESENHOS'], [entradas[0]], 'a');
        await assentar();
        tecla('Enter');
        naA.unmount();
        expect(parentalService.getKidsEscolhas('k1', idA).bloqueadas).toEqual([]);
        expect(parentalService.getKidsEscolhas('k1', idB).bloqueadas).toEqual(['desenhos']);
    });
});
