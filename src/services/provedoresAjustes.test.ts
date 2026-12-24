// Ajustes da revisão dos provedores: o Kids semeado pela marca de CADA playlist (não da
// credencial), a junção que não ressuscita liberação retirada, o legado só para quem já
// existia na separação, o Kids que só recebe bloqueios do legado e os ocultos que não voltam
// enquanto a pergunta está pendente.

import { describe, it, expect, beforeEach } from 'vitest';
import { installFakeStorage, setPerfilAtivo } from '../testing/fakeStorage';
import { playlistService } from './playlistService';
import { storage } from './storage';
import { parentalService } from './parentalService';
import { hiddenChannels } from './liveExtras';
import { listaAtivaId, listaAtivaIdAntigo } from './kidsFilter';
import { idAntigoDaLista, lerTabelaKids, type EscolhasKids } from './kidsTabela';
import { garantirDonoDosDados, aceitarHeranca, origensDaHeranca, ativoEraDoLegado, scopedKey } from './profileScope';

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

function tabela(escolhas: Record<string, EscolhasKids>) {
    localStorage.setItem('neostream_kids_categorias', JSON.stringify({ k1: escolhas }));
}

const escolhasAtivas = (): EscolhasKids => {
    const porLista = lerTabelaKids().k1 ?? {};
    return porLista[listaAtivaId()] ?? (listaAtivaIdAntigo() ? porLista[listaAtivaIdAntigo() as string] : undefined) ?? { liberadas: [], bloqueadas: [] };
};

beforeEach(() => {
    installFakeStorage();
    setPerfilAtivo(null);
});

describe('o Kids semeado é o da playlist, não o da credencial', () => {
    it('login no B não copia a escolha do A para o B', () => {
        tabela({ [idAntigoDaLista(A.url, A.username)]: { liberadas: ['filmes'], bloqueadas: ['kids barulhento'] } });
        entrar(A);
        garantirDonoDosDados();
        const idA = listaAtivaId();
        entrar(B);
        expect(listaAtivaId()).not.toBe(idA);
        expect(lerTabelaKids().k1[listaAtivaId()]).toBeUndefined();
        expect(escolhasAtivas()).toEqual({ liberadas: [], bloqueadas: [] });
        expect(lerTabelaKids().k1[idA]).toEqual({ liberadas: ['filmes'], bloqueadas: ['kids barulhento'] });
    });

    it('as chaves antigas do A e do B valem cada uma no seu provedor, e o bloqueio do B vale no login', () => {
        tabela({
            [idAntigoDaLista(A.url, A.username)]: { liberadas: ['filmes'], bloqueadas: [] },
            [idAntigoDaLista(B.url, B.username)]: { liberadas: [], bloqueadas: ['kids barulhento'] },
        });
        entrar(A);
        entrar(B);
        garantirDonoDosDados();
        expect(escolhasAtivas()).toEqual({ liberadas: [], bloqueadas: ['kids barulhento'] });
    });

    it('duas contas no mesmo servidor: o bloqueio da segunda vale depois do boot na primeira', () => {
        const u2 = { ...A, username: 'u2' };
        tabela({
            [idAntigoDaLista(A.url, A.username)]: { liberadas: ['filmes'], bloqueadas: [] },
            [idAntigoDaLista(u2.url, u2.username)]: { liberadas: [], bloqueadas: ['kids barulhento'] },
        });
        tvAntiga([{ id: 'a', ...A }, { id: 'a2', ...u2 }], 'a');
        garantirDonoDosDados();
        expect(escolhasAtivas().bloqueadas).toEqual(['kids barulhento']);
        // A escolha é por servidor: a liberação que só uma das contas tinha não vale para a outra
        // (antes ela valia para a conta do primeiro boot e aparecia na outra ao trocar de conta)
        expect(escolhasAtivas().liberadas).toEqual([]);
    });
});

describe('Trazer tudo não ressuscita liberação retirada', () => {
    it('liberou pela chave antiga, retirou depois da atualização: continua bloqueada no endereço novo', () => {
        tabela({ [idAntigoDaLista(A.url, A.username)]: { liberadas: ['filmes'], bloqueadas: [] } });
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        expect(parentalService.setKidsEscolha('k1', listaAtivaId(), 'filmes', 'padrao', listaAtivaIdAntigo() ?? undefined)).toBe(true);
        expect(escolhasAtivas().liberadas).toEqual([]);

        entrar({ ...A, url: 'http://a2.tv' });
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

describe('Kids do legado traz só os bloqueios', () => {
    it('a liberação que só o A tinha não vai para o B, o bloqueio sim', () => {
        tabela({ [idAntigoDaLista(A.url, A.username)]: { liberadas: ['filmes'], bloqueadas: ['kids barulhento'] } });
        tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }], 'a');
        localStorage.setItem('neostream_favorites', JSON.stringify([{ id: '120', type: 'channel', title: 'Globo' }]));
        garantirDonoDosDados();
        playlistService.setActive('b');
        expect(aceitarHeranca()).toBe(true);
        expect(escolhasAtivas()).toEqual({ liberadas: [], bloqueadas: ['kids barulhento'] });
    });
});

describe('ocultos do perfil Kids no legado, antes da resposta', () => {
    it('o canal que os pais ocultaram continua oculto no B até a pergunta ser respondida', () => {
        tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }], 'a');
        localStorage.setItem('neostream_favorites', JSON.stringify([{ id: '120', type: 'channel', title: 'Globo' }]));
        setPerfilAtivo('kid');
        localStorage.setItem(scopedKey('neostream_hidden_channels'), JSON.stringify([66]));
        garantirDonoDosDados();
        expect([...hiddenChannels.get()]).toEqual([66]);
        playlistService.setActive('b');
        expect([...hiddenChannels.get()]).toEqual([66]);
    });
});
