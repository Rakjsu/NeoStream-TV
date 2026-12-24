// Segunda revisão dos provedores: o Kids que não perde o que os pais ocultaram (endereço novo
// e resposta da pergunta), a origem que também era do legado traz só os bloqueios, contas do
// mesmo servidor sem liberação emprestada, mostrar de volta o último oculto, as marcas do
// legado com a memória cheia e o reset dos perfis.

import { describe, it, expect, beforeEach } from 'vitest';
import { installFakeStorage } from '../testing/fakeStorage';
import { playlistService } from './playlistService';
import { storage } from './storage';
import { hiddenChannels, hiddenCategories } from './liveExtras';
import { listaAtivaId, listaAtivaIdAntigo } from './kidsFilter';
import { idAntigoDaLista, lerTabelaKids, type EscolhasKids } from './kidsTabela';
import {
    garantirDonoDosDados, aceitarHeranca, recusarHeranca, origensDaHeranca, ativoEraDoLegado,
    legadoTemDadoCompartilhado, scopedKey,
} from './profileScope';
import { resetGroup } from './dataReset';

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

const FAV = JSON.stringify([{ id: '120', type: 'channel', title: 'Globo' }]);

/** Perfil Kids ativo ('kid') ao lado do adulto */
function comKids() {
    localStorage.setItem('neostream_tv_profiles', JSON.stringify({
        profiles: [
            { id: 'default', name: 'Pais', avatar: '👤', createdAt: '', lastUsed: '' },
            { id: 'kid', name: 'Kid', avatar: '🧒', isKids: true, createdAt: '', lastUsed: '' },
        ],
        activeProfileId: 'kid',
    }));
}

function tabela(escolhas: Record<string, EscolhasKids>) {
    localStorage.setItem('neostream_kids_categorias', JSON.stringify({ k1: escolhas }));
}
const escolhasAtivas = (): EscolhasKids => {
    const porLista = lerTabelaKids().k1 ?? {};
    return porLista[listaAtivaId()] ?? (listaAtivaIdAntigo() ? porLista[listaAtivaIdAntigo() as string] : undefined) ?? { liberadas: [], bloqueadas: [] };
};
const marcaDe = (trecho: string) => origensDaHeranca().find(o => o.nome.includes(trecho))!.marca;

beforeEach(() => {
    installFakeStorage();
});

describe('endereço novo com uma playlist só: o Kids segue sem ver o que os pais ocultaram', () => {
    it('canal e categoria ocultos no Kids continuam ocultos no endereço novo, antes da pergunta', () => {
        comKids();
        entrar(A);
        garantirDonoDosDados();
        localStorage.setItem(scopedKey('neostream_hidden_channels'), JSON.stringify([10]));
        localStorage.setItem(scopedKey('neostream_hidden_categories'), JSON.stringify(['5']));
        expect([...hiddenChannels.get()]).toEqual([10]);

        entrar({ ...A, url: 'http://novo-a.tv:8080' });
        garantirDonoDosDados();
        expect(ativoEraDoLegado()).toBe(false);
        expect([...hiddenChannels.get()]).toEqual([10]);
        expect([...hiddenCategories.get()]).toEqual(['5']);
    });
});

describe('responder a pergunta não devolve ao Kids o que os pais ocultaram', () => {
    function duasAntigasComOcultos() {
        comKids();
        tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }], 'a');
        localStorage.setItem('neostream_favorites', FAV);
        garantirDonoDosDados();
        localStorage.setItem(scopedKey('neostream_hidden_channels'), JSON.stringify([10, 11]));
        localStorage.setItem(scopedKey('neostream_hidden_categories'), JSON.stringify(['5']));
        playlistService.setActive('b');
    }

    it('"Não" no B mantém os ocultos do Kids', () => {
        duasAntigasComOcultos();
        expect([...hiddenChannels.get()]).toEqual([10, 11]);
        expect(recusarHeranca()).toBe(true);
        expect([...hiddenChannels.get()]).toEqual([10, 11]);
        expect([...hiddenCategories.get()]).toEqual(['5']);
    });

    it('"Trazer de B" no C, com o B ainda sem ocultos, mantém os do A para o Kids', () => {
        comKids();
        tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }, { id: 'c', ...C }], 'a');
        localStorage.setItem('neostream_favorites', FAV);
        garantirDonoDosDados();
        localStorage.setItem(scopedKey('neostream_hidden_channels'), JSON.stringify([10]));
        playlistService.setActive('b');
        // O B tem favorito próprio e nenhum oculto próprio (a pergunta dele segue pendente)
        storage.addFavorite({ id: '7', type: 'channel', title: 'Canal B' });
        playlistService.setActive('c');
        expect([...hiddenChannels.get()]).toEqual([10]);
        expect(aceitarHeranca(marcaDe('painel-b'))).toBe(true);
        expect([...hiddenChannels.get()]).toEqual([10]);
    });
});

describe('origem que também era do legado traz só os bloqueios', () => {
    it('do B para o A: a liberação que só o B tinha não vai para o A, o bloqueio sim', () => {
        tabela({
            [idAntigoDaLista(B.url, B.username)]: { liberadas: ['filmes'], bloqueadas: ['kids barulhento'] },
        });
        tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }], 'a');
        localStorage.setItem('neostream_favorites', FAV);
        garantirDonoDosDados();
        playlistService.setActive('b');
        storage.addFavorite({ id: '7', type: 'channel', title: 'Canal B' });
        playlistService.setActive('a');
        expect(ativoEraDoLegado()).toBe(true);
        expect(aceitarHeranca(marcaDe('painel-b'))).toBe(true);
        expect(escolhasAtivas()).toEqual({ liberadas: [], bloqueadas: ['kids barulhento'] });
    });

    it('endereço novo de verdade (fora da lista de antes) continua trazendo tudo', () => {
        tabela({ [idAntigoDaLista(A.url, A.username)]: { liberadas: ['filmes'], bloqueadas: [] } });
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        entrar({ ...A, url: 'http://novo-a.tv:8080' });
        expect(aceitarHeranca()).toBe(true);
        expect(escolhasAtivas().liberadas).toEqual(['filmes']);
    });
});

describe('duas contas no mesmo servidor', () => {
    it('a categoria que só a outra conta liberou não aparece na conta em uso, o bloqueio dela vale', () => {
        const u2 = { ...A, username: 'u2' };
        tabela({ [idAntigoDaLista(u2.url, u2.username)]: { liberadas: ['filmes'], bloqueadas: ['kids barulhento'] } });
        tvAntiga([{ id: 'a', ...A }, { id: 'a2', ...u2 }], 'a');
        garantirDonoDosDados();
        expect(escolhasAtivas()).toEqual({ liberadas: [], bloqueadas: ['kids barulhento'] });
    });
});

describe('mostrar de volta o último oculto num provedor com a pergunta pendente', () => {
    it('o canal não volta a ficar oculto', () => {
        comKids();
        tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }], 'a');
        localStorage.setItem('neostream_favorites', FAV);
        garantirDonoDosDados();
        localStorage.setItem(scopedKey('neostream_hidden_channels'), JSON.stringify([10]));
        playlistService.setActive('b');
        expect([...hiddenChannels.get()]).toEqual([10]);
        expect([...hiddenChannels.toggle(10)]).toEqual([]);
        expect([...hiddenChannels.get()]).toEqual([]);
    });
});

describe('marcas do legado com a memória cheia no primeiro boot', () => {
    it('o próximo boot, com espaço, ainda grava o legado: o dono só entra com as marcas', () => {
        const montar = (quota: number) => {
            const f = installFakeStorage(quota);
            comKids();
            tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }], 'a');
            localStorage.setItem('neostream_favorites', FAV);
            return f;
        };
        const base = montar(Infinity).used();
        for (let folga = 0; folga <= 400; folga += 4) {
            const f = montar(base + folga);
            garantirDonoDosDados();
            const guardado = Array.from(f.store.entries());
            installFakeStorage();
            guardado.forEach(([k, v]) => localStorage.setItem(k, v));
            garantirDonoDosDados();
            playlistService.setActive('b');
            expect(ativoEraDoLegado(), `folga ${folga}`).toBe(true);
        }
    });
});

describe('apagar favoritos e progresso de TODOS os perfis', () => {
    function tresAntigas() {
        tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }, { id: 'c', ...C }], 'a');
        localStorage.setItem('neostream_favorites', FAV);
        garantirDonoDosDados();
    }

    it('sem mais nada de antes, a marca do legado some e a pergunta volta ao texto normal', () => {
        tresAntigas();
        resetGroup('perfis');
        playlistService.setActive('c');
        expect(localStorage.getItem('neostream_heranca_legado')).toBeNull();
        expect(ativoEraDoLegado()).toBe(false);
        expect(legadoTemDadoCompartilhado()).toBe(false);
    });

    it('sobrando ocultos, a marca fica para protegê-los mas a pergunta não fala de favoritos', () => {
        comKids();
        tresAntigas();
        localStorage.setItem(scopedKey('neostream_hidden_channels'), JSON.stringify([10]));
        resetGroup('perfis');
        playlistService.setActive('c');
        expect(ativoEraDoLegado()).toBe(true);
        expect(legadoTemDadoCompartilhado()).toBe(false);
        expect([...hiddenChannels.get()]).toEqual([10]);
    });
});
