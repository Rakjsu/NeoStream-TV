// @vitest-environment jsdom
//
// Trocar de provedor apaga o último canal e o zap de TODOS os perfis: os ids se
// repetem entre provedores, e o "Ligar e assistir" de outro perfil tocava um
// canal errado (ou o do provedor antigo no boot seguinte a um login novo).
import { describe, it, expect, beforeEach } from 'vitest';
import { playlistService } from './playlistService';

const ANA = 'neostream_last_channel__p_ana';
const ZAP_ANA = 'neostream_zap_history__p_ana';

function semear(): void {
    localStorage.clear();
    localStorage.setItem('neostream_playlists', JSON.stringify({
        activeId: 'a',
        playlists: [
            { id: 'a', alias: 'A', url: 'http://a.invalid', username: 'u', password: 'p', addedAt: 1 },
            { id: 'b', alias: 'B', url: 'http://b.invalid', username: 'u', password: 'p', addedAt: 2 },
        ],
    }));
    localStorage.setItem('neostream_tv_profiles', JSON.stringify({ activeProfileId: 'default', profiles: [] }));
    localStorage.setItem('neostream_last_channel', '1');
    localStorage.setItem(ANA, '123');
    localStorage.setItem(ZAP_ANA, '[123]');
    localStorage.setItem('neostream_favorites__p_ana', '[1]');
}

describe('canal e zap saem de todos os perfis ao trocar de provedor', () => {
    beforeEach(semear);

    it('setActive apaga o canal dos perfis inativos também', () => {
        expect(playlistService.setActive('b')).toBe(true);
        expect(localStorage.getItem('neostream_last_channel')).toBeNull();
        expect(localStorage.getItem(ANA)).toBeNull();
        expect(localStorage.getItem(ZAP_ANA)).toBeNull();
        expect(localStorage.getItem('neostream_favorites__p_ana')).toBe('[1]');
    });

    it('registerFromLogin de provedor novo apaga; o mesmo provedor guarda', () => {
        playlistService.registerFromLogin({ url: 'http://a.invalid', username: 'u', password: 'novo' });
        expect(localStorage.getItem(ANA)).toBe('123');

        playlistService.registerFromLogin({ url: 'http://novo.invalid', username: 'n', password: 'p' });
        expect(localStorage.getItem('neostream_last_channel')).toBeNull();
        expect(localStorage.getItem(ANA)).toBeNull();
        expect(localStorage.getItem(ZAP_ANA)).toBeNull();
    });
});
