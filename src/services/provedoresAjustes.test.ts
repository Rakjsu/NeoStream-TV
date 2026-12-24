// Ajustes da revisão dos provedores: o Kids sem separação por provedor (liberar e bloquear categoria
// valem em todas as playlists do perfil), a herança que não ressuscita liberação retirada, o legado
// só para quem já existia na separação e os ocultos do Kids que nenhuma pergunta mexe.

import { describe, it, expect, beforeEach } from 'vitest';
import { installFakeStorage, setPerfilAtivo } from '../testing/fakeStorage';
import { playlistService } from './playlistService';
import { storage } from './storage';
import { parentalService, type EscolhasKids } from './parentalService';
import { hiddenChannels } from './liveExtras';
import { garantirDonoDosDados, aceitarHerancaComResumo, recusarHeranca, origensDaHeranca, ativoEraDoLegado, scopedKey } from './profileScope';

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

const escolhasAtivas = (): EscolhasKids => parentalService.getKidsEscolhas('k1');

beforeEach(() => {
    installFakeStorage();
    setPerfilAtivo(null);
});

describe('a escolha das categorias do Kids não depende do provedor', () => {
    it('login no B: vale o mesmo que valia no A', () => {
        entrar(A);
        garantirDonoDosDados();
        parentalService.setKidsEscolha('k1', 'filmes', 'liberar');
        parentalService.setKidsEscolha('k1', 'kids barulhento', 'bloquear');
        entrar(B);
        expect(escolhasAtivas()).toEqual({ liberadas: ['filmes'], bloqueadas: ['kids barulhento'] });
    });
});

describe('Trazer tudo não ressuscita liberação retirada', () => {
    it('liberou, retirou, mudou o endereço: continua bloqueada no endereço novo, antes e depois da resposta', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        expect(parentalService.setKidsEscolha('k1', 'filmes', 'liberar')).toBe(true);
        expect(parentalService.setKidsEscolha('k1', 'filmes', 'padrao')).toBe(true);
        expect(escolhasAtivas().liberadas).toEqual([]);

        entrar({ ...A, url: 'http://a2.tv' });
        expect(escolhasAtivas().liberadas).toEqual([]);
        expect(aceitarHerancaComResumo().ok).toBe(true);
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
        expect(aceitarHerancaComResumo().ok).toBe(true);
        playlistService.setActive('c');
        expect(ativoEraDoLegado()).toBe(true);
        const origens = origensDaHeranca();
        expect(origens.length).toBe(2);
        expect(origens[0].legado).toBe(true);
    });
});

describe('Kids do legado: a resposta da pergunta não mexe no que a criança vê', () => {
    it('o que o adulto escolheu vale no A e no B, antes do Sim e depois dele', () => {
        parentalService.setKidsEscolha('k1', 'filmes', 'liberar');
        parentalService.setKidsEscolha('k1', 'kids barulhento', 'bloquear');
        tvAntiga([{ id: 'a', ...A }, { id: 'b', ...B }], 'a');
        localStorage.setItem('neostream_favorites', JSON.stringify([{ id: '120', type: 'channel', title: 'Globo' }]));
        garantirDonoDosDados();
        playlistService.setActive('b');
        expect(escolhasAtivas()).toEqual({ liberadas: ['filmes'], bloqueadas: ['kids barulhento'] });
        expect(aceitarHerancaComResumo().ok).toBe(true);
        expect(escolhasAtivas()).toEqual({ liberadas: ['filmes'], bloqueadas: ['kids barulhento'] });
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
        expect(aceitarHerancaComResumo().ok).toBe(true);
        expect([...hiddenChannels.get()]).toEqual([66]);
        const chaves = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) as string);
        expect(chaves.filter(k => k.startsWith('neostream_hidden_channels'))).toEqual(['neostream_hidden_channels__p_kid']);
    });
});
