// Revisão da integração dos provedores (item 18): o que a primeira versão deixava para trás.
//  - dado de antes da separação servia a todas as playlists: a pergunta não pode dizer "nada seu";
//  - o que o adulto bloqueou no Kids vale em toda lista (endereço novo e usuário renovado);
//  - o "sim" que junta não repete nome de lista nem corta lista em silêncio;
//  - qualidade e zoom lembrados por conteúdo não passam de um provedor para outro.

import { describe, it, expect, beforeEach } from 'vitest';
import { installFakeStorage, setPerfilAtivo } from '../testing/fakeStorage';
import { playlistService } from './playlistService';
import { storage } from './storage';
import { parentalService } from './parentalService';
import { qualityByContent } from './playerPrefs';
import { aspectPrefs } from './liveExtras';
import { listaAtivaId } from './kidsFilter';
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

describe('o que o adulto bloqueou no Kids vale em toda lista do perfil', () => {
    const bloquear = () => parentalService.setKidsEscolha('k1', listaAtivaId(), 'barulhento', 'bloquear');
    const escolhas = () => parentalService.getKidsEscolhas('k1', listaAtivaId());

    it('endereço novo do provedor: o bloqueio segue valendo, a liberação o adulto dá de novo, e "Trazer tudo" não muda isso', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        parentalService.setKidsEscolha('k1', listaAtivaId(), 'abertos', 'liberar');
        expect(bloquear()).toBe(true);

        entrar({ ...A, url: 'http://a2.tv' });
        expect(escolhas()).toEqual({ liberadas: [], bloqueadas: ['barulhento'] });
        expect(aceitarHeranca()).toBe(true);
        expect(escolhas()).toEqual({ liberadas: [], bloqueadas: ['barulhento'] });
    });

    it('a liberação explícita numa lista vale nela; a outra lista segue bloqueando', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        bloquear();
        const idA = listaAtivaId();
        entrar({ ...A, url: 'http://a2.tv' });
        expect(parentalService.setKidsEscolha('k1', listaAtivaId(), 'barulhento', 'liberar')).toBe(true);
        expect(aceitarHeranca()).toBe(true);
        expect(escolhas()).toEqual({ liberadas: ['barulhento'], bloqueadas: [] });
        expect(parentalService.getKidsEscolhas('k1', idA).bloqueadas).toEqual(['barulhento']);
    });

    it('usuário renovado no mesmo servidor (e http -> https): o bloqueio continua, sem pergunta', () => {
        entrar(A);
        garantirDonoDosDados();
        bloquear();

        entrar({ ...A, username: 'novo' });
        expect(escolhas().bloqueadas).toEqual(['barulhento']);

        entrar({ ...A, url: 'https://painel-a.tv:8080' });
        expect(escolhas().bloqueadas).toEqual(['barulhento']);
    });

    it('outro provedor de verdade também herda o bloqueio do primeiro, mas não a liberação', () => {
        entrar(A);
        garantirDonoDosDados();
        parentalService.setKidsEscolha('k1', listaAtivaId(), 'abertos', 'liberar');
        bloquear();
        entrar(B);
        expect(escolhas()).toEqual({ liberadas: [], bloqueadas: ['barulhento'] });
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
