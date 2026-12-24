// O que protege a criança NÃO é separado por provedor:
//  - canais e categorias ocultos de um perfil Kids usam a chave só do perfil (a mesma da versão
//    publicada), sem pergunta, cópia nem reserva;
//  - as categorias que o adulto bloqueia no Kids valem em todas as listas do perfil; liberar também
//    vale em todas.

import { describe, it, expect, beforeEach } from 'vitest';
import { installFakeStorage } from '../testing/fakeStorage';
import { playlistService } from './playlistService';
import { storage } from './storage';
import { parentalService } from './parentalService';
import { hiddenChannels, hiddenCategories } from './liveExtras';
import { kidsFilter } from './kidsFilter';
import {
    garantirDonoDosDados, aceitarHerancaComResumo, recusarHeranca, origensDaHeranca, devoOferecerHeranca,
    scopedKey, scopedKeyFor, purgeProfileData,
} from './profileScope';
import type { Category } from '../types';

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
const chavesDeOcultos = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) as string)
    .filter(k => k.startsWith('neostream_hidden_')).sort();

beforeEach(() => {
    installFakeStorage();
});

describe('ocultos do Kids: a chave é a do perfil, em qualquer provedor', () => {
    it('Kids ativo: a chave não leva marca; adulto ativo em outro provedor: leva', () => {
        perfil('kid');
        tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }], 'a');
        garantirDonoDosDados();
        playlistService.setActive('b');
        expect(scopedKey('neostream_hidden_channels')).toBe('neostream_hidden_channels__p_kid');
        expect(scopedKey('neostream_hidden_categories')).toBe('neostream_hidden_categories__p_kid');
        perfil('default');
        expect(scopedKey('neostream_hidden_channels')).toMatch(/^neostream_hidden_channels__v_/);
        // o que não é oculto continua separado, no Kids também
        perfil('kid');
        expect(scopedKey('neostream_favorites')).toMatch(/^neostream_favorites__p_kid__v_/);
    });

    it('o perfil dono da chave decide: o Kids não tem marca nem quando o ativo é o adulto', () => {
        perfil('default');
        tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }], 'b');
        garantirDonoDosDados();
        expect(scopedKeyFor('neostream_hidden_channels', 'kid')).toBe('neostream_hidden_channels__p_kid');
        // gravado pelo Kids, lido pelo Kids em qualquer provedor
        perfil('kid');
        localStorage.setItem(scopedKey('neostream_hidden_channels'), '[10]');
        playlistService.setActive('a');
        expect([...hiddenChannels.get()]).toEqual([10]);
        playlistService.setActive('b');
        expect([...hiddenChannels.get()]).toEqual([10]);
    });

    it('uma playlist, endereço mudou duas vezes, a criança assistiu no do meio', () => {
        perfil('kid');
        entrar(A);
        garantirDonoDosDados();
        hiddenChannels.toggle(10);
        hiddenCategories.toggle('5');
        entrar({ ...A, url: 'http://a2.tv' });
        expect([...hiddenChannels.get()]).toEqual([10]);
        storage.addFavorite({ id: '7', type: 'channel', title: 'Canal do Kids' });
        entrar({ ...A, url: 'http://a3.tv' });
        expect([...hiddenChannels.get()]).toEqual([10]);
        expect([...hiddenCategories.get()]).toEqual(['5']);
    });

    it('a pergunta não oferece, não copia e não apaga ocultos do Kids', () => {
        perfil('kid');
        tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }], 'a');
        garantirDonoDosDados();
        hiddenChannels.toggle(10);
        // só ocultos do Kids: não há dado de provedor para oferecer
        playlistService.setActive('b');
        expect(origensDaHeranca()).toEqual([]);
        expect(devoOferecerHeranca()).toBe(false);

        localStorage.setItem('neostream_favorites', FAV);
        expect(origensDaHeranca()).toHaveLength(1);
        expect(aceitarHerancaComResumo(marcaDe('painel-a')).ok).toBe(true);
        expect([...hiddenChannels.get()]).toEqual([10]);
        expect(chavesDeOcultos()).toEqual(['neostream_hidden_channels__p_kid']);
        expect(recusarHeranca()).toBe(true);
        expect([...hiddenChannels.get()]).toEqual([10]);
    });

    it('o adulto continua com a cópia por provedor: o Sim traz os ocultos dele', () => {
        perfil('default');
        tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }], 'a');
        localStorage.setItem('neostream_favorites', FAV);
        garantirDonoDosDados();
        hiddenChannels.toggle(33);
        playlistService.setActive('b');
        expect([...hiddenChannels.get()]).toEqual([]);
        expect(aceitarHerancaComResumo(marcaDe('painel-a')).ok).toBe(true);
        expect([...hiddenChannels.get()]).toEqual([33]);
    });

    it('excluir o perfil Kids apaga os ocultos dele', () => {
        perfil('kid');
        entrar(A);
        garantirDonoDosDados();
        hiddenChannels.toggle(10);
        purgeProfileData('kid');
        expect(chavesDeOcultos()).toEqual([]);
    });
});

const CATS: Category[] = [
    { category_id: '1', category_name: 'Filmes', parent_id: 0 },
    { category_id: '4', category_name: 'Kids Barulhento', parent_id: 0 },
    { category_id: '5', category_name: 'Infantil', parent_id: 0 },
    { category_id: '6', category_name: 'Desenhos', parent_id: 0 },
] as Category[];

const permitidas = () => Array.from(kidsFilter.getAllowedCategoryIds(CATS)).sort();

describe('Sair e entrar em outro provedor', () => {
    it('o último canal e o zap de quem saiu não passam para o provedor novo', () => {
        // Dado de antes da separação por provedor: sem dono gravado. A pessoa saiu da conta
        // e a TV recebeu a atualização com a conta fora
        storage.setLastChannel(120);
        garantirDonoDosDados();
        expect(storage.getLastChannel()).toBe(120);
        entrar(B);
        expect(storage.getLastChannel()).toBeNull();
    });
});

describe('categorias do Kids: uma escolha por perfil, em todas as playlists', () => {
    const u2 = { ...A, username: 'u2' };

    it('bloquear e liberar valem na outra conta, qualquer que seja a ativa na hora', () => {
        perfil('kid');
        tvAntiga([{ id: 'a', ...A }, { id: 'a2', ...u2 }], 'a');
        garantirDonoDosDados();
        parentalService.setKidsEscolha('kid', 'filmes', 'liberar');
        playlistService.setActive('a2');
        expect(permitidas()).toEqual(['1', '4', '5', '6']);
        parentalService.setKidsEscolha('kid', 'desenhos', 'bloquear');
        playlistService.setActive('a');
        expect(permitidas()).toEqual(['1', '4', '5']);
        parentalService.setKidsEscolha('kid', 'desenhos', 'padrao');
        playlistService.setActive('a2');
        expect(permitidas()).toEqual(['1', '4', '5', '6']);
    });

    it('endereço novo com uma playlist: o bloqueio segue valendo antes da pergunta, no "Não" e depois dele', () => {
        perfil('kid');
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        parentalService.setKidsEscolha('kid', 'desenhos', 'bloquear');
        expect(permitidas()).toEqual(['4', '5']);
        entrar({ ...A, url: 'http://novo-a.tv:8080' });
        garantirDonoDosDados();
        expect(permitidas()).toEqual(['4', '5']);
        expect(recusarHeranca()).toBe(true);
        expect(permitidas()).toEqual(['4', '5']);
    });

    it('formato de antes, uma escolha por lista: o que qualquer uma bloqueou continua bloqueado', () => {
        perfil('kid');
        entrar(A);
        garantirDonoDosDados();
        localStorage.setItem('neostream_kids_categorias', JSON.stringify({
            kid: { 'lista-x': { liberadas: ['filmes', 'desenhos'], bloqueadas: [] }, 'lista-y': { liberadas: [], bloqueadas: ['desenhos'] } },
        }));
        expect(permitidas()).toEqual(['1', '4', '5']);
        // a primeira escolha grava no formato novo, sem perder o resto
        parentalService.setKidsEscolha('kid', 'infantil', 'bloquear');
        expect(JSON.parse(localStorage.getItem('neostream_kids_categorias') as string))
            .toEqual({ kid: { liberadas: ['filmes'], bloqueadas: ['desenhos', 'infantil'] } });
    });
});
