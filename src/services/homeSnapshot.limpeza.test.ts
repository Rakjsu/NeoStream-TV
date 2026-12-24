// O retrato da Home de perfil que não é o 'default' ficava no aparelho depois de
// Sair da conta e depois de excluir o perfil: a limpeza de playlist procura
// chaves que TERMINAM no id da playlist, e a exclusão de perfil só apagava as
// chaves de dado do perfil.

import { describe, it, expect, beforeEach } from 'vitest';
import { installFakeStorage } from '../testing/fakeStorage';
import { homeSnapshot } from './homeSnapshot';
import { playlistService } from './playlistService';
import { purgeProfileData } from './profileScope';

const retrato = { kids: false, tv: true, vod: true, counts: { live: 1, vod: 1, series: 1 },
    recentMovies: [], recentSeries: [], recommendations: [], seedRow: null, topItems: [], newEpisodesList: [] };
const gravarPerfis = (ativo: string) => localStorage.setItem('neostream_tv_profiles', JSON.stringify({
    profiles: [{ id: 'default' }, { id: 'kids-default' }, { id: 'novo' }], activeProfileId: ativo,
}));
const chaves = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!)
    .filter(k => k.startsWith('neostream_catalog_cache_home'));
function gravarEmTodos() {
    for (const p of ['default', 'kids-default', 'novo']) {
        gravarPerfis(p);
        homeSnapshot.write(retrato);
    }
}

beforeEach(() => {
    installFakeStorage();
    playlistService.registerFromLogin({ url: 'http://x.test', username: 'u', password: 'p' });
});

describe('retrato da Home — limpeza', () => {
    it('Sair da conta leva o retrato de todos os perfis', () => {
        gravarEmTodos();
        expect(chaves()).toHaveLength(3);
        playlistService.clearAll();
        expect(chaves()).toEqual([]);
    });

    it('excluir o perfil leva o retrato dele e só o dele', () => {
        gravarEmTodos();
        purgeProfileData('novo');
        expect(chaves()).toHaveLength(2);
        expect(chaves().some(k => k.includes('novo'))).toBe(false);
        purgeProfileData('default');
        expect(chaves()).toHaveLength(1);
        expect(chaves()[0]).toContain('kids-default');
    });
});
