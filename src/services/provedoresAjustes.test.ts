// Ajustes da revisão dos provedores: o Kids sem separação por provedor (o bloqueio de uma lista
// vale nas outras, a liberação não), a herança que não ressuscita liberação retirada, o legado
// só para quem já existia na separação e os ocultos do Kids que nenhuma pergunta mexe.

import { describe, it, expect, beforeEach } from 'vitest';
import { installFakeStorage, setPerfilAtivo } from '../testing/fakeStorage';
import { playlistService } from './playlistService';
import { storage } from './storage';
import { parentalService, type EscolhasKids } from './parentalService';
import { hiddenChannels } from './liveExtras';
import { listaAtivaId } from './kidsFilter';
import { garantirDonoDosDados, aceitarHeranca, recusarHeranca, origensDaHeranca, ativoEraDoLegado, scopedKey } from './profileScope';

const A = { url: 'http://painel-a.tv:8080', username: 'u', password: 'p' };
const B = { url: 'http://painel-b.tv', username: 'u', password: 'p' };
const C = { url: 'http://painel-c.tv', username: 'u', password: 'p' };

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

/** A chave da lista de uma conta (hash de URL + usuário), conhecida antes de ela entrar */
function idDaLista(c: Cred): string {
    installFakeStorage();
    entrar(c);
    const id = listaAtivaId();
    installFakeStorage();
    return id;
}

function tabela(escolhas: Record<string, EscolhasKids>) {
    localStorage.setItem('neostream_kids_categorias', JSON.stringify({ k1: escolhas }));
}

const escolhasAtivas = (): EscolhasKids => parentalService.getKidsEscolhas('k1', listaAtivaId());

beforeEach(() => {
    installFakeStorage();
    setPerfilAtivo(null);
});

describe('o Kids por lista: bloqueio vale em todas, liberação só na própria', () => {
    it('login no B: o bloqueio do A vale no B, a liberação não, e a escolha do A fica como estava', () => {
        const idA = idDaLista(A);
        tabela({ [idA]: { liberadas: ['filmes'], bloqueadas: ['kids barulhento'] } });
        entrar(A);
        garantirDonoDosDados();
        expect(listaAtivaId()).toBe(idA);
        entrar(B);
        expect(listaAtivaId()).not.toBe(idA);
        expect(escolhasAtivas()).toEqual({ liberadas: [], bloqueadas: ['kids barulhento'] });
        expect(JSON.parse(localStorage.getItem('neostream_kids_categorias') as string).k1[idA])
            .toEqual({ liberadas: ['filmes'], bloqueadas: ['kids barulhento'] });
    });

    it('duas contas no mesmo servidor: cada uma liberou o seu, o bloqueio de qualquer uma vale nas duas', () => {
        const u2 = { ...A, username: 'u2' };
        tabela({
            [idDaLista(A)]: { liberadas: ['filmes'], bloqueadas: [] },
            [idDaLista(u2)]: { liberadas: [], bloqueadas: ['kids barulhento'] },
        });
        tvAntiga([{ id: 'a', ...A }, { id: 'a2', ...u2 }], 'a');
        garantirDonoDosDados();
        expect(escolhasAtivas()).toEqual({ liberadas: ['filmes'], bloqueadas: ['kids barulhento'] });
        // a liberação que só uma conta tinha não aparece na outra
        playlistService.setActive('a2');
        expect(escolhasAtivas()).toEqual({ liberadas: [], bloqueadas: ['kids barulhento'] });
    });
});

describe('Trazer tudo não ressuscita liberação retirada', () => {
    it('liberou, retirou, mudou o endereço: continua bloqueada no endereço novo, antes e depois da resposta', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        expect(parentalService.setKidsEscolha('k1', listaAtivaId(), 'filmes', 'liberar')).toBe(true);
        expect(parentalService.setKidsEscolha('k1', listaAtivaId(), 'filmes', 'padrao')).toBe(true);
        expect(escolhasAtivas().liberadas).toEqual([]);

        entrar({ ...A, url: 'http://a2.tv' });
        expect(escolhasAtivas().liberadas).toEqual([]);
        expect(aceitarHeranca()).toBe(true);
        expect(escolhasAtivas().liberadas).toEqual([]);
    });
});

describe('legado só para quem já existia na separação', () => {
    it('um provedor adicionado depois da atualização não é do legado', () => {
        tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }], 'a');
        localStorage.setItem('neostream_favorites', JSON.stringify([{ id: '120', type: 'channel', title: 'Globo' }]));
        garantirDonoDosDados();
        entrar(C);
        expect(ativoEraDoLegado()).toBe(false);
    });

    it('com três playlists antigas, o C continua do legado depois do Sim no B, com a origem legada primeiro', () => {
        tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }, { id: 'c', ...C }], 'a');
        localStorage.setItem('neostream_favorites', JSON.stringify([{ id: '120', type: 'channel', title: 'Globo' }]));
        garantirDonoDosDados();
        playlistService.setActive('b');
        expect(aceitarHeranca()).toBe(true);
        playlistService.setActive('c');
        expect(ativoEraDoLegado()).toBe(true);
        const origens = origensDaHeranca();
        expect(origens.length).toBe(2);
        expect(origens[0].legado).toBe(true);
    });
});

describe('Kids do legado: a resposta da pergunta não mexe no que a criança vê', () => {
    it('o bloqueio do A vale no B, a liberação não, antes do Sim e depois dele', () => {
        tabela({ [idDaLista(A)]: { liberadas: ['filmes'], bloqueadas: ['kids barulhento'] } });
        tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }], 'a');
        localStorage.setItem('neostream_favorites', JSON.stringify([{ id: '120', type: 'channel', title: 'Globo' }]));
        garantirDonoDosDados();
        playlistService.setActive('b');
        expect(escolhasAtivas()).toEqual({ liberadas: [], bloqueadas: ['kids barulhento'] });
        expect(aceitarHeranca()).toBe(true);
        expect(escolhasAtivas()).toEqual({ liberadas: [], bloqueadas: ['kids barulhento'] });
    });
});

describe('ocultos do perfil Kids no legado: não são de provedor nenhum', () => {
    function kidComOculto() {
        tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }], 'a');
        localStorage.setItem('neostream_favorites', JSON.stringify([{ id: '120', type: 'channel', title: 'Globo' }]));
        setPerfilAtivo('kid', true);
        localStorage.setItem(scopedKey('neostream_hidden_channels'), JSON.stringify([66]));
        garantirDonoDosDados();
    }

    it('o canal que os pais ocultaram continua oculto no B, sem pergunta nem cópia', () => {
        kidComOculto();
        expect([...hiddenChannels.get()]).toEqual([66]);
        playlistService.setActive('b');
        expect([...hiddenChannels.get()]).toEqual([66]);
        expect(scopedKey('neostream_hidden_channels')).toBe('neostream_hidden_channels__p_kid');
    });

    it('"Não" e "Sim" no B mantêm o oculto do Kids, e o "Sim" não o copia para uma chave de provedor', () => {
        kidComOculto();
        playlistService.setActive('b');
        expect(recusarHeranca()).toBe(true);
        expect([...hiddenChannels.get()]).toEqual([66]);
        expect(aceitarHeranca()).toBe(true);
        expect([...hiddenChannels.get()]).toEqual([66]);
        const chaves = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) as string);
        expect(chaves.filter(k => k.startsWith('neostream_hidden_channels'))).toEqual(['neostream_hidden_channels__p_kid']);
    });
});
