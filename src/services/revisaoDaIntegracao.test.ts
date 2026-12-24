// Revisão da integração dos provedores (item 18): o que a primeira versão deixava para trás.
//  - dado de antes da separação servia a todas as playlists: a pergunta não pode dizer "nada seu";
//  - o que o adulto bloqueou no Kids acompanha o provedor (endereço novo e usuário renovado);
//  - o "sim" que junta não repete nome de lista nem corta lista em silêncio;
//  - qualidade e zoom lembrados por conteúdo não passam de um provedor para outro.

import { describe, it, expect, beforeEach } from 'vitest';
import { installFakeStorage, setPerfilAtivo } from '../testing/fakeStorage';
import { playlistService } from './playlistService';
import { storage } from './storage';
import { parentalService } from './parentalService';
import { qualityByContent } from './playerPrefs';
import { aspectPrefs } from './liveExtras';
import { listaAtivaId, listaAtivaIdAntigo } from './kidsFilter';
import { idAntigoDaLista } from './kidsTabela';
import { garantirDonoDosDados, origensDaHeranca, aceitarHerancaComResumo, aceitarHeranca, adiarHeranca, scopedKey } from './profileScope';

const A = { url: 'http://painel-a.tv:8080', username: 'u', password: 'p' };
const B = { url: 'http://painel-b.tv', username: 'u', password: 'p' };

function entrar(c: { url: string; username: string; password: string }) {
    storage.saveCredentials(c);
    playlistService.registerFromLogin(c);
}

beforeEach(() => {
    installFakeStorage();
    setPerfilAtivo(null);
});

describe('dado de antes da separação, com duas playlists', () => {
    function tvAntiga(playlists: Array<{ id: string; url: string }>, ativa: string) {
        localStorage.setItem('neostream_playlists', JSON.stringify({
            activeId: ativa,
            playlists: playlists.map(p => ({ id: p.id, alias: p.id, addedAt: 1, url: p.url, username: 'u', password: 'p' })),
        }));
        const c = playlists.find(p => p.id === ativa)!;
        localStorage.setItem('neostream_credentials', JSON.stringify({ url: c.url, username: 'u', password: 'p' }));
        localStorage.setItem('neostream_favorites', JSON.stringify([
            { id: '120', type: 'channel', title: 'Globo' }, { id: '901', type: 'channel', title: 'SporTV do B' },
        ]));
    }

    it('o primeiro boot marca a origem como legado e o B a oferece como tal', () => {
        tvAntiga([{ id: 'a', url: A.url }, { id: 'b', url: B.url }], 'a');
        garantirDonoDosDados();
        playlistService.setActive('b');

        const origens = origensDaHeranca();
        expect(origens).toHaveLength(1);
        expect(origens[0].legado).toBe(true);
        expect(aceitarHeranca()).toBe(true);
        expect(storage.getFavorites().map(f => f.id).sort()).toEqual(['120', '901']);
    });

    it('uma playlist só no primeiro boot: o provedor que entra depois NÃO é legado', () => {
        tvAntiga([{ id: 'a', url: A.url }], 'a');
        garantirDonoDosDados();
        entrar(B);
        const origens = origensDaHeranca();
        expect(origens).toHaveLength(1);
        expect(origens[0].legado).toBe(false);
    });

    it('as duas playlists são o mesmo servidor: nada de legado', () => {
        tvAntiga([{ id: 'a', url: A.url }, { id: 'a2', url: 'https://painel-a.tv:8080' }], 'a');
        garantirDonoDosDados();
        expect(localStorage.getItem('neostream_heranca_legado')).toBeNull();
    });
});

describe('o que o adulto bloqueou no Kids acompanha o provedor', () => {
    const bloquear = () => parentalService.setKidsEscolha('k1', listaAtivaId(), 'barulhento', 'bloquear', listaAtivaIdAntigo() ?? undefined);
    const escolhas = () => parentalService.getKidsEscolhas('k1', listaAtivaId(), listaAtivaIdAntigo() ?? undefined);

    it('endereço novo do provedor: "Trazer tudo" leva o bloqueio e a liberação', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        parentalService.setKidsEscolha('k1', listaAtivaId(), 'abertos', 'liberar', listaAtivaIdAntigo() ?? undefined);
        expect(bloquear()).toBe(true);

        entrar({ ...A, url: 'http://a2.tv' });
        expect(escolhas()).toEqual({ liberadas: [], bloqueadas: [] });
        expect(aceitarHeranca()).toBe(true);

        expect(escolhas()).toEqual({ liberadas: ['abertos'], bloqueadas: ['barulhento'] });
    });

    it('na junção o bloqueio vence: o que um lado bloqueou o outro não libera', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        bloquear();
        entrar({ ...A, url: 'http://a2.tv' });
        parentalService.setKidsEscolha('k1', listaAtivaId(), 'barulhento', 'liberar', listaAtivaIdAntigo() ?? undefined);
        expect(aceitarHeranca()).toBe(true);
        expect(escolhas().bloqueadas).toEqual(['barulhento']);
        expect(escolhas().liberadas).toEqual([]);
    });

    it('o mesmo servidor com usuário renovado (e http -> https) continua bloqueado, sem pergunta', () => {
        entrar(A);
        garantirDonoDosDados();
        bloquear();
        const id = listaAtivaId();

        entrar({ ...A, username: 'novo' });
        expect(listaAtivaId()).toBe(id);
        expect(escolhas().bloqueadas).toEqual(['barulhento']);

        entrar({ ...A, url: 'https://painel-a.tv:8080' });
        expect(listaAtivaId()).toBe(id);
        expect(escolhas().bloqueadas).toEqual(['barulhento']);
    });

    it('quem já tinha escolhido pela chave antiga continua vendo a escolha, e a gravação nova parte dela', () => {
        entrar(A);
        const antiga = idAntigoDaLista(A.url, A.username);
        localStorage.setItem('neostream_kids_categorias', JSON.stringify({
            k1: { [antiga]: { liberadas: ['abertos'], bloqueadas: ['barulhento'] } },
        }));
        expect(escolhas()).toEqual({ liberadas: ['abertos'], bloqueadas: ['barulhento'] });

        expect(parentalService.setKidsEscolha('k1', listaAtivaId(), 'outro', 'liberar', listaAtivaIdAntigo() ?? undefined)).toBe(true);
        expect(escolhas()).toEqual({ liberadas: ['abertos', 'outro'], bloqueadas: ['barulhento'] });
    });

    it('o boot copia a chave antiga enquanto a playlist existe, e a escolha sobrevive a Sair', () => {
        entrar(A);
        localStorage.setItem('neostream_kids_categorias', JSON.stringify({
            k1: { [idAntigoDaLista(A.url, A.username)]: { liberadas: [], bloqueadas: ['barulhento'] } },
        }));
        garantirDonoDosDados();
        playlistService.clearAll();
        storage.clearCredentials();
        entrar({ ...A, url: 'http://a2.tv' }); // nada de playlist antiga para consultar
        expect(aceitarHerancaComResumo().ok).toBe(false); // sem dado de lista para trazer: não há origem
        const tabela = JSON.parse(localStorage.getItem('neostream_kids_categorias') as string);
        expect(Object.keys(tabela.k1).some(k => k.startsWith('prov-'))).toBe(true);
    });

    it('outro provedor de verdade não herda o bloqueio do primeiro (nem o libera)', () => {
        entrar(A);
        garantirDonoDosDados();
        bloquear();
        entrar(B);
        expect(escolhas()).toEqual({ liberadas: [], bloqueadas: [] });
    });
});

describe('"sim" que junta listas nomeadas', () => {
    const lista = (id: string, nome: string, n = 1) => ({
        id, nome, criadaEm: 1, itens: Array.from({ length: n }, (_, i) => ({ id: String(i + 1), type: 'movie', title: `T${i}`, addedAt: 1 })),
    });

    it('mesmo nome com ids diferentes vira "Clássicos 2" em vez de repetir', () => {
        entrar(A);
        garantirDonoDosDados();
        localStorage.setItem('neostream_lists', JSON.stringify([lista('x1', 'Clássicos')]));
        entrar({ ...A, url: 'http://a2.tv' });
        adiarHeranca();
        localStorage.setItem(scopedKey('neostream_lists'), JSON.stringify([lista('y1', 'Clássicos')]));

        expect(aceitarHeranca()).toBe(true);
        const nomes = (JSON.parse(localStorage.getItem(scopedKey('neostream_lists')) as string) as Array<{ nome: string }>).map(l => l.nome);
        expect(nomes).toEqual(['Clássicos', 'Clássicos 2']);
    });

    it('passou do teto: diz quantas ficaram de fora', () => {
        entrar(A);
        garantirDonoDosDados();
        localStorage.setItem('neostream_lists', JSON.stringify(Array.from({ length: 8 }, (_, i) => lista(`a${i}`, `Lista A${i}`))));
        entrar({ ...A, url: 'http://a2.tv' });
        adiarHeranca();
        localStorage.setItem(scopedKey('neostream_lists'), JSON.stringify(Array.from({ length: 8 }, (_, i) => lista(`b${i}`, `Lista B${i}`))));

        const r = aceitarHerancaComResumo();
        expect(r.ok).toBe(true);
        expect(r.listasDeFora).toBe(4);
        expect(JSON.parse(localStorage.getItem(scopedKey('neostream_lists')) as string)).toHaveLength(12);
    });

    it('cabendo tudo, nada fica de fora', () => {
        entrar(A);
        garantirDonoDosDados();
        localStorage.setItem('neostream_lists', JSON.stringify([lista('x1', 'Um')]));
        entrar({ ...A, url: 'http://a2.tv' });
        expect(aceitarHerancaComResumo().listasDeFora).toBe(0);
    });
});

describe('qualidade e zoom lembrados por conteúdo', () => {
    it('o ajuste do canal 120 do A não vale para o canal 120 do B e volta ao voltar para o A', () => {
        entrar(A);
        garantirDonoDosDados();
        qualityByContent.set('live-120', 480);
        aspectPrefs.set('live-120', 'zoom');

        entrar(B);
        expect(qualityByContent.get('live-120')).toBeNull();
        expect(aspectPrefs.get('live-120')).toBe('original');
        qualityByContent.set('live-120', 1080);

        const idA = playlistService.list().find(p => p.url.includes('painel-a'))!.id;
        playlistService.setActive(idA);
        expect(qualityByContent.get('live-120')).toBe(480);
        expect(aspectPrefs.get('live-120')).toBe('zoom');
    });

    it('um provedor só: a chave guardada é a de sempre, ninguém perde o ajuste', () => {
        entrar(A);
        garantirDonoDosDados();
        qualityByContent.set('movie-7', 720);
        expect(JSON.parse(localStorage.getItem('neostream_quality_by_content') as string)).toEqual({ 'movie-7': 720 });
        // e o que já estava guardado antes desta versão continua valendo
        localStorage.setItem('neostream_aspect_prefs', JSON.stringify({ 'live-5': 'fill' }));
        expect(aspectPrefs.get('live-5')).toBe('fill');
    });
});
