// @vitest-environment jsdom
//
// Item 41 — filme com versões (DUB/LEG/4K): a pessoa para na LEGENDADA, volta
// pela Home/Minha Lista/Favoritos e o OK tocava a versão principal do grupo
// no minuto da outra (ou pedia o id de um mkv com a extensão de um mp4).
// O progresso é do GRUPO (movieId); agora grava também qual stream tocou.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';

let ultimo: { src: string; title?: string; resumeTime?: number | null; onTimeUpdate: (t: number, d: number) => void; onStreamFailed?: (causa: 'notfound' | 'network' | 'media' | 'fatal' | 'stall') => void } | null = null;
vi.mock('./VideoPlayer', () => ({
    VideoPlayer: (props: { src: string; title?: string; resumeTime?: number | null; onTimeUpdate: (t: number, d: number) => void; onStreamFailed?: (causa: 'notfound' | 'network' | 'media' | 'fatal' | 'stall') => void }) => {
        ultimo = props;
        return <div className="player-de-teste" />;
    },
}));

import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { progressService } from '../services/progressService';
import { MoviePlayer } from './MoviePlayer';

beforeEach(() => {
    installFakeStorage();
    ultimo = null;
    vi.spyOn(api, 'getVodStreamUrl').mockImplementation((id, ext) => `http://painel/movie/${id}.${ext}`);
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('MoviePlayer — retoma na versão em que a pessoa parou', () => {
    it('parou na versão 22 (mkv) do grupo 10: a volta sem versão escolhida toca o 22.mkv, no minuto salvo', () => {
        // 1ª sessão: escolheu a legendada (stream 22) dentro do grupo 10
        const primeira = render(
            <MoviePlayer movieId="10" title="Duna LEG" container="mkv" streamId={22} onClose={() => {}} />
        );
        ultimo!.onTimeUpdate(900, 7200);
        primeira.unmount();
        expect(progressService.getMovie('10')?.streamId).toBe(22);

        // Volta pela Home: o card do grupo (id 10, container mp4 do principal), sem streamId
        render(<MoviePlayer movieId="10" title="Duna LEG" container="mp4" onClose={() => {}} />);
        expect(ultimo!.src).toBe('http://painel/movie/22.mkv');
        expect(ultimo!.resumeTime).toBe(900);
    });

    it('retomando a legendada, o nome mostrado e gravado é o dela, não o do representante', () => {
        progressService.saveMovie({ id: '10', name: 'Duna HD [LEG]', container: 'mkv', streamId: 22, time: 900, duration: 7200 });
        render(<MoviePlayer movieId="10" title="Duna 4K [DUB]" container="mp4" onClose={() => {}} />);
        expect(ultimo!.src).toBe('http://painel/movie/22.mkv');
        expect(ultimo!.title).toBe('Duna HD [LEG]');
        ultimo!.onTimeUpdate(950, 7200);
        expect(progressService.getMovie('10')?.name).toBe('Duna HD [LEG]');
    });

    it('escolha explícita de versão sempre manda sobre a salva', () => {
        progressService.saveMovie({ id: '10', name: 'Duna', container: 'mkv', streamId: 22, time: 900, duration: 7200 });
        render(<MoviePlayer movieId="10" title="Duna" container="mp4" streamId={10} onClose={() => {}} />);
        expect(ultimo!.src).toBe('http://painel/movie/10.mp4');
    });

    it('registro antigo, sem o campo, toca o próprio id como sempre', () => {
        progressService.saveMovie({ id: '10', name: 'Duna', container: 'mp4', time: 900, duration: 7200 });
        render(<MoviePlayer movieId="10" title="Duna" container="mp4" onClose={() => {}} />);
        expect(ultimo!.src).toBe('http://painel/movie/10.mp4');
        expect(progressService.getMovie('10')?.streamId).toBeUndefined();
    });

    it('filme que já terminou recomeça na versão principal do grupo', () => {
        progressService.saveMovie({ id: '10', name: 'Duna', container: 'mkv', streamId: 22, time: 7100, duration: 7200 });
        render(<MoviePlayer movieId="10" title="Duna" container="mp4" onClose={() => {}} />);
        expect(ultimo!.src).toBe('http://painel/movie/10.mp4');
    });

    it('chegar aos créditos no meio da sessão não troca o vídeo que está tocando', () => {
        progressService.saveMovie({ id: '10', name: 'Duna', container: 'mkv', streamId: 22, time: 900, duration: 7200 });
        const { rerender } = render(<MoviePlayer movieId="10" title="Duna" container="mp4" onClose={() => {}} />);
        const antes = ultimo!.src;
        ultimo!.onTimeUpdate(7150, 7200); // conclui: o progresso vira "completed"
        rerender(<MoviePlayer movieId="10" title="Duna" container="mp4" onClose={() => {}} />);
        expect(progressService.getMovie('10')?.completed).toBe(true);
        expect(ultimo!.src).toBe(antes);
    });

    // O provedor pode tirar a versão em que a pessoa parou. Minha Lista e
    // Favoritos não têm o catálogo à mão: a versão salva falha uma vez e a
    // reprodução cai no id do grupo, em vez de repetir o id morto no "Tentar de novo"
    it('a versão salva falhou: cai uma vez no id do grupo, com o nome e o container do card', () => {
        progressService.saveMovie({ id: '10', name: 'Duna HD [LEG]', container: 'mkv', streamId: 22, time: 900, duration: 7200 });
        render(<MoviePlayer movieId="10" title="Duna 4K [DUB]" container="mp4" onClose={() => {}} />);
        expect(ultimo!.src).toBe('http://painel/movie/22.mkv');

        act(() => { ultimo!.onStreamFailed!('notfound'); });
        expect(ultimo!.src).toBe('http://painel/movie/10.mp4');
        expect(ultimo!.title).toBe('Duna 4K [DUB]');
        expect(ultimo!.onStreamFailed).toBeUndefined(); // só cai uma vez
        ultimo!.onTimeUpdate(950, 7200);
        expect(progressService.getMovie('10')?.streamId).toBeUndefined();
    });

    it('escolha explícita de versão que falha não é trocada pelo player', () => {
        progressService.saveMovie({ id: '10', name: 'Duna', container: 'mkv', streamId: 22, time: 900, duration: 7200 });
        render(<MoviePlayer movieId="10" title="Duna" container="mp4" streamId={22} onClose={() => {}} />);
        expect(ultimo!.onStreamFailed).toBeUndefined();
    });

    it('queda de rede não derruba a versão salva; versão que já tocou nesta sessão também não', () => {
        progressService.saveMovie({ id: '10', name: 'Duna HD [LEG]', container: 'mkv', streamId: 22, time: 900, duration: 7200 });
        render(<MoviePlayer movieId="10" title="Duna 4K [DUB]" container="mp4" onClose={() => {}} />);
        act(() => { ultimo!.onStreamFailed!('network'); });
        expect(ultimo!.src).toBe('http://painel/movie/22.mkv');
        ultimo!.onTimeUpdate(950, 7200); // tocou
        act(() => { ultimo!.onStreamFailed!('notfound'); });
        expect(ultimo!.src).toBe('http://painel/movie/22.mkv');
    });

    it('versão confirmada pelo catálogo não arma a queda', () => {
        progressService.saveMovie({ id: '10', name: 'Duna HD [LEG]', container: 'mkv', streamId: 22, time: 900, duration: 7200 });
        render(<MoviePlayer movieId="10" title="Duna 4K [DUB]" container="mp4" versaoConfirmada onClose={() => {}} />);
        expect(ultimo!.onStreamFailed).toBeUndefined();
    });

    it('caída no grupo a partir do registro (Home): usa o container e o nome do GRUPO, não os da versão morta', () => {
        // 1ª sessão: abriu pelo card do grupo e escolheu a legendada
        const primeira = render(<MoviePlayer movieId="10" title="Duna 4K [DUB]" container="mp4" streamId={22} onClose={() => {}} />);
        ultimo!.onTimeUpdate(900, 7200);
        primeira.unmount();
        expect(progressService.getMovie('10')).toMatchObject({ grupoName: 'Duna 4K [DUB]', grupoContainer: 'mp4' });

        // Home abre com os dados do próprio registro (versão legendada, mkv)
        const salvo = progressService.getMovie('10')!;
        render(<MoviePlayer movieId="10" title={salvo.name} container={salvo.container} onClose={() => {}} />);
        act(() => { ultimo!.onStreamFailed!('notfound'); });
        expect(ultimo!.src).toBe('http://painel/movie/10.mp4');
        expect(ultimo!.title).toBe('Duna 4K [DUB]');
    });

    it('registro antigo, sem os dados do grupo: container igual ao da morta cai em mp4', () => {
        progressService.saveMovie({ id: '10', name: 'Duna [LEG]', container: 'mkv', streamId: 22, time: 900, duration: 7200 });
        render(<MoviePlayer movieId="10" title="Duna [LEG]" container="mkv" onClose={() => {}} />);
        act(() => { ultimo!.onStreamFailed!('notfound'); });
        expect(ultimo!.src).toBe('http://painel/movie/10.mp4');
    });
});
