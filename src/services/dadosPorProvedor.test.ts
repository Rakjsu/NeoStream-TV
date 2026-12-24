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
    scopedKey, garantirDonoDosDados, devoOferecerHeranca, aceitarHerancaComResumo, recusarHeranca, purgeProfileData, origemDaHeranca,
    origensDaHeranca, adiarHeranca, provedorAtivoTemDado,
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
        expect(Object.keys(depois).filter(k => !(k in antes))).toEqual(['neostream_data_owner', 'neostream_provedores_usados']);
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
        expect(aceitarHerancaComResumo().ok).toBe(true);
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
        expect(aceitarHerancaComResumo().ok).toBe(false);
        expect(devoOferecerHeranca()).toBe(true); // continua pendente
        expect(localStorage.getItem('neostream_favorites')).toContain('Globo'); // o A intacto
    });
});

/** Mesmo conteúdo, num armazenamento com teto de `extra` bytes acima do que já está gravado. */
function comTeto(extra: number) {
    const foto = todasAsChaves();
    const { used } = installFakeStorage();
    for (const [k, v] of Object.entries(foto)) localStorage.setItem(k, v as string);
    const teto = used() + extra;
    installFakeStorage(teto);
    for (const [k, v] of Object.entries(foto)) localStorage.setItem(k, v as string);
}

describe('de onde vem a herança: o provedor que a pessoa usava, não o dono', () => {
    const B2 = { url: 'http://painel-b-novo.tv', username: 'u', password: 'p' };

    it('A -> B -> endereço novo do B traz o que é do B, não os ids velhos do A', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '1', type: 'channel', title: 'velho do A' });
        entrar(B);
        storage.addFavorite({ id: '2', type: 'channel', title: 'atual do B' });
        entrar(B2);
        expect(devoOferecerHeranca()).toBe(true);
        expect(origemDaHeranca()?.nome).toBe('painel-b.tv');
        expect(aceitarHerancaComResumo().ok).toBe(true);
        expect(storage.getFavorites().map(f => f.title)).toEqual(['atual do B']);
    });

    it('A vazio e favorito só no B: o endereço novo do B ainda recebe a pergunta', () => {
        entrar(A);
        garantirDonoDosDados();
        entrar(B);
        storage.addFavorite({ id: '2', type: 'channel', title: 'atual do B' });
        entrar(B2);
        expect(devoOferecerHeranca()).toBe(true);
        expect(aceitarHerancaComResumo().ok).toBe(true);
        expect(storage.getFavorites().map(f => f.title)).toEqual(['atual do B']);
    });

    it('o mesmo provedor muda de endereço duas vezes: a segunda traz a cópia atual, não a antiga', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '1', type: 'channel', title: 'velho' });
        const A2 = { ...A, url: 'http://a2.tv' };
        const A3 = { ...A, url: 'http://a3.tv' };
        entrar(A2);
        expect(aceitarHerancaComResumo().ok).toBe(true);
        storage.addFavorite({ id: '9', type: 'channel', title: 'salvo no A2' });
        progressService.saveMovie(filme('900'));
        entrar(A3);
        expect(devoOferecerHeranca()).toBe(true);
        expect(aceitarHerancaComResumo().ok).toBe(true);
        expect(storage.getFavorites().map(f => f.title).sort()).toEqual(['salvo no A2', 'velho']);
        expect(progressService.getMovie('900')).not.toBeNull();
    });

    it('Sair e entrar com endereço novo: o provedor usado por último continua sendo a origem', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '1', type: 'channel', title: 'do A' });
        entrar(B);
        storage.addFavorite({ id: '2', type: 'channel', title: 'do B' });
        playlistService.clearAll();
        storage.clearCredentials();
        entrar(B2);
        expect(aceitarHerancaComResumo().ok).toBe(true);
        expect(storage.getFavorites().map(f => f.title)).toEqual(['do B']);
    });

    it('http e https do mesmo painel são o mesmo provedor', () => {
        entrar({ ...A, url: 'https://painel-a.tv' });
        garantirDonoDosDados();
        storage.addFavorite({ id: '1', type: 'channel', title: 'do A' });
        playlistService.clearAll();
        storage.clearCredentials();
        entrar({ ...A, url: 'painel-a.tv:80' });
        expect(storage.getFavorites().map(f => f.title)).toEqual(['do A']);
    });
});

describe('o dono não some com o "Apagar conta e perfis"', () => {
    it('depois do reset da conta, entrar no B mostra o que é do B', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '1', type: 'channel', title: 'do A' });
        entrar(B);
        storage.addFavorite({ id: '2', type: 'channel', title: 'do B' });
        resetGroup('conta');
        entrar(B);
        garantirDonoDosDados();
        expect(storage.getFavorites().map(f => f.title)).toEqual(['do B']);
    });
});

describe('memória cheia', () => {
    it('o dono é gravado mesmo com cache ocupando a memória: o B não herda o dado do A', () => {
        // formato antigo: duas playlists, dado sem marca, sem dono
        localStorage.setItem('neostream_playlists', JSON.stringify({
            activeId: 'x', playlists: [
                { id: 'x', alias: 'a', addedAt: 1, url: 'http://painel-a.tv', username: 'u', password: 'p' },
                { id: 'y', alias: 'b', addedAt: 2, url: 'http://painel-b.tv', username: 'u', password: 'p' },
            ],
        }));
        localStorage.setItem('neostream_favorites', JSON.stringify([{ id: '120', type: 'channel', title: 'Globo' }]));
        localStorage.setItem('tmdb_x', 'x'.repeat(5000));
        comTeto(200); // cabe o registro de uso, não cabe o dono: só a poda do cache resolve
        expect(garantirDonoDosDados()).toBe(true);
        expect(localStorage.getItem('neostream_data_owner')).not.toBeNull();
        expect(playlistService.setActive('y')).toBe(true);
        expect(storage.getFavorites()).toEqual([]);
    });

    it('sem espaço nem depois da poda, a troca de playlist não acontece', () => {
        localStorage.setItem('neostream_playlists', JSON.stringify({
            activeId: 'x', playlists: [
                { id: 'x', alias: 'a', addedAt: 1, url: 'http://painel-a.tv', username: 'u', password: 'p' },
                { id: 'y', alias: 'b', addedAt: 2, url: 'http://painel-b.tv', username: 'u', password: 'p' },
            ],
        }));
        localStorage.setItem('neostream_favorites', JSON.stringify([{ id: '120', type: 'channel', title: 'Globo' }]));
        comTeto(10);
        expect(playlistService.setActive('y')).toBe(false);
        expect(playlistService.getActiveId()).toBe('x');
        expect(storage.getFavorites().map(f => f.title)).toEqual(['Globo']);
    });

    function dadosNoA(filmes: number) {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        for (let i = 0; i < filmes; i++) progressService.saveMovie(filme(String(i + 1)));
        entrar(B);
    }

    it('a cópia poda o cache descartável em vez de dizer que não cabe', () => {
        dadosNoA(1);
        localStorage.setItem('tmdb_x', 'x'.repeat(5000));
        comTeto(20);
        expect(aceitarHerancaComResumo().ok).toBe(true);
        expect(storage.getFavorites().map(f => f.title)).toEqual(['Globo']);
    });

    it('se a segunda chave não cabe, desfaz a primeira e a pergunta continua pendente', () => {
        dadosNoA(20);
        comTeto(500);
        expect(aceitarHerancaComResumo().ok).toBe(false);
        expect(storage.getFavorites()).toEqual([]);
        expect(progressService.getMovie('3')).toBeNull();
        expect(devoOferecerHeranca()).toBe(true);
    });
});

describe('o que a herança traz', () => {
    it('destino que ficou "[]" (favoritou e desfavoritou) não esconde o que vem do outro', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        entrar(B);
        storage.addFavorite({ id: '5', type: 'channel', title: 'x' });
        storage.removeFavorite('5', 'channel');
        expect(devoOferecerHeranca()).toBe(true);
        expect(aceitarHerancaComResumo().ok).toBe(true);
        expect(storage.getFavorites().map(f => f.title)).toEqual(['Globo']);
    });

    it('canais ocultos vêm junto, e só ter ocultos já justifica a pergunta', () => {
        entrar(A);
        garantirDonoDosDados();
        hiddenChannels.toggle(7);
        entrar(B);
        expect(hiddenChannels.get().has(7)).toBe(false);
        expect(devoOferecerHeranca()).toBe(true);
        expect(aceitarHerancaComResumo().ok).toBe(true);
        expect(hiddenChannels.get().has(7)).toBe(true);
    });
});

describe('o que decide "este provedor tem dado seu"', () => {
    const A2 = { ...A, url: 'http://a2.tv' };
    const selo = () => localStorage.setItem(scopedKey('neostream_series_lastmod'), JSON.stringify({ '77': '1700000000' }));

    function comFavoritoNoA() {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
    }

    it('abrir a ficha de uma série (o selo de episódios novos) não encerra a pergunta', () => {
        comFavoritoNoA();
        entrar(A2);
        selo(); // sem Voltar: só o selo gravado pelo app não faz o provedor "ter dado"
        expect(devoOferecerHeranca()).toBe(true);
        adiarHeranca(); // Voltar: "decide depois"
        expect(devoOferecerHeranca()).toBe(true);
    });

    it('provedor só com selo ou só com lembrete não vira a origem no lugar do que tem favoritos', () => {
        comFavoritoNoA();
        entrar(B);
        selo();
        localStorage.setItem(scopedKey('neostream_reminders'), JSON.stringify([{ id: 'r', startMs: 1 }]));
        entrar(A2);
        expect(origemDaHeranca()?.nome).toContain('painel-a.tv');
        expect(aceitarHerancaComResumo().ok).toBe(true);
        expect(storage.getFavorites().map(f => f.title)).toEqual(['Globo']);
    });

    it('o selo e os lembretes do provedor de origem vêm junto no "sim"', () => {
        comFavoritoNoA();
        selo();
        localStorage.setItem(scopedKey('neostream_reminders'), JSON.stringify([{ id: 'r', startMs: 1 }]));
        entrar(A2);
        expect(aceitarHerancaComResumo().ok).toBe(true);
        expect(localStorage.getItem(scopedKey('neostream_series_lastmod'))).toContain('1700000000');
        expect(localStorage.getItem(scopedKey('neostream_reminders'))).toContain('"r"');
    });

    it('Voltar e depois assistir algo no provedor novo: a pergunta continua, e o "sim" junta sem perder o que é dele', () => {
        comFavoritoNoA();
        progressService.saveMovie(filme('500'));
        entrar(A2);
        adiarHeranca();
        progressService.saveMovie(filme('900', 60));
        storage.addFavorite({ id: '5', type: 'channel', title: 'do novo' });
        expect(devoOferecerHeranca()).toBe(true);
        expect(aceitarHerancaComResumo().ok).toBe(true);
        expect(progressService.getMovie('500')).not.toBeNull();
        expect(progressService.getMovie('900')).not.toBeNull();
        expect(storage.getFavorites().map(f => f.title).sort()).toEqual(['Globo', 'do novo']);
        expect(devoOferecerHeranca()).toBe(false);
    });

    it('sem o Voltar, quem já assistiu algo no provedor novo não é perguntado', () => {
        comFavoritoNoA();
        entrar(A2);
        progressService.saveMovie(filme('900', 60));
        expect(devoOferecerHeranca()).toBe(false);
    });

    it('depois do Não a pergunta não volta, mesmo adiada antes', () => {
        comFavoritoNoA();
        entrar(A2);
        adiarHeranca();
        recusarHeranca();
        expect(devoOferecerHeranca()).toBe(false);
    });
});

describe('qual provedor oferecer quando há mais de um com dado', () => {
    const UB = { ...B, username: 'ub' };
    const B2 = { url: 'http://b-novo.tv', username: 'ub', password: 'p' };

    it('o painel novo da mesma conta vem primeiro, e o outro continua na lista (nada some com um Não)', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '1', type: 'channel', title: 'do A' });
        entrar(UB);
        storage.addFavorite({ id: '2', type: 'channel', title: 'do B' });
        const idA = playlistService.list().find(p => p.url.includes('painel-a'))!.id;
        playlistService.setActive(idA); // usa o A enquanto o B está fora
        entrar(B2);
        const origens = origensDaHeranca();
        expect(origens.map(o => o.nome)).toEqual(['painel-b.tv', 'painel-a.tv:8080']);
        recusarHeranca();
        expect(devoOferecerHeranca()).toBe(false);
        // O caminho de volta pelas Configurações oferece as duas, e cada uma traz só o que é dela
        expect(origensDaHeranca()).toHaveLength(2);
        expect(aceitarHerancaComResumo(origens[1].marca).ok).toBe(true);
        expect(storage.getFavorites().map(f => f.title)).toEqual(['do A']);
    });

    it('sem a mesma conta, vale o provedor usado por último, inclusive o que a pessoa escolheu em "Usar outra playlist"', () => {
        const UA = { ...A, username: 'ua' };
        entrar(UA);
        garantirDonoDosDados();
        storage.addFavorite({ id: '1', type: 'channel', title: 'do A' });
        entrar(UB);
        storage.addFavorite({ id: '2', type: 'channel', title: 'do B' });
        const id = (parte: string) => playlistService.list().find(p => p.url.includes(parte))!.id;
        playlistService.setActive(id('painel-a')); // boot no A
        playlistService.setActive(id('painel-b')); // "Usar B" na tela sem conexão, sem recarregar
        playlistService.clearAll();
        storage.clearCredentials();
        entrar({ url: 'http://novo.tv', username: 'uc', password: 'p' });
        expect(origemDaHeranca()?.nome).toBe('painel-b.tv');
    });
});

describe('login com a memória cheia demais para a lista de playlists', () => {
    it('a credencial manda: o provedor novo não mostra nem grava no dado do anterior', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        comTeto(60);
        entrar({ url: 'http://b.tv', username: 'u', password: 'p' }); // a credencial cabe (é menor); a entrada nova da lista não
        expect(playlistService.list()).toHaveLength(1);
        expect(storage.getCredentials()?.url).toBe('http://b.tv');
        expect(storage.getFavorites()).toEqual([]);
    });
});

describe('"sim" que junta: pela identidade do item, não pelo JSON inteiro', () => {
    const lista = (nome: string, itens: Array<{ id: string; title: string }>) => ({
        id: 'l1', nome, criadaEm: 1, itens: itens.map(i => ({ ...i, type: 'movie', addedAt: 1 })),
    });

    it('o mesmo favorito e o mesmo item da Minha Lista, com addedAt diferente, não duplicam', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        storage.addWatchLater({ id: '500', type: 'movie', title: 'Filme' });
        const A2 = { ...A, url: 'http://a2.tv' };
        entrar(A2);
        adiarHeranca();
        // a pessoa deu Voltar e favoritou de novo, em outro horário
        const agora = Date.now;
        Date.now = () => agora() + 60_000;
        try {
            storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
            storage.addWatchLater({ id: '500', type: 'movie', title: 'Filme' });
        } finally {
            Date.now = agora;
        }
        expect(aceitarHerancaComResumo().ok).toBe(true);
        expect(storage.getFavorites().map(f => f.id)).toEqual(['120']);
        expect(storage.getWatchLater().map(f => f.id)).toEqual(['500']);
    });

    it('trazer duas vezes com a lista alterada no meio: uma lista só, com a união dos itens', () => {
        entrar(A);
        garantirDonoDosDados();
        localStorage.setItem('neostream_lists', JSON.stringify([lista('Clássicos', [{ id: '1', title: 'Um' }])]));
        entrar({ ...A, url: 'http://a2.tv' });
        expect(aceitarHerancaComResumo().ok).toBe(true);
        const chave = scopedKey('neostream_lists');
        const trazida = JSON.parse(localStorage.getItem(chave) as string);
        trazida[0].itens.push({ id: '2', title: 'Dois', type: 'movie', addedAt: 2 });
        localStorage.setItem(chave, JSON.stringify(trazida));
        expect(aceitarHerancaComResumo().ok).toBe(true);
        const depois = JSON.parse(localStorage.getItem(chave) as string);
        expect(depois).toHaveLength(1);
        expect(depois[0].itens.map((i: { id: string }) => i.id).sort()).toEqual(['1', '2']);
    });

    it('progresso: o registro mais novo vence, mesmo vindo da origem', () => {
        entrar(A);
        garantirDonoDosDados();
        progressService.saveMovie(filme('500', 4000));
        entrar({ ...A, url: 'http://a2.tv' });
        expect(aceitarHerancaComResumo().ok).toBe(true);
        // no A2 o filme ficou mais antigo que o do A
        const chave = scopedKey('neostream_movie_progress');
        const mapa = JSON.parse(localStorage.getItem(chave) as string);
        mapa['500'] = { ...mapa['500'], time: 600, updatedAt: 1 };
        localStorage.setItem(chave, JSON.stringify(mapa));
        expect(aceitarHerancaComResumo().ok).toBe(true);
        expect(progressService.getMovieResumeTime('500')).toBe(4000);
    });
});

describe('Voltar pelas Configurações não deixa pendente um provedor que tem dado', () => {
    it('provedorAtivoTemDado separa "nada seu" de "já tem coisa"', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '1', type: 'channel', title: 'do A' });
        entrar(B);
        expect(provedorAtivoTemDado()).toBe(false);
        storage.addFavorite({ id: '2', type: 'channel', title: 'do B' });
        expect(provedorAtivoTemDado()).toBe(true);
    });
});

describe('o usuário da conta não fica legível no aparelho', () => {
    it('depois de Sair e de apagar a conta, nenhuma chave guarda o usuário', () => {
        entrar({ ...A, username: 'joao.silva@x.com' });
        garantirDonoDosDados();
        entrar(B);
        playlistService.clearAll();
        storage.clearCredentials();
        resetGroup('conta');
        const tudo = JSON.stringify(todasAsChaves()).toLowerCase();
        expect(tudo).not.toContain('joao.silva');
    });

    it('o mesmo usuário em outro endereço ainda é a mesma conta (a origem vem primeiro)', () => {
        entrar({ ...A, username: 'ua' });
        garantirDonoDosDados();
        storage.addFavorite({ id: '1', type: 'channel', title: 'do A' });
        entrar({ url: 'http://painel-b.tv', username: 'ub', password: 'p' });
        storage.addFavorite({ id: '2', type: 'channel', title: 'do B' });
        entrar({ url: 'http://painel-a2.tv', username: 'ua', password: 'p' });
        expect(origemDaHeranca()?.nome).toBe('painel-a.tv:8080');
    });
});

describe('formato antigo sem dono e memória cheia no login', () => {
    it('boot sem dono, com a lista no A e a credencial no B (login que não coube): o dado é do A', () => {
        localStorage.setItem('neostream_playlists', JSON.stringify({
            activeId: 'x1',
            playlists: [{ id: 'x1', alias: 'a', addedAt: 1, url: 'http://painel-a.tv:8080', username: 'u', password: 'p' }],
        }));
        localStorage.setItem('neostream_credentials', JSON.stringify(B));
        localStorage.setItem('neostream_favorites', JSON.stringify([{ id: '120', type: 'channel', title: 'Globo' }]));
        garantirDonoDosDados();
        expect(storage.getFavorites()).toEqual([]); // o B não herda por engano
        localStorage.setItem('neostream_credentials', JSON.stringify(A));
        expect(storage.getFavorites().map(f => f.title)).toEqual(['Globo']);
    });

    it('com folga para o dono mas não para o registro de uso, o dono entra antes do registro de uso', () => {
        localStorage.setItem('neostream_playlists', JSON.stringify({
            activeId: 'x1',
            playlists: [{ id: 'x1', alias: 'a', addedAt: 1, url: 'http://painel-a.tv:8080', username: 'u', password: 'p' }],
        }));
        localStorage.setItem('neostream_credentials', JSON.stringify(A));
        localStorage.setItem('neostream_favorites', JSON.stringify([{ id: '120', type: 'channel', title: 'Globo' }]));
        comTeto(220);
        garantirDonoDosDados();
        expect(localStorage.getItem('neostream_data_owner')).not.toBeNull();
    });
});
