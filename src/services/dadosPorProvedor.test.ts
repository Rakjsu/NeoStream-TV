// Item 18: favoritos, progresso, ocultos e último canal valem por PROVEDOR.
// Os ids Xtream recomeçam em 1 em todo provedor; sem a separação, o canal 120
// favoritado no A tocava o canal 120 do B.

import { describe, it, expect, beforeEach } from 'vitest';
import { installFakeStorage, setPerfilAtivo } from '../testing/fakeStorage';
import { playlistService } from './playlistService';
import { storage } from './storage';
import { progressService } from './progressService';
import { hiddenChannels } from './liveExtras';
import {
    scopedKey, garantirDonoDosDados, devoOferecerHeranca, aceitarHeranca, recusarHeranca, purgeProfileData,
} from './profileScope';
import { keysOfGroup, resetGroup } from './dataReset';

const A = { url: 'http://painel-a.tv:8080', username: 'u', password: 'p' };
const B = { url: 'http://painel-b.tv', username: 'u', password: 'p' };

function entrar(c: { url: string; username: string; password: string }) {
    // O Login grava a credencial e depois registra a playlist
    storage.saveCredentials(c);
    playlistService.registerFromLogin(c);
}

function todasAsChaves(): Record<string, string | null> {
    const mapa: Record<string, string | null> = {};
    for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k) mapa[k] = localStorage.getItem(k);
    }
    return mapa;
}

const filme = (id: string, time = 4320) => ({ id, name: `Filme ${id}`, time, duration: 7200 });

beforeEach(() => {
    installFakeStorage();
    setPerfilAtivo(null);
});

describe('dado separado por provedor', () => {
    it('um provedor só: as chaves continuam as originais, nada é copiado', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        expect(localStorage.getItem('neostream_favorites')).toContain('Globo');
        expect(scopedKey('neostream_favorites')).toBe('neostream_favorites');
        expect(Object.keys(todasAsChaves()).some(k => k.includes('__v_'))).toBe(false);
    });

    it('favorito e progresso do A não aparecem no B, e voltam ao voltar para o A', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        progressService.saveMovie(filme('500'));

        entrar(B);
        expect(storage.isFavorite('120', 'channel')).toBe(false);
        expect(progressService.getMovieResumeTime('500')).toBeNull();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Canal do B' });
        progressService.saveMovie(filme('500', 600));

        const idA = playlistService.list().find(p => p.url.includes('painel-a'))!.id;
        expect(playlistService.setActive(idA)).toBe(true);
        expect(storage.getFavorites().map(f => f.title)).toEqual(['Globo']);
        expect(progressService.getMovieResumeTime('500')).toBe(4320);
    });

    it('canal oculto no A não some no B (e continua oculto ao voltar)', () => {
        entrar(A);
        garantirDonoDosDados();
        hiddenChannels.toggle(7);
        entrar(B);
        expect(hiddenChannels.get().has(7)).toBe(false);
        const idA = playlistService.list().find(p => p.url.includes('painel-a'))!.id;
        playlistService.setActive(idA);
        expect(hiddenChannels.get().has(7)).toBe(true);
    });

    it('registrar outro provedor pelo Login não leva o último canal do anterior', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.setLastChannel(1234);
        entrar(B);
        expect(storage.getLastChannel()).toBeNull();
    });

    it('o mesmo painel com outro usuário (renovação) mantém os dados', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        entrar({ ...A, username: 'novo' });
        expect(storage.isFavorite('120', 'channel')).toBe(true);
    });

    it('Sair e entrar de novo no mesmo provedor reencontra tudo', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        entrar(B);
        storage.addFavorite({ id: '9', type: 'channel', title: 'B9' });
        playlistService.clearAll();
        storage.clearCredentials();
        entrar(B);
        expect(storage.getFavorites().map(f => f.title)).toEqual(['B9']);
        playlistService.clearAll();
        entrar(A);
        expect(storage.getFavorites().map(f => f.title)).toEqual(['Globo']);
    });

    it('perfil próprio também separa por provedor', () => {
        setPerfilAtivo('kids');
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '1', type: 'channel', title: 'Kids A' });
        entrar(B);
        expect(scopedKey('neostream_favorites')).toMatch(/^neostream_favorites__p_kids__v_/);
        expect(storage.getFavorites()).toEqual([]);
    });

    it('estatística de tempo é do gosto da pessoa: não leva marca do provedor', () => {
        entrar(A);
        garantirDonoDosDados();
        entrar(B);
        expect(scopedKey('neostream_usage_stats')).toBe('neostream_usage_stats');
    });

    it('apagar o progresso apaga o do provedor que está na tela; o outro fica', () => {
        entrar(A);
        garantirDonoDosDados();
        progressService.saveMovie(filme('500'));
        entrar(B);
        progressService.saveMovie(filme('500', 900));
        resetGroup('progresso');
        expect(progressService.getMovie('500')).toBeNull();
        expect(keysOfGroup('perfis')).toContain('neostream_movie_progress');
    });

    it('excluir o perfil leva as cópias de todos os provedores dele', () => {
        setPerfilAtivo('kids');
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '1', type: 'channel', title: 'x' });
        entrar(B);
        storage.addFavorite({ id: '2', type: 'channel', title: 'y' });
        purgeProfileData('kids');
        const sobras = Object.keys(todasAsChaves()).filter(k => k.startsWith('neostream_favorites'));
        expect(sobras).toEqual([]);
    });
});

describe('migração do dado já gravado na TV', () => {
    it('formato antigo (chaves sem marca, sem dono): continua visível e passa a ser do provedor ativo', () => {
        // Estado de uma TV antes desta versão: playlist com link m3u inteiro, dado nas chaves originais
        localStorage.setItem('neostream_playlists', JSON.stringify({
            activeId: 'x1',
            playlists: [{ id: 'x1', alias: 'a', addedAt: 1, url: 'http://painel-a.tv:8080/get.php?username=u&password=p', username: 'u', password: 'p' }],
        }));
        localStorage.setItem('neostream_favorites', JSON.stringify([{ id: '120', type: 'channel', title: 'Globo' }]));
        localStorage.setItem('neostream_movie_progress', JSON.stringify({ '500': { id: '500', time: 4320, duration: 7200 } }));
        const antes = todasAsChaves();

        expect(storage.getFavorites().map(f => f.title)).toEqual(['Globo']); // antes do boot de migração
        garantirDonoDosDados();
        garantirDonoDosDados(); // idempotente
        expect(storage.getFavorites().map(f => f.title)).toEqual(['Globo']);
        expect(progressService.getMovieResumeTime('500')).toBe(4320);
        const depois = todasAsChaves();
        expect(Object.keys(depois).filter(k => !(k in antes))).toEqual(['neostream_data_owner']);
    });
});

describe('provedor que mudou de endereço', () => {
    function comDadosNoA() {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        progressService.saveMovie({ ...filme('500'), streamId: 77, grupoName: 'Duna' });
        entrar(B);
    }

    it('só oferece quando o novo está vazio e o outro tem dado', () => {
        entrar(A);
        garantirDonoDosDados();
        entrar(B);
        expect(devoOferecerHeranca()).toBe(false); // A não tem nada
    });

    it('sim: copia favoritos e progresso (com os campos novos), mantém o A e pergunta uma vez só', () => {
        comDadosNoA();
        expect(devoOferecerHeranca()).toBe(true);
        expect(aceitarHeranca()).toBe(true);
        expect(storage.getFavorites().map(f => f.title)).toEqual(['Globo']);
        const p = progressService.getMovie('500');
        expect(p?.streamId).toBe(77);
        expect(p?.grupoName).toBe('Duna');
        expect(devoOferecerHeranca()).toBe(false);
        expect(localStorage.getItem('neostream_favorites')).toContain('Globo');
    });

    it('não: nada é copiado e não pergunta de novo', () => {
        comDadosNoA();
        recusarHeranca();
        expect(storage.getFavorites()).toEqual([]);
        expect(devoOferecerHeranca()).toBe(false);
    });

    it('memória cheia: não copia pela metade nem dá a pergunta por respondida', () => {
        comDadosNoA();
        // A TV fica sem espaço para a cópia: mesmo conteúdo, quota no limite
        const foto = todasAsChaves();
        const { used } = installFakeStorage();
        for (const [k, v] of Object.entries(foto)) localStorage.setItem(k, v as string);
        installFakeStorage(used() + 20);
        for (const [k, v] of Object.entries(foto)) localStorage.setItem(k, v as string);
        expect(aceitarHeranca()).toBe(false);
        expect(devoOferecerHeranca()).toBe(true); // continua pendente
        expect(localStorage.getItem('neostream_favorites')).toContain('Globo'); // o A intacto
    });
});
