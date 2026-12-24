// @vitest-environment jsdom
// Editor de categorias do Kids: lista que ainda carrega, OK segurado, nomes que
// a chave antiga apagava ou fundia, e falha de leitura só quando tudo falhou.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { api } from '../services/api';
import { parentalService } from '../services/parentalService';
import { playlistService } from '../services/playlistService';
import { listaAtivaId, listaIdDe } from '../services/kidsFilter';
import { KidsCategoriasEditor } from './KidsCategoriasEditor';

const cat = (id: string, name: string) => ({ category_id: id, category_name: name, parent_id: 0 });
const tecla = (key: string, repeat = false) => fireEvent.keyDown(window, { key, repeat });
const assentar = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

function mock(canais: ReturnType<typeof cat>[], filmes: ReturnType<typeof cat>[] = [], series: ReturnType<typeof cat>[] = []) {
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(canais);
    vi.spyOn(api, 'getVodCategories').mockResolvedValue(filmes);
    vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(series);
}

beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('neostream_tv_profiles', JSON.stringify({
        activeProfileId: 'k1', profiles: [{ id: 'k1', name: 'Pequeno', avatar: '🧒', isKids: true }],
    }));
    vi.spyOn(playlistService, 'getActiveId').mockReturnValue('lista-1');
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

const linhas = (c: HTMLElement) => [...c.querySelectorAll('.kids-cats-linha')];

describe('KidsCategoriasEditor (revisão)', () => {
    it('↓ durante o carregamento não deixa a lista sem linha focada', async () => {
        let chegar!: (v: ReturnType<typeof cat>[]) => void;
        vi.spyOn(api, 'getLiveCategories').mockReturnValue(new Promise(r => { chegar = r; }));
        vi.spyOn(api, 'getVodCategories').mockResolvedValue([]);
        vi.spyOn(api, 'getSeriesCategories').mockResolvedValue([]);
        const { container } = render(<KidsCategoriasEditor onClose={() => undefined} />);
        tecla('ArrowDown');
        await act(async () => { chegar([cat('1', 'ESPORTES'), cat('2', 'NOTICIAS')]); });
        await assentar();
        expect(linhas(container)).toHaveLength(2);
        expect(container.querySelectorAll('.kids-cats-linha.focused')).toHaveLength(1);
        tecla('Enter');
        expect(parentalService.getKidsEscolhas('k1', 'lista-1').liberadas).toHaveLength(1);
    });

    it('OK segurado (repetição) não alterna a categoria; o toque seguinte sim', async () => {
        mock([cat('1', 'ESPORTES')]);
        render(<KidsCategoriasEditor onClose={() => undefined} />);
        await assentar();
        tecla('Enter', true);
        expect(parentalService.getKidsEscolhas('k1', 'lista-1').liberadas).toEqual([]);
        tecla('Enter');
        expect(parentalService.getKidsEscolhas('k1', 'lista-1').liberadas).toEqual(['esportes']);
    });

    it('categorias em cirílico, árabe, emoji ou letra estilizada aparecem, e não há falsa falha de conexão', async () => {
        mock([cat('1', 'ДЕТСКИЕ'), cat('2', 'أطفال'), cat('3', '𝐈𝐍𝐅𝐀𝐍𝐓𝐈𝐋')]);
        const { container } = render(<KidsCategoriasEditor onClose={() => undefined} />);
        await assentar();
        expect(linhas(container)).toHaveLength(3);
        expect(container.textContent).not.toContain('Confira a conexão');
    });

    it('"🔞 FILMES" (canais) e "FILMES" não se fundem: o adulto ainda libera FILMES', async () => {
        mock([cat('1', '🔞 FILMES')], [cat('2', 'FILMES')]);
        const { container } = render(<KidsCategoriasEditor onClose={() => undefined} />);
        await assentar();
        expect(linhas(container)).toHaveLength(2);
        expect(container.textContent).toContain('Adulta');
    });

    it('lista sem nenhuma categoria não é falha de conexão; os três pedidos falhando é', async () => {
        mock([]);
        const a = render(<KidsCategoriasEditor onClose={() => undefined} />);
        await assentar();
        expect(a.container.textContent).toContain('não trouxe nenhuma categoria');
        expect(a.container.textContent).not.toContain('Confira a conexão');
        a.unmount();

        vi.spyOn(api, 'getLiveCategories').mockRejectedValue(new Error('x'));
        vi.spyOn(api, 'getVodCategories').mockRejectedValue(new Error('x'));
        vi.spyOn(api, 'getSeriesCategories').mockRejectedValue(new Error('x'));
        const b = render(<KidsCategoriasEditor onClose={() => undefined} />);
        await assentar();
        expect(b.container.textContent).toContain('Confira a conexão');
    });

    it('DISNEY (canais) e DISNEY+ (filmes) são duas linhas, e o OK em cada uma muda só a dela', async () => {
        mock([cat('1', 'DISNEY')], [cat('2', 'DISNEY+')]);
        const { container } = render(<KidsCategoriasEditor onClose={() => undefined} />);
        await assentar();
        expect(linhas(container)).toHaveLength(2);
        const rotulos = () => linhas(container).map(l => l.querySelector('.kids-cats-estado')?.textContent);
        // ordem: DISNEY, DISNEY+ ; de fábrica a primeira entra e a segunda não
        expect(rotulos()).toEqual(['✅ Liberada (infantil)', '⛔ Bloqueada']);
        tecla('Enter');
        expect(rotulos()).toEqual(['⛔ Bloqueada por você', '⛔ Bloqueada']);
        tecla('Enter');
        expect(rotulos()).toEqual(['✅ Liberada (infantil)', '⛔ Bloqueada']);
        tecla('ArrowDown');
        tecla('Enter');
        expect(rotulos()).toEqual(['✅ Liberada (infantil)', '✅ Liberada por você']);
        tecla('Enter');
        expect(rotulos()).toEqual(['✅ Liberada (infantil)', '⛔ Bloqueada']);
    });

    it('categoria bloqueada por OUTRA lista: o OK libera nesta (mesmo sendo liberada de fábrica) e o seguinte bloqueia', async () => {
        localStorage.setItem('neostream_kids_categorias', JSON.stringify({
            k1: { 'lista-0': { liberadas: [], bloqueadas: ['infantil', 'esportes'] } },
        }));
        mock([cat('1', 'INFANTIL'), cat('2', 'ESPORTES')]);
        const { container } = render(<KidsCategoriasEditor onClose={() => undefined} />);
        await assentar();
        const rotulos = () => linhas(container).map(l => l.querySelector('.kids-cats-estado')?.textContent);
        // ordem: ESPORTES (bloqueada de fábrica), INFANTIL (liberada de fábrica)
        expect(rotulos()).toEqual(['⛔ Bloqueada por você', '⛔ Bloqueada por você']);
        const nesta = () => parentalService.getKidsEscolhas('k1', 'lista-1');
        // fábrica bloqueada + outra lista bloqueia: liberar escreve, bloquear de novo apaga a escolha
        tecla('Enter');
        expect(rotulos()).toEqual(['✅ Liberada por você', '⛔ Bloqueada por você']);
        expect(nesta().liberadas).toEqual(['esportes']);
        tecla('Enter');
        expect(rotulos()).toEqual(['⛔ Bloqueada por você', '⛔ Bloqueada por você']);
        expect(nesta().liberadas).toEqual([]);
        // fábrica liberada + outra lista bloqueia: liberar TEM de escrever, senão o botão não responde
        tecla('ArrowDown');
        tecla('Enter');
        expect(rotulos()).toEqual(['⛔ Bloqueada por você', '✅ Liberada por você']);
        expect(nesta().liberadas).toEqual(['infantil']);
        tecla('Enter');
        expect(rotulos()).toEqual(['⛔ Bloqueada por você', '⛔ Bloqueada por você']);
        expect(nesta().liberadas).toEqual([]);
        // a outra lista continua como estava
        expect([...parentalService.getKidsEscolhas('k1', 'lista-0').bloqueadas].sort()).toEqual(['esportes', 'infantil']);
    });

    it('liberar na lista onde bloqueou não solta nas outras: bloquear vale em todas, liberar só nesta', async () => {
        const entradas = [
            { id: 'a', alias: 'A', addedAt: 1, url: 'http://a.tv:8080', username: 'u', password: 'p' },
            { id: 'b', alias: 'B', addedAt: 2, url: 'http://b.tv:8080', username: 'u', password: 'p' },
        ];
        vi.spyOn(playlistService, 'list').mockReturnValue(entradas);
        vi.spyOn(playlistService, 'getActiveId').mockReturnValue('a');
        const idA = listaAtivaId();
        const idB = listaIdDe(entradas[1]);
        mock([cat('1', 'DESENHOS')]);
        const primeira = render(<KidsCategoriasEditor onClose={() => undefined} />);
        await assentar();
        tecla('Enter'); // bloqueia na A (liberada de fábrica)
        expect(parentalService.getKidsEscolhas('k1', idB).bloqueadas).toEqual(['desenhos']);
        // fecha e abre de novo: o que vale agora é o ponto de partida, e liberar só mexe na A
        primeira.unmount();
        const { container } = render(<KidsCategoriasEditor onClose={() => undefined} />);
        await assentar();
        tecla('Enter'); // libera na A
        expect(linhas(container)[0].querySelector('.kids-cats-estado')?.textContent).toContain('Liberada');
        expect(parentalService.getKidsEscolhas('k1', idA).bloqueadas).toEqual([]);
        // a B continua bloqueada, sem o adulto ter aberto o editor nela
        expect(parentalService.getKidsEscolhas('k1', idB).bloqueadas).toEqual(['desenhos']);
    });

    it('um dos três pedidos falhando avisa qual faltou; lista vazia por falha não diz que a lista não tem categorias', async () => {
        vi.spyOn(api, 'getLiveCategories').mockResolvedValue([cat('1', 'ESPORTES')]);
        vi.spyOn(api, 'getVodCategories').mockRejectedValue(new Error('x'));
        vi.spyOn(api, 'getSeriesCategories').mockResolvedValue([]);
        const a = render(<KidsCategoriasEditor onClose={() => undefined} />);
        await assentar();
        expect(linhas(a.container)).toHaveLength(1);
        expect(a.container.textContent).toContain('Não consegui ler as categorias de Filmes');
        a.unmount();

        vi.restoreAllMocks();
        vi.spyOn(playlistService, 'getActiveId').mockReturnValue('lista-1');
        vi.spyOn(api, 'getLiveCategories').mockRejectedValue(new Error('x'));
        vi.spyOn(api, 'getVodCategories').mockResolvedValue([]);
        vi.spyOn(api, 'getSeriesCategories').mockResolvedValue([]);
        const b = render(<KidsCategoriasEditor onClose={() => undefined} />);
        await assentar();
        expect(b.container.textContent).toContain('Confira a conexão');
        expect(b.container.textContent).not.toContain('não trouxe nenhuma categoria');
    });
});
