// Terceira volta dos provedores: a reserva dos ocultos segue a primeira origem que TEM a chave,
// e a cópia da pergunta leva o que a origem do legado lia por reserva.

import { describe, it, expect, beforeEach } from 'vitest';
import { installFakeStorage } from '../testing/fakeStorage';
import { playlistService } from './playlistService';
import { storage } from './storage';
import { hiddenChannels } from './liveExtras';
import { garantirDonoDosDados, aceitarHeranca, origensDaHeranca, scopedKey, scopedKeyFor } from './profileScope';

const A = { url: 'http://painel-a.tv:8080', username: 'u', password: 'p' };
const B = { url: 'http://painel-b.tv', username: 'u', password: 'p' };
type Cred = { url: string; username: string; password: string };

function entrar(c: Cred) {
    storage.saveCredentials(c);
    playlistService.registerFromLogin(c);
}

function tvAntiga(playlists: Array<{ id: string } & Cred>, ativa: string) {
    localStorage.setItem('neostream_playlists', JSON.stringify({
        activeId: ativa,
        playlists: playlists.map(p => ({ id: p.id, alias: p.id, addedAt: 1, url: p.url, username: p.username, password: 'p' })),
    }));
    const c = playlists.find(p => p.id === ativa)!;
    localStorage.setItem('neostream_credentials', JSON.stringify({ url: c.url, username: c.username, password: 'p' }));
}

function perfil(ativo: 'default' | 'kid') {
    localStorage.setItem('neostream_tv_profiles', JSON.stringify({
        profiles: [
            { id: 'default', name: 'Pais', avatar: '👤', createdAt: '', lastUsed: '' },
            { id: 'kid', name: 'Kid', avatar: '🧒', isKids: true, createdAt: '', lastUsed: '' },
        ],
        activeProfileId: ativo,
    }));
}

const FAV = JSON.stringify([{ id: '120', type: 'channel', title: 'Globo' }]);
const marcaDe = (trecho: string) => origensDaHeranca().find(o => o.nome.includes(trecho))!.marca;

beforeEach(() => {
    installFakeStorage();
});

describe('a reserva dos ocultos do Kids passa por origem que não tem a chave', () => {
    it('uma playlist, endereço mudou duas vezes, a criança assistiu no do meio', () => {
        perfil('kid');
        entrar(A);
        garantirDonoDosDados();
        localStorage.setItem(scopedKey('neostream_hidden_channels'), JSON.stringify([10]));
        entrar({ ...A, url: 'http://a2.tv' });
        expect([...hiddenChannels.get()]).toEqual([10]);
        storage.addFavorite({ id: '7', type: 'channel', title: 'Canal do Kids' });
        entrar({ ...A, url: 'http://a3.tv' });
        expect([...hiddenChannels.get()]).toEqual([10]);
    });

    it('duas antigas: o B pendente com progresso do Kids muda de endereço', () => {
        perfil('kid');
        tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }], 'a');
        localStorage.setItem('neostream_favorites', FAV);
        garantirDonoDosDados();
        localStorage.setItem(scopedKey('neostream_hidden_channels'), JSON.stringify([10]));
        playlistService.setActive('b');
        storage.addFavorite({ id: '7', type: 'channel', title: 'Canal do Kids' });
        expect([...hiddenChannels.get()]).toEqual([10]);
        entrar({ ...B, url: 'http://b2.tv' });
        expect([...hiddenChannels.get()]).toEqual([10]);
        // Trazer da primeira origem (o B) não perde o que o Kids lia por reserva
        expect(aceitarHeranca(marcaDe('painel-b'))).toBe(true);
        expect([...hiddenChannels.get()]).toEqual([10]);
    });

    it('o adulto que traz do B (legado, sem resposta) leva os ocultos que o B lia do dono', () => {
        perfil('default');
        tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }], 'a');
        localStorage.setItem('neostream_favorites', FAV);
        garantirDonoDosDados();
        localStorage.setItem(scopedKey('neostream_hidden_channels'), JSON.stringify([33]));
        playlistService.setActive('b');
        storage.addFavorite({ id: '7', type: 'channel', title: 'Canal B' });
        expect([...hiddenChannels.get()]).toEqual([33]);
        entrar({ ...B, url: 'http://b2.tv' });
        expect(aceitarHeranca(marcaDe('painel-b'))).toBe(true);
        expect([...hiddenChannels.get()]).toEqual([33]);
        expect(localStorage.getItem(scopedKeyFor('neostream_hidden_channels', 'default'))).toBe('[33]');
    });
});

// ---- Kids: contas do mesmo servidor, bloqueios do editor e a chave antiga com a memória cheia ----

import { listaAtivaId, listaAtivaIdAntigo, kidsFilter, escolhasDoKids } from './kidsFilter';
import { idAntigoDaLista, lerTabelaKids, type EscolhasKids } from './kidsTabela';
import { recusarHeranca } from './profileScope';
import type { Category } from '../types';

const CATS: Category[] = [
    { category_id: '1', category_name: 'Filmes', parent_id: 0 },
    { category_id: '4', category_name: 'Kids Barulhento', parent_id: 0 },
    { category_id: '5', category_name: 'Infantil', parent_id: 0 },
    { category_id: '6', category_name: 'Desenhos', parent_id: 0 },
] as Category[];

function tabela(escolhas: Record<string, EscolhasKids>) {
    localStorage.setItem('neostream_kids_categorias', JSON.stringify({ kid: escolhas }));
}
const permitidas = () => Array.from(kidsFilter.getAllowedCategoryIds(CATS)).sort();

describe('duas contas no mesmo servidor (Kids)', () => {
    const u2 = { ...A, username: 'u2' };

    it('a liberação de uma conta não aparece na outra, qualquer que seja a do primeiro boot', () => {
        perfil('kid');
        tabela({ [idAntigoDaLista(A.url, A.username)]: { liberadas: ['filmes'], bloqueadas: [] } });
        tvAntiga([{ id: 'a', ...A }, { id: 'a2', ...u2 }], 'a');
        garantirDonoDosDados();
        playlistService.setActive('a2');
        expect(permitidas()).toEqual(['4', '5', '6']);
        playlistService.setActive('a');
        expect(permitidas()).toEqual(['4', '5', '6']);
    });

    it('o bloqueio de uma conta que entrou na lista depois vale, e só uma vez', () => {
        perfil('kid');
        tabela({
            [idAntigoDaLista(A.url, A.username)]: { liberadas: ['filmes'], bloqueadas: [] },
            [idAntigoDaLista(u2.url, u2.username)]: { liberadas: [], bloqueadas: ['desenhos'] },
        });
        tvAntiga([{ id: 'a', ...A }], 'a');
        garantirDonoDosDados();
        expect(permitidas()).toEqual(['1', '4', '5', '6']);
        tvAntiga([{ id: 'a', ...A }, { id: 'a2', ...u2 }], 'a2');
        garantirDonoDosDados();
        expect(permitidas()).toEqual(['1', '4', '5']);
        // o adulto desfaz o bloqueio: outro boot não o ressuscita
        const t = lerTabelaKids();
        t.kid[listaAtivaId()] = { liberadas: ['filmes'], bloqueadas: [] };
        localStorage.setItem('neostream_kids_categorias', JSON.stringify(t));
        garantirDonoDosDados();
        expect(permitidas()).toEqual(['1', '4', '5', '6']);
    });
});

describe('endereço novo com uma playlist: o bloqueio do editor segue valendo para o Kids', () => {
    it('antes da pergunta, no "Não" e depois dele', () => {
        perfil('kid');
        tabela({ [idAntigoDaLista(A.url, A.username)]: { liberadas: [], bloqueadas: ['desenhos'] } });
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        expect(permitidas()).toEqual(['4', '5']);
        entrar({ ...A, url: 'http://novo-a.tv:8080' });
        garantirDonoDosDados();
        expect(escolhasDoKids('kid').bloqueadas).toEqual(['desenhos']);
        expect(permitidas()).toEqual(['4', '5']);
        expect(recusarHeranca()).toBe(true);
        expect(permitidas()).toEqual(['4', '5']);
    });
});

describe('login com a memória cheia: a reserva é do provedor da credencial', () => {
    it('a liberação do provedor anterior não aparece no provedor novo', () => {
        perfil('kid');
        tabela({ [idAntigoDaLista(A.url, A.username)]: { liberadas: ['filmes'], bloqueadas: ['desenhos'] } });
        entrar(A);
        garantirDonoDosDados();
        // a credencial já é a do provedor novo, mas a lista ainda aponta o anterior
        storage.saveCredentials(B);
        expect(listaAtivaIdAntigo()).toBe(idAntigoDaLista(B.url, B.username));
        expect(permitidas()).toEqual(['4', '5', '6']);
    });
});
