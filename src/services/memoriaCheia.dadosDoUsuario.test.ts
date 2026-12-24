// 💾 Com a memória da TV cheia de cache (capas do TMDB), três dados DO USUÁRIO
// ainda gravavam por cópia própria do try/catch e perdiam a escrita em silêncio:
// lembretes, canais ocultos e a ordem dos favoritos. Favoritos, PIN e playlists
// já passavam pelo safeStorage, que apaga o cache e grava.
import { describe, it, expect, beforeEach } from 'vitest';
import { installFakeStorage, type FakeStorage } from '../testing/fakeStorage';
import { reminderService } from './reminderService';
import { hiddenChannels, hiddenCategories } from './liveExtras';
import { favoriteOrder } from './liveDiscovery';

const QUOTA = 20_000;
let fake: FakeStorage;

beforeEach(() => {
    fake = installFakeStorage(QUOTA);
});

/** Quota toda tomada por cache do TMDB (descartável). */
function encherDeCache(): void {
    fake.store.set('tmdb_550', 'x'.repeat(QUOTA - 2000));
}

/** Quota tomada por dado do usuário: nada para podar. */
function encherDeDadoDoUsuario(): void {
    fake.store.set('neostream_favorites', 'x'.repeat(QUOTA));
}

const lembrete = { streamId: 7, channelName: 'Canal', programTitle: 'Jogo', startMs: Date.now() + 3_600_000 };

describe('memória cheia de cache', () => {
    it('o lembrete é gravado (poda o cache) e fica guardado', () => {
        encherDeCache();
        expect(reminderService.toggle(lembrete)).toBe('criado');
        expect(reminderService.list()).toHaveLength(1);
        expect(fake.store.has('tmdb_550')).toBe(false);
        reminderService.remove(reminderService.list()[0].id);
    });

    it('canal e categoria ocultos são gravados', () => {
        encherDeCache();
        expect(hiddenChannels.toggle(10).has(10)).toBe(true);
        expect(hiddenChannels.get().has(10)).toBe(true);
        encherDeCache();
        hiddenCategories.toggle('5');
        expect(hiddenCategories.get().has('5')).toBe(true);
    });

    it('a ordem dos favoritos é gravada', () => {
        encherDeCache();
        favoriteOrder.move([1, 2, 3], 3, -1);
        expect(favoriteOrder.get()).toEqual([1, 3, 2]);
    });
});

describe('memória cheia de dado do usuário (nada a podar)', () => {
    it('diz cheio (nem criou nem removeu): nem guardado nem armado', () => {
        encherDeDadoDoUsuario();
        expect(reminderService.toggle(lembrete)).toBe('cheio');
        expect(reminderService.list()).toHaveLength(0);
        // E o OK de novo tenta criar outra vez, em vez de "remover" um fantasma
        expect(reminderService.has(lembrete.streamId, lembrete.startMs)).toBe(false);
    });
});
