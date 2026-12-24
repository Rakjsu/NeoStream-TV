// A máquina de reconexão, sem DOM, sem timer de verdade e sem React: cada caso é
// uma sequência de eventos com o relógio na mão (Sim). Dois blocos:
//   1. exemplos — cada falha que as revisões acharam virou uma sequência fixa;
//   2. sorteio — milhares de sequências com semente fixa conferidas contra as invariantes.
import { describe, it, expect } from 'vitest';
import { reconnectDelayMs } from './playerDecisions';
import {
    estadoInicial, reduzir, viewDe,
    SILENCIO_MS, TETO_CARGA_MS, VIGIA_MS, RELIGAR_MS, POSICAO_MINIMA, SAUDE_MS, primeiraCarga,
    type Causa, type Efeito, type Estado, type Evento, type Instante, type Resultado,
} from './reconexao';

type SemS = Evento extends infer E ? E extends { s: unknown } ? Omit<E, 's'> : never : never;

/** Um mundo mínimo em volta da máquina: relógio, posição do vídeo e UM timer (como o adaptador). */
class Sim {
    e: Estado;
    t = 1_000_000;
    pos = 0;
    paused = false;
    lista: number | null = null;
    erro = false;
    fim = false;
    oculta = false;
    timer: { id: number; em: number } | null = null;
    log: Efeito[] = [];
    ultimos: Efeito[] = [];
    readonly vivo: boolean;
    readonly autoPlay: boolean;

    constructor(p: { vivo: boolean; autoPlay?: boolean }) {
        this.vivo = p.vivo;
        this.autoPlay = p.autoPlay ?? true;
        this.e = estadoInicial({ vivo: p.vivo, autoPlay: this.autoPlay, src: 'a', t: this.t });
        this.enviar({ tipo: 'fonte', vivo: p.vivo, autoPlay: this.autoPlay, src: 'a' });
    }

    s(): Instante {
        return { t: this.t, pos: this.pos, paused: this.paused, lista: this.lista, oculta: this.oculta, erro: this.erro, fim: this.fim };
    }

    enviar(ev: SemS): Resultado {
        const r = reduzir(this.e, { ...ev, s: this.s() } as Evento);
        this.e = r.estado;
        this.ultimos = r.efeitos;
        this.log.push(...r.efeitos);
        for (const ef of r.efeitos) {
            if (ef.tipo === 'armar') this.timer = { id: ef.id, em: this.t + ef.ms };
            else if (ef.tipo === 'cancelar') this.timer = null;
            else if (ef.tipo === 'tocar') this.paused = false;
            else if (ef.tipo === 'pausar') this.paused = true;
            else if (ef.tipo === 'recarregar' || ef.tipo === 'soltar') this.paused = true; // o load() pausa o <video>
            else if (ef.tipo === 'buscar') this.pos = ef.pos;
        }
        return r;
    }

    /** Passa o tempo entregando os timers que vencem; com `anda`, a imagem anda 1 s por segundo. */
    avancar(ms: number, anda = false): void {
        const fim = this.t + ms;
        while (this.timer && this.timer.em <= fim) {
            const { id, em } = this.timer;
            this.timer = null;
            if (anda && !this.paused) this.pos += (em - this.t) / 1000;
            this.t = em;
            this.enviar({ tipo: 'timer', id });
        }
        if (anda && !this.paused) this.pos += (fim - this.t) / 1000;
        this.t = fim;
    }

    efeitos = (tipo: Efeito['tipo']) => this.ultimos.filter(f => f.tipo === tipo);
    foi = (tipo: Efeito['tipo']) => this.log.some(f => f.tipo === tipo);
    meta() { this.enviar({ tipo: 'meta' }); }
    tocando() { this.enviar({ tipo: 'tocando' }); }
    /** Carrega e toca (o que o `comecarATocar` dos testes de tela faz). */
    abrir() { this.meta(); this.tocando(); }
    falha(causa: Causa, hls = false) { this.enviar({ tipo: 'falha', causa, hls }); }
}

const ESPERAS = [2000, 4000, 8000, 16000];

describe('provas de abertura', () => {
    it('a fonte nova arma o silêncio e recomeça tudo', () => {
        const sim = new Sim({ vivo: true });
        expect(sim.e.fase).toBe('carregando');
        expect(sim.e.quer).toBe('tocar');
        expect(sim.ultimos).toEqual([{ tipo: 'armar', ms: SILENCIO_MS, id: sim.e.timer!.id }]);
    });

    it('loadedmetadata: toca se a pessoa quer, pausa se ela pausou; só quem toca ganha o vigia', () => {
        const toca = new Sim({ vivo: false });
        toca.meta();
        expect(toca.e.fase).toBe('aberta');
        expect(toca.ultimos.map(f => f.tipo)).toEqual(['armar', 'tocar']);
        expect(toca.e.timer?.tipo).toBe('vigia');

        const pausa = new Sim({ vivo: false, autoPlay: false });
        pausa.meta();
        expect(pausa.ultimos.some(f => f.tipo === 'tocar')).toBe(false);
        expect(pausa.efeitos('pausar')).toHaveLength(1);
        expect(pausa.e.timer).toBeNull();
    });

    it('um play() que veio de fora não vence a pausa da pessoa', () => {
        const sim = new Sim({ vivo: false, autoPlay: false });
        sim.meta();
        sim.paused = false;
        sim.tocando();
        expect(sim.efeitos('pausar')).toHaveLength(1);
        expect(sim.e.quer).toBe('pausar');
    });
});

describe('falha de rede: 4 tentativas e depois desiste', () => {
    it('espera 2, 4, 8 e 16 s; a 5ª falha mostra o erro e chama o pai (troca de variante)', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        for (let n = 1; n <= 4; n++) {
            sim.falha('network');
            expect(sim.e.tentativa).toBe(n);
            expect(sim.e.fase).toBe('esperando');
            expect(viewDe(sim.e).reconectando).toBe(n);
            sim.avancar(ESPERAS[n - 1] - 1);
            expect(sim.efeitos('recarregar')).toHaveLength(0);
            sim.avancar(1);
            expect(sim.efeitos('recarregar')).toHaveLength(1);
            expect(sim.e.fase).toBe('carregando');
        }
        sim.falha('network');
        expect(sim.e.fase).toBe('erro');
        expect(sim.e.falha).toBe('network');
        expect(sim.efeitos('desistir')).toEqual([{ tipo: 'desistir', causa: 'network', avisarPai: true }]);
        expect(sim.timer).toBeNull();
    });

    it('o backoff é o de playerDecisions', () => {
        expect(ESPERAS).toEqual([1, 2, 3, 4].map(reconnectDelayMs));
    });

    it('falha que chega com a reconexão já agendada não gasta tentativa', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        sim.falha('network');
        const antes = sim.e;
        sim.falha('network');
        expect(sim.e).toBe(antes);
        expect(sim.ultimos).toEqual([]);
    });

    it('religar leve: a 1ª falha de rede do hls.js com o vídeo aberto só religa a carga e o trecho que chega encerra o assunto', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        sim.falha('network', true);
        expect(sim.efeitos('religar')).toHaveLength(1);
        expect(sim.e.fase).toBe('aberta');
        expect(sim.e.tentativa).toBe(0);
        expect(viewDe(sim.e).reconectando).toBe(0);
        sim.enviar({ tipo: 'byte', trecho: true });
        expect(sim.e.timer?.tipo).toBe('vigia');
        sim.avancar(60_000, true);
        expect(sim.foi('recarregar')).toBe(false);
    });

    it('religar leve: sem trecho em 5 s, ou um 2º fatal, vira a tentativa 1/4', () => {
        const a = new Sim({ vivo: true });
        a.abrir();
        a.falha('network', true);
        a.avancar(5000);
        expect(a.e.tentativa).toBe(1);
        expect(a.e.fase).toBe('esperando');

        const b = new Sim({ vivo: true });
        b.abrir();
        b.falha('network', true);
        b.falha('network', true);
        expect(b.e.tentativa).toBe(1);
        expect(b.efeitos('religar')).toHaveLength(0);
    });
});

describe('servidor mudo (item 26)', () => {
    it('25 s sem nenhum byte é falha de rede; byte empurra o prazo', () => {
        const mudo = new Sim({ vivo: false });
        mudo.avancar(SILENCIO_MS - 1);
        expect(mudo.e.tentativa).toBe(0);
        mudo.avancar(1);
        expect(mudo.e.tentativa).toBe(1);
        expect(mudo.e.causa).toBe('network');

        const lento = new Sim({ vivo: false });
        lento.avancar(20_000);
        lento.enviar({ tipo: 'byte' });
        lento.avancar(20_000);
        expect(lento.e.tentativa).toBe(0);
        lento.avancar(5_000);
        expect(lento.e.tentativa).toBe(1);
    });

    it('byte que só pinga não segura a carga para sempre', () => {
        const sim = new Sim({ vivo: false });
        for (let i = 0; i < 20 && sim.e.tentativa === 0; i++) {
            sim.avancar(10_000);
            sim.enviar({ tipo: 'byte' });
        }
        expect(sim.e.tentativa).toBe(1);
        expect(sim.t - 1_000_000).toBeLessThanOrEqual(TETO_CARGA_MS + SILENCIO_MS);
    });

    it('filme lento que abre enquanto a tentativa espera: adota a carga, sem recarga, voltando à posição', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        sim.pos = 4800;
        sim.falha('network');
        sim.avancar(2000); // a recarga volta a ser lenta e o silêncio de 25 s a dá por perdida
        sim.avancar(SILENCIO_MS);
        expect(sim.e.fase).toBe('esperando');
        expect(sim.e.origem).toBe('timer');
        expect(sim.e.posRetomar).toBe(4800);
        sim.pos = 0; // o load() zerou o relógio
        sim.log = [];
        sim.meta();
        expect(sim.e.fase).toBe('aberta');
        expect(sim.log).toContainEqual({ tipo: 'buscar', pos: 4800 });
        expect(sim.foi('recarregar')).toBe(false);
        expect(sim.e.posRetomar).toBeNull();
    });

    it('silêncio de 25 s e depois o playing: não recarrega o filme que já toca', () => {
        const sim = new Sim({ vivo: false });
        sim.avancar(SILENCIO_MS);
        expect(sim.e.tentativa).toBe(1);
        sim.avancar(1000);
        sim.tocando();
        expect(sim.e.fase).toBe('aberta');
        sim.avancar(60_000, true);
        expect(sim.foi('recarregar')).toBe(false);
    });

    it('já o erro do hls.js (pipeline parado) não é adotado por um playing que sobra no buffer', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        sim.falha('network'); // origem 'pipeline'
        sim.tocando();
        expect(sim.e.fase).toBe('esperando');
        sim.avancar(2000);
        expect(sim.efeitos('recarregar')).toHaveLength(1);
    });
});

describe('recusa 404/403 (item 25)', () => {
    it.each(['notfound', 'forbidden'] as const)('%s num canal que já tocava: uma recarga completa e a 2ª em 60 s é definitiva', (causa) => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        sim.falha(causa);
        expect(sim.e.tentativa).toBe(1);
        expect(sim.e.fase).toBe('esperando');
        sim.avancar(2000);
        sim.abrir();
        sim.avancar(5000, true);
        sim.falha(causa);
        expect(sim.e.fase).toBe('erro');
        expect(sim.e.falha).toBe(causa);
        expect(sim.efeitos('desistir')[0]).toMatchObject({ causa, avisarPai: true });
    });

    it('depois de 60 s a recusa ganha outra recarga', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        sim.falha('notfound');
        sim.avancar(2000);
        sim.abrir();
        sim.avancar(61_000, true);
        sim.falha('notfound');
        expect(sim.e.fase).toBe('esperando');
    });

    it('canal que nunca tocou: definitivo na hora', () => {
        const sim = new Sim({ vivo: true });
        sim.falha('notfound');
        expect(sim.e.fase).toBe('erro');
    });

    it('codec que a TV não toca vai direto para outra variante, sem recuperar', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        sim.falha('codec');
        expect(sim.e.fase).toBe('erro');
        expect(sim.foi('recuperarMidia')).toBe(false);
        expect(sim.efeitos('desistir')[0]).toMatchObject({ causa: 'codec', avisarPai: true });
    });
});

describe('erro de decodificação (item 19)', () => {
    it('o 1º é passageiro: recupera em silêncio e, ao abrir, volta tocando', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        sim.falha('media', true);
        expect(sim.efeitos('recuperarMidia')).toHaveLength(1);
        expect(sim.e.tentativa).toBe(0);
        sim.meta();
        expect(sim.efeitos('tocar')).toHaveLength(1);
    });

    it('o 2º conta como falha, mesmo com muito tempo entre eles (sem imagem boa no meio)', () => {
        for (const reabre of [2000, 9000, 12_000, 40_000]) {
            const sim = new Sim({ vivo: false });
            sim.abrir();
            sim.pos = 1800;
            let fim = false;
            for (let i = 0; i < 12 && !fim; i++) {
                sim.falha('media');
                if (sim.e.fase === 'erro') { fim = true; break; }
                if (sim.e.fase === 'esperando') sim.avancar(ESPERAS[sim.e.tentativa - 1]);
                sim.avancar(reabre);
                sim.meta();
                sim.avancar(500);
            }
            expect(sim.e.fase, `reabrindo em ${reabre} ms`).toBe('erro');
            // com 25 s ou mais de silêncio a carga é dada por perdida antes do erro de mídia seguinte
            expect(sim.e.falha).toBe(reabre >= SILENCIO_MS ? 'network' : 'media');
        }
    });

    it('15 s de imagem andando devolvem a recuperação silenciosa', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        sim.falha('media');
        sim.meta();
        sim.avancar(16_000, true);
        expect(sim.e.recuperou).toBe(false);
        sim.falha('media');
        expect(sim.e.tentativa).toBe(0);
        expect(sim.efeitos('recuperarMidia')).toHaveLength(1);
    });

    it('vídeo pausado pelo navegador por erro de decodificação (hls.js mudo): o vigia conta a falha', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        sim.pos = 600;
        sim.paused = true;
        sim.erro = true;
        sim.avancar(VIGIA_MS);
        expect(sim.efeitos('recuperarMidia')).toHaveLength(1);
    });
});

describe('a pausa da pessoa vence tudo', () => {
    it('pausar cancela o vigia; a recarga seguinte abre PAUSADA', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        sim.enviar({ tipo: 'pessoa_pausa', replayUrl: null });
        expect(sim.e.quer).toBe('pausar');
        expect(sim.e.timer).toBeNull();
        sim.pos = 900;
        sim.falha('network');
        sim.avancar(2000);
        sim.log = [];
        sim.meta();
        expect(sim.log.some(f => f.tipo === 'tocar')).toBe(false);
        expect(sim.log).toContainEqual({ tipo: 'buscar', pos: 900 });
        expect(sim.log).toContainEqual({ tipo: 'pausar' });
    });

    it('pausar durante a recarga (vídeo pausado pelo load) vale; tocar de novo volta a querer', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        sim.falha('network');
        sim.avancar(2000);
        sim.enviar({ tipo: 'pessoa_pausa', replayUrl: null });
        sim.meta();
        expect(sim.efeitos('tocar')).toHaveLength(0);
        sim.enviar({ tipo: 'pessoa_toca' });
        expect(sim.efeitos('tocar')).toHaveLength(1);
        expect(sim.e.timer?.tipo).toBe('vigia');
    });

    it('canal pausado que leva a recusa duas vezes: tela de erro, mas a outra variante NÃO entra sozinha', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        sim.enviar({ tipo: 'pessoa_pausa', replayUrl: null });
        sim.falha('notfound');
        sim.avancar(2000);
        sim.falha('notfound');
        expect(sim.e.fase).toBe('erro');
        expect(sim.efeitos('desistir')[0]).toMatchObject({ avisarPai: false });
    });

    it('pausado e a carga ficou aberta por 60 s: os tropeços anteriores não se acumulam até a tela de erro', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        sim.enviar({ tipo: 'pessoa_pausa', replayUrl: null });
        for (let i = 0; i < 10; i++) {
            sim.avancar(10 * 60_000);
            sim.falha('network');
            expect(sim.e.fase).toBe('esperando');
            expect(sim.e.tentativa).toBe(1);
            sim.avancar(2000);
            sim.meta();
        }
    });

    it('a tecla de play na tela de erro tenta de novo, na mesma posição', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        sim.pos = 4802;
        for (let i = 0; i < 4; i++) { sim.falha('network'); sim.avancar(ESPERAS[i]); sim.meta(); }
        sim.falha('network');
        expect(sim.e.fase).toBe('erro');
        expect(sim.e.posRetomar).toBe(4802);
        sim.enviar({ tipo: 'pessoa_toca' });
        expect(sim.e.fase).toBe('carregando');
        expect(sim.e.tentativa).toBe(0);
        sim.log = [];
        sim.meta();
        expect(sim.log).toContainEqual({ tipo: 'buscar', pos: 4802 });
    });
});

describe('replay da pausa (item 24)', () => {
    const REPLAY = 'r';
    function assistindoReplay() {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        sim.enviar({ tipo: 'pessoa_pausa', replayUrl: REPLAY });
        sim.abrir();
        sim.enviar({ tipo: 'pessoa_toca' });
        sim.tocando();
        return sim;
    }

    it('pausar ao vivo com arquivo entra no replay, que carrega e fica parado', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        sim.enviar({ tipo: 'pessoa_pausa', replayUrl: REPLAY });
        expect(sim.e.fonte).toBe('replay');
        expect(sim.e.replayUrl).toBe(REPLAY);
        expect(sim.efeitos('recarregar')).toHaveLength(1);
        sim.log = [];
        sim.abrir();
        expect(sim.log.some(f => f.tipo === 'tocar')).toBe(false);
    });

    it('replay recusado: volta ao canal pausado e com aviso; se a pessoa já pedira para tocar, volta tocando', () => {
        const pausado = new Sim({ vivo: true });
        pausado.abrir();
        pausado.enviar({ tipo: 'pessoa_pausa', replayUrl: REPLAY });
        pausado.falha('notfound');
        expect(pausado.e.fonte).toBe('principal');
        expect(pausado.e.aviso).toBe('sem-replay');
        expect(pausado.efeitos('desistir')).toHaveLength(0);

        const tocando = new Sim({ vivo: true });
        tocando.abrir();
        tocando.enviar({ tipo: 'pessoa_pausa', replayUrl: REPLAY });
        tocando.enviar({ tipo: 'pessoa_toca' });
        tocando.falha('forbidden');
        expect(tocando.e.fonte).toBe('principal');
        expect(tocando.e.aviso).toBeNull();
        tocando.log = [];
        tocando.meta();
        expect(tocando.log.some(f => f.tipo === 'tocar')).toBe(true);
    });

    it('replay já assistido e rede caída 5 vezes: fica no replay, na tela de erro, sem trocar de variante', () => {
        const sim = assistindoReplay();
        for (let i = 0; i < 4; i++) { sim.falha('network'); sim.avancar(ESPERAS[i]); }
        sim.falha('network');
        expect(sim.e.fase).toBe('erro');
        expect(sim.e.fonte).toBe('replay');
        expect(sim.efeitos('desistir')[0]).toMatchObject({ avisarPai: false });
    });

    it('replay nunca assistido que não carrega nas 4 tentativas volta ao canal, sem failover', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        sim.enviar({ tipo: 'pessoa_pausa', replayUrl: REPLAY });
        for (let i = 0; i < 4; i++) { sim.falha('network'); sim.avancar(ESPERAS[i]); }
        sim.falha('network');
        expect(sim.e.fonte).toBe('principal');
        expect(sim.e.fase).toBe('carregando');
        expect(sim.e.tentativa).toBe(0);
        expect(sim.efeitos('desistir')).toHaveLength(0);
    });

    it('VOLTAR AO VIVO descarta tudo do replay: o ciclo do canal começa em 1/4 e a posição do replay não vai junto', () => {
        const sim = assistindoReplay();
        sim.pos = 1800;
        for (let i = 0; i < 3; i++) { sim.falha('network'); sim.avancar(ESPERAS[i]); }
        sim.falha('network');
        expect(sim.e.tentativa).toBe(4);
        sim.enviar({ tipo: 'pessoa_ao_vivo' });
        expect(sim.e.fonte).toBe('principal');
        expect(sim.e.tentativa).toBe(0);
        expect(sim.e.posRetomar).toBeNull();
        expect(sim.e.viu.replay).toBe(0);
        sim.pos = 0;
        sim.abrir();
        sim.falha('network');
        expect(sim.e.tentativa).toBe(1);
        expect(sim.efeitos('desistir')).toHaveLength(0);
    });

    it('o timer do canal não recarrega o replay recém-aberto', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        sim.falha('network');
        sim.enviar({ tipo: 'pessoa_pausa', replayUrl: REPLAY });
        sim.abrir();
        sim.log = [];
        sim.avancar(20_000);
        expect(sim.log.some(f => f.tipo === 'recarregar')).toBe(false);
    });

    it('o fim do replay volta ao canal ao vivo; o fim do canal (ENDLIST) conta como travamento', () => {
        const sim = assistindoReplay();
        sim.enviar({ tipo: 'acabou' });
        expect(sim.e.fonte).toBe('principal');

        const canal = new Sim({ vivo: true });
        canal.abrir();
        canal.fim = true;
        canal.enviar({ tipo: 'acabou' });
        expect(canal.e.causa).toBe('stall');
        expect(canal.e.tentativa).toBe(1);

        const filme = new Sim({ vivo: false });
        filme.abrir();
        filme.fim = true;
        filme.enviar({ tipo: 'acabou' });
        expect(filme.e.tentativa).toBe(0);
    });
});

describe('o vigia: travamento e saúde', () => {
    it('imagem parada por ~16 s é travamento; chega à troca de variante sem laço', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        for (let ciclo = 0; ciclo < 5 && sim.e.fase !== 'erro'; ciclo++) {
            sim.avancar(30_000);
            if (sim.e.fase === 'esperando') { sim.avancar(ESPERAS[sim.e.tentativa - 1]); sim.abrir(); }
        }
        expect(sim.e.fase).toBe('erro');
        expect(sim.e.falha).toBe('stall');
    });

    it('canal congelado (lista parada) que toca 28 s de imagem repetida a cada carga NÃO é saudável', () => {
        const sim = new Sim({ vivo: true });
        sim.lista = 100;
        sim.abrir();
        sim.avancar(5000, true);
        sim.falha('stall');
        for (let ciclo = 0; ciclo < 8 && sim.e.fase !== 'erro'; ciclo++) {
            sim.avancar(ESPERAS[Math.min(sim.e.tentativa, 4) - 1]);
            sim.abrir();
            sim.avancar(28_000, true); // a lista continua em 100
            sim.paused = false;
            sim.falha('stall');
        }
        expect(sim.e.fase).toBe('erro');
        expect(sim.efeitos('desistir')[0]).toMatchObject({ avisarPai: true });
    });

    it('canal que cai e volta de verdade (lista anda e 15 s de imagem) zera o ciclo', () => {
        const sim = new Sim({ vivo: true });
        sim.lista = 100;
        sim.abrir();
        for (let i = 0; i < 10; i++) {
            sim.falha('network');
            sim.avancar(ESPERAS[0]);
            sim.abrir();
            sim.lista = (sim.lista ?? 0) + 5;
            sim.avancar(20_000, true);
            expect(sim.e.tentativa, `queda ${i + 1}`).toBe(0);
        }
        expect(sim.e.fase).toBe('aberta');
    });

    it('canal que toca poucos segundos e quebra, com a lista andando, chega à troca de variante', () => {
        for (const causa of ['stall', 'network', 'media'] as const) {
            for (const segundos of [1.5, 3, 5, 8, 12]) {
                const sim = new Sim({ vivo: true });
                sim.lista = 100;
                sim.abrir();
                for (let i = 0; i < 40 && sim.e.fase !== 'erro'; i++) {
                    sim.avancar(segundos * 1000, true);
                    sim.lista = (sim.lista ?? 0) + 2;
                    sim.paused = false;
                    sim.falha(causa);
                    if (sim.e.fase === 'esperando') { sim.avancar(ESPERAS[sim.e.tentativa - 1]); sim.abrir(); }
                    else if (sim.e.fase === 'carregando') { sim.avancar(500); sim.meta(); }
                }
                expect(sim.e.fase, `${causa} com ${segundos} s de imagem`).toBe('erro');
            }
        }
    });

    it('recuar 10 s de poucos em poucos segundos (procurando uma cena) não é travamento', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        sim.pos = 1800;
        for (let i = 0; i < 12; i++) {
            sim.avancar(4000, true);
            sim.pos -= 10;
        }
        expect(sim.e.fase).toBe('aberta');
        expect(sim.foi('recarregar')).toBe(false);
    });

    it('o 1º quadro pode demorar: o tick inicial da carga não conta como parado', () => {
        const sim = new Sim({ vivo: false });
        sim.meta();
        sim.paused = false;
        sim.avancar(VIGIA_MS * 3); // 12 s depois do loadedmetadata, sem quadro
        expect(sim.e.fase).toBe('aberta');
    });

    it('arquivo com byte chegando (conexão lenta) não é travamento antes de 60 s parado', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        for (let i = 0; i < 12; i++) {
            sim.avancar(4000);
            sim.enviar({ tipo: 'byte' });
        }
        expect(sim.e.fase).toBe('aberta');
        for (let i = 0; i < 12; i++) {
            sim.avancar(4000);
            sim.enviar({ tipo: 'byte' });
        }
        expect(sim.e.fase).not.toBe('aberta');
    });

    it('play() recusado pela TV (vídeo pausado, a pessoa quer tocar) não vira laço de recarga', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        sim.paused = true;
        sim.avancar(5 * 60_000);
        expect(sim.foi('recarregar')).toBe(false);
        expect(sim.e.fase).toBe('aberta');
    });
});

describe('tela apagada (standby), rede que volta e posição', () => {
    it('standby com o filme tocando solta a conexão, guarda a posição e a volta recarrega UMA vez, tocando', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        sim.pos = 1800;
        sim.oculta = true;
        sim.enviar({ tipo: 'tela', acesa: false });
        expect(sim.e.pendente).toBe(true);
        expect(sim.e.timer).toBeNull();
        expect(sim.efeitos('soltar')).toHaveLength(1);
        sim.avancar(10 * 60_000);
        sim.enviar({ tipo: 'rede_voltou' });
        expect(sim.foi('recarregar')).toBe(false);
        sim.oculta = false;
        sim.log = [];
        sim.enviar({ tipo: 'tela', acesa: true });
        expect(sim.log.filter(f => f.tipo === 'recarregar')).toHaveLength(1);
        sim.pos = 0;
        sim.log = [];
        sim.meta();
        expect(sim.log).toContainEqual({ tipo: 'buscar', pos: 1800 });
        expect(sim.log).toContainEqual({ tipo: 'tocar' });
    });

    it('standby com a tentativa agendada: o backoff não dispara com a tela apagada', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        sim.falha('network');
        sim.enviar({ tipo: 'tela', acesa: false });
        sim.log = [];
        sim.avancar(60_000);
        expect(sim.log).toEqual([]);
    });

    it('canal PAUSADO com a tela apagada e a rede caindo: não gasta tentativa, não arma timer, e ao acender recarrega do zero, ainda pausado', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        sim.enviar({ tipo: 'pessoa_pausa', replayUrl: null });
        sim.oculta = true;
        sim.enviar({ tipo: 'tela', acesa: false });
        expect(sim.e.fase).toBe('aberta');
        sim.falha('network', true);
        expect(sim.e.tentativa).toBe(0);
        expect(sim.e.timer).toBeNull();
        expect(sim.e.pendente).toBe(true);
        sim.avancar(5 * 60_000);
        expect(sim.foi('recarregar')).toBe(false);
        sim.oculta = false;
        sim.enviar({ tipo: 'tela', acesa: true });
        expect(sim.efeitos('recarregar')).toHaveLength(1);
        sim.log = [];
        sim.meta();
        expect(sim.log.some(f => f.tipo === 'tocar')).toBe(false);
    });

    it('filme que terminou não é recarregado e tocado de novo pela ida e volta do standby', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        sim.pos = 5404;
        sim.paused = true;
        sim.fim = true;
        sim.enviar({ tipo: 'tela', acesa: false });
        sim.enviar({ tipo: 'tela', acesa: true });
        expect(sim.foi('recarregar')).toBe(false);
        expect(sim.foi('soltar')).toBe(false);
    });

    it('rede que volta: recarrega do zero, uma vez só; na tela de erro também', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        sim.pos = 4800;
        sim.falha('network');
        sim.avancar(1000);
        sim.enviar({ tipo: 'rede_voltou' });
        expect(sim.efeitos('recarregar')).toHaveLength(1);
        expect(sim.e.tentativa).toBe(0);
        sim.meta();
        expect(sim.foi('buscar')).toBe(true);

        const x = new Sim({ vivo: false });
        x.abrir();
        for (let i = 0; i < 4; i++) { x.falha('network'); x.avancar(ESPERAS[i]); x.meta(); }
        x.falha('network');
        expect(x.e.fase).toBe('erro');
        x.enviar({ tipo: 'rede_voltou' });
        expect(x.e.fase).toBe('carregando');
        x.falha('network');
        expect(x.e.tentativa).toBe(1);
    });

    it('rede que volta com a carga inicial ainda sem falha, ou com o vídeo aberto, não mexe em nada', () => {
        const sim = new Sim({ vivo: false });
        const antes = sim.e;
        sim.enviar({ tipo: 'rede_voltou' });
        expect(sim.e).toBe(antes);
        sim.abrir();
        const aberto = sim.e;
        sim.enviar({ tipo: 'rede_voltou' });
        expect(sim.e).toBe(aberto);
    });

    it('a posição certa: volta ao começo e a rede cai (posição ~0), ou a pessoa pula durante a espera', () => {
        const a = new Sim({ vivo: false });
        a.abrir();
        a.pos = 1808;
        a.pos = 0;
        a.falha('network');
        expect(a.e.posRetomar).toBeNull();

        const b = new Sim({ vivo: false });
        b.abrir();
        b.pos = 1800;
        b.falha('network');
        b.pos = 2400; // pulou durante a espera
        b.avancar(2000);
        expect(b.e.posRetomar).toBe(2400);
    });

    it('falha que esgota o ciclo guarda a posição: o OK reabre onde parou', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        sim.pos = 4802;
        for (let i = 0; i < 4; i++) { sim.falha('network'); sim.avancar(ESPERAS[i]); sim.meta(); sim.pos = 4802; }
        sim.falha('network');
        expect(sim.e.fase).toBe('erro');
        expect(sim.e.posRetomar).toBe(4802);
        sim.enviar({ tipo: 'pessoa_tenta' });
        sim.pos = 0;
        sim.log = [];
        sim.meta();
        expect(sim.log).toContainEqual({ tipo: 'buscar', pos: 4802 });
    });

    it('duas falhas antes do meta preservam a posição', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        sim.pos = 900;
        sim.falha('network');
        sim.avancar(2000);
        sim.pos = 0;
        sim.falha('network');
        expect(sim.e.posRetomar).toBe(900);
    });
});

describe('erro genérico e troca de fonte', () => {
    it('código 1 do <video>: tela genérica, sem avisar o pai e sem reconexão', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        sim.enviar({ tipo: 'erro_generico' });
        expect(sim.e.falha).toBe('generico');
        expect(sim.efeitos('desistir')).toHaveLength(0);
        expect(sim.timer).toBeNull();
    });

    it('trocar de canal ou episódio zera tudo, inclusive o timer', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        sim.falha('network');
        sim.falha('network');
        sim.enviar({ tipo: 'fonte', vivo: true, autoPlay: true, src: 'b' });
        expect(sim.e).toEqual(estadoInicial({ vivo: true, autoPlay: true, src: 'b', t: sim.t }, sim.e.proxId - 2));
        expect(sim.ultimos).toHaveLength(1);
        expect(sim.ultimos[0].tipo).toBe('armar');
    });

    it('timer com id velho nunca age', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        sim.falha('network');
        const antes = sim.e;
        const r = sim.enviar({ tipo: 'timer', id: 1 });
        expect(r.estado).toBe(antes);
        expect(r.efeitos).toEqual([]);
    });
});

// ---------------------------------------------------------------------------
// Sorteio: sequências com semente fixa contra as invariantes
// ---------------------------------------------------------------------------

/** Gerador pequeno e determinístico (mulberry32). Sem biblioteca. */
function semente(a: number) {
    return () => {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const CAUSAS: Causa[] = ['network', 'notfound', 'forbidden', 'media', 'codec', 'fatal', 'stall'];

/** Confere, depois de CADA transição, o que nenhuma sequência pode violar. */
function conferir(antes: Estado, ev: Evento, r: Resultado, replayDe: Estado | null): string | null {
    const d = r.estado;
    const fx = r.efeitos;
    const tipos = fx.map(f => f.tipo);
    const ok = (cond: boolean, msg: string) => (cond ? null : `${msg} [${antes.fase}/${antes.quer} + ${ev.tipo} -> ${d.fase}/${d.quer}; fx=${tipos.join(',')}]`);
    const p = ev.tipo;
    const erros: (string | null)[] = [];

    // 1. pausa da pessoa
    if (antes.quer === 'pausar' && p !== 'fonte' && !['pessoa_toca', 'pessoa_tenta', 'pessoa_ao_vivo'].includes(p)) {
        erros.push(ok(d.quer === 'pausar', 'a pausa foi desfeita sem a pessoa'));
        erros.push(ok(!tipos.includes('tocar') && !tipos.includes('irAoVivo'), 'tocou com a pessoa pausada'));
        erros.push(ok(fx.every(f => f.tipo !== 'desistir' || !f.avisarPai), 'trocou de variante com a pessoa pausada'));
    }
    // 2. tocar só com intenção
    if (tipos.includes('tocar')) erros.push(ok(d.quer === 'tocar' && d.fase === 'aberta', 'tocar sem querer ou sem abrir'));
    // 3. quer só muda por pessoa
    if (antes.quer !== d.quer) erros.push(ok(p.startsWith('pessoa_') || p === 'fonte', 'quer mudou sem a pessoa'));
    // 4. um timer só
    const armas = fx.filter(f => f.tipo === 'armar');
    erros.push(ok(armas.length <= 1 && (armas.length === 0 || fx[0].tipo === 'armar'), 'mais de um armar ou armar fora do primeiro lugar'));
    if (d.fase === 'carregando') erros.push(ok(d.timer?.tipo === 'silencio' || (d.timer?.tipo === 'religar' && d.religou), 'carregando sem silêncio'));
    if (d.fase === 'esperando') erros.push(ok(d.timer?.tipo === 'espera' || (d.timer === null && d.pendente), 'esperando sem espera'));
    if (d.fase === 'erro') erros.push(ok(d.timer === null, 'timer na tela de erro'));
    if (d.fase === 'aberta') {
        erros.push(ok(d.timer === null || d.timer.tipo === 'vigia' || (d.timer.tipo === 'religar' && d.religou), 'timer errado com o vídeo aberto'));
        if (d.quer === 'tocar' && d.tela === 'acesa') erros.push(ok(d.timer !== null, 'tocando sem vigia'));
        if (d.quer === 'pausar') erros.push(ok(d.timer === null || d.timer.tipo === 'religar', 'vigia com a pessoa pausada'));
    }
    // 6. vídeo saudável não recebe recarga
    if (antes.fase === 'aberta' && ['rede_voltou', 'meta', 'tocando', 'byte', 'erro_generico'].includes(p)) {
        erros.push(ok(!tipos.includes('recarregar') && !tipos.includes('soltar'), 'recarregou um vídeo aberto'));
    }
    if (tipos.includes('recarregar')) erros.push(ok(d.fase === 'carregando' && d.tela === 'acesa', 'recarregou fora de carregando ou com a tela apagada'));
    if (tipos.includes('soltar')) erros.push(ok(d.pendente || d.fase === 'erro', 'soltou sem standby nem erro'));
    // 7. posição
    if (antes.posRetomar != null && d.posRetomar == null) {
        const sai = tipos.includes('buscar') || p === 'fonte' || p === 'pessoa_pulou' || antes.deAberta || p === 'pessoa_ao_vivo' || p === 'pessoa_pausa'
            || (antes.fonte === 'replay' && d.fonte === 'principal');
        erros.push(ok(sai, 'a posição a retomar sumiu'));
    }
    if (['falha', 'timer', 'tela', 'erro_generico'].includes(p) && antes.fase === 'aberta' && d.fase !== 'aberta'
        && !(antes.vivo && antes.fonte === 'principal') && ev.s.pos > 5 && d.fonte === antes.fonte) {
        erros.push(ok(d.posRetomar === ev.s.pos, 'a posição não foi guardada ao sair de aberta'));
    }
    if (d.fase === 'aberta') erros.push(ok(d.posRetomar === null, 'seek pendente com o vídeo aberto'));
    // 7b. a espera nascida com o vídeo aberto nunca busca (ele já está no lugar) e
    // sai levando a posição VIVA, não a da falha
    if (antes.fase === 'esperando' && antes.deAberta && tipos.includes('buscar')) erros.push(ok(false, 'buscou num vídeo que nunca foi recarregado'));
    if (antes.fase === 'esperando' && antes.deAberta && !d.deAberta && d.fase !== 'aberta' && ['rede_voltou', 'tela', 'timer'].includes(p)
        && !(antes.vivo && antes.fonte === 'principal')) {
        erros.push(ok(d.posRetomar === (ev.s.pos > POSICAO_MINIMA ? ev.s.pos : null), 'saiu da espera com a posição da falha, não a viva'));
    }
    // 7c. falha antes do manifesto (lista null) não apaga a lista conhecida: só o ciclo zerado a apaga
    if (antes.listaNaFalha != null && d.listaNaFalha == null) {
        erros.push(ok(d.tentativa <= 1 || p === 'fonte', 'a lista da falha anterior foi apagada')); // 0/1: o ciclo foi zerado antes
    }
    // 8. troca de fonte
    if (p === 'fonte') {
        erros.push(ok(JSON.stringify(d) === JSON.stringify(estadoInicial({ vivo: ev.vivo, autoPlay: ev.autoPlay, src: ev.src, oculta: ev.s.oculta, t: ev.s.t }, antes.proxId)), 'fonte não zerou tudo'));
        erros.push(ok(tipos.length <= 1 && (tipos.length === 0 || tipos[0] === 'armar'), 'fonte com efeito além do armar'));
    }
    // 9. desistir
    for (const f of fx) {
        if (f.tipo === 'desistir') {
            erros.push(ok(d.fase === 'erro' && d.falha != null, 'desistiu fora da tela de erro'));
            if (f.avisarPai) erros.push(ok(d.fonte === 'principal' && d.quer === 'tocar', 'avisou o pai fora do canal principal ou pausado'));
        }
    }
    // 10. forma
    erros.push(ok((d.replayUrl != null) === (d.fonte === 'replay'), 'replayUrl e fonte incoerentes'));
    erros.push(ok(d.fonte !== 'replay' || d.vivo, 'replay fora do ao vivo'));
    erros.push(ok(!d.pendente || d.tela === 'apagada', 'pendente com a tela acesa'));
    erros.push(ok(d.tentativa >= 0 && d.tentativa <= 4, 'tentativa fora de 0..4'));
    erros.push(ok(d.aviso == null || (d.fonte === 'principal' && d.quer === 'pausar'), 'aviso fora do canal pausado'));
    erros.push(ok((d.fase === 'erro') === (d.falha != null), 'erro e falha incoerentes'));
    erros.push(ok(!(d.vivo && d.fonte === 'principal') || d.posRetomar === null, 'posição guardada no canal ao vivo'));
    // 11. standby: tela apagada nunca tem timer
    if (d.tela === 'apagada') erros.push(ok(d.timer === null, 'timer com a tela apagada'));
    // contador: carregar, abrir e tocar nunca zeram
    if (d.tentativa < antes.tentativa) erros.push(ok(!['meta', 'tocando', 'byte', 'erro_generico'].includes(p), 'tentativa zerada por abrir/tocar/byte'));
    // 13. idempotência
    if (p === 'falha' && (antes.fase === 'esperando' || antes.fase === 'erro')) {
        erros.push(ok(r.estado === antes && fx.length === 0, 'falha repetida mexeu em esperando/erro'));
    }
    void replayDe;
    return erros.find(e => e !== null) ?? null;
}

describe('sorteio com semente fixa', () => {
    function evento(rnd: () => number, sim: Sim): SemS {
        const x = rnd() * 100;
        const pick = <T,>(l: T[]) => l[Math.floor(rnd() * l.length)];
        if (x < 9) return { tipo: 'meta' };
        if (x < 18) return { tipo: 'tocando' };
        if (x < 25) return { tipo: 'byte', trecho: rnd() < 0.5 };
        if (x < 42) return { tipo: 'falha', causa: pick(CAUSAS), hls: rnd() < 0.6 };
        if (x < 43) return { tipo: 'erro_generico' };
        if (x < 44.5) return { tipo: 'acabou' };
        if (x < 47) return { tipo: 'timer', id: Math.floor(rnd() * 40) }; // quase sempre velho
        if (x < 51) return { tipo: 'rede_voltou' };
        if (x < 57) return { tipo: 'tela', acesa: rnd() < 0.55 };
        if (x < 63) return { tipo: 'pessoa_toca' };
        if (x < 70) return { tipo: 'pessoa_pausa', replayUrl: rnd() < 0.6 ? 'replay' : null };
        if (x < 75) return { tipo: 'pessoa_tenta' };
        if (x < 77) return { tipo: 'pessoa_ao_vivo' };
        if (x < 79) return { tipo: 'pessoa_pulou', pos: Math.floor(rnd() * 3000) };
        if (x < 80) return { tipo: 'fonte', vivo: rnd() < 0.5, autoPlay: rnd() < 0.7, src: `s${Math.floor(rnd() * 3)}` };
        // o resto: o tempo passa (os timers vencem na ordem) e o vídeo se mexe
        void sim;
        return { tipo: 'byte' };
    }

    function rodar(seed: number, n: number): string | null {
        const rnd = semente(seed);
        const vivo = rnd() < 0.6;
        const sim = new Sim({ vivo, autoPlay: rnd() < 0.8 });
        let listaAtual = rnd() < 0.7 ? 100 : null;
        for (let i = 0; i < n; i++) {
            // o relógio anda (timers vencem em ordem) e o mundo muda um pouco
            const salto = rnd() < 0.5 ? rnd() * 2000 : rnd() * 30_000;
            const alvo = sim.t + salto;
            const andando = rnd() < 0.6;
            while (sim.timer && sim.timer.em <= alvo) {
                const { id, em } = sim.timer;
                sim.timer = null;
                if (andando && !sim.paused) sim.pos += (em - sim.t) / 1000;
                sim.t = em;
                const antes = sim.e;
                const r = sim.enviar({ tipo: 'timer', id });
                const falhou = conferir(antes, { tipo: 'timer', id, s: sim.s() }, r, null);
                if (falhou) return `semente ${seed}, passo ${i}: ${falhou}`;
            }
            if (andando && !sim.paused) sim.pos += (alvo - sim.t) / 1000;
            sim.t = alvo;
            if (rnd() < 0.3 && listaAtual != null) listaAtual += Math.floor(rnd() * 3);
            sim.lista = rnd() < 0.08 ? null : listaAtual; // falha antes do manifesto abrir
            sim.erro = rnd() < 0.03;
            sim.fim = rnd() < 0.02;
            sim.oculta = sim.e.tela === 'apagada';
            if (rnd() < 0.2) sim.paused = !sim.paused;
            if (rnd() < 0.05) sim.pos = rnd() * 3000;

            let ev = evento(rnd, sim);
            // Com a tela apagada não há mão no controle: a pessoa só age com a tela acesa
            if (sim.e.tela === 'apagada' && ev.tipo.startsWith('pessoa_')) ev = { tipo: 'byte' };
            if (ev.tipo === 'timer' && sim.timer && rnd() < 0.5) (ev as { id: number }).id = sim.timer.id; // as vezes o vigente
            if (ev.tipo === 'tela') sim.oculta = !ev.acesa;
            const antes = sim.e;
            const completo = { ...ev, s: sim.s() } as Evento;
            const r = sim.enviar(ev);
            const falhou = conferir(antes, completo, r, null);
            if (falhou) return `semente ${seed}, passo ${i}: ${falhou}`;
            // timer velho nunca age
            if (ev.tipo === 'timer' && antes.timer?.id !== ev.id && (r.estado !== antes || r.efeitos.length)) {
                return `semente ${seed}, passo ${i}: timer velho agiu`;
            }
        }
        return null;
    }

    it('milhares de sequências respeitam as invariantes, em poucos segundos', () => {
        const inicio = Date.now();
        let eventos = 0;
        for (let seed = 1; seed <= 1500; seed++) {
            const n = 200 + (seed * 37) % 800;
            eventos += n;
            const problema = rodar(seed, n);
            if (problema) throw new Error(problema);
        }
        expect(eventos).toBeGreaterThan(500_000);
        expect(Date.now() - inicio, 'o sorteio demorou demais').toBeLessThan(5000);
    });

    it('desistência em tempo limitado: sem saúde, sem a pessoa, sem rede e sem standby, sempre chega à tela de erro', () => {
        const LIMITE_MS = 1_500_000;
        for (let seed = 1; seed <= 400; seed++) {
            const rnd = semente(seed * 7919);
            const vivo = rnd() < 0.6;
            const sim = new Sim({ vivo, autoPlay: rnd() < 0.8 });
            // um prefixo qualquer põe o estado em qualquer fase (replay incluído)
            for (let i = 0; i < Math.floor(rnd() * 12); i++) {
                const ev = evento(rnd, sim);
                if (ev.tipo === 'tela' || ev.tipo === 'timer') continue;
                sim.avancar(rnd() * 5000);
                sim.enviar(ev);
            }
            if (sim.e.tela === 'apagada') { sim.oculta = false; sim.enviar({ tipo: 'tela', acesa: true }); }
            const inicio = sim.t;
            // O adversário: o que NÃO é prova de saúde. Imagem parada (pos fixo), falhas, bytes e aberturas.
            let passos = 0;
            while (sim.e.fase !== 'erro' && sim.t - inicio < LIMITE_MS && passos++ < 20000) {
                const sorte = rnd();
                // Aberto por muito tempo é saúde (pausado: 60 s): o adversário não espera tanto
                if (sim.e.fase === 'aberta' && sim.e.abertaT != null && sim.t - sim.e.abertaT >= 30_000) {
                    sim.enviar({ tipo: 'falha', causa: CAUSAS[Math.floor(rnd() * CAUSAS.length)], hls: rnd() < 0.5 });
                } else if (sorte < 0.25) sim.enviar({ tipo: 'meta' });
                else if (sorte < 0.35) sim.enviar({ tipo: 'tocando' });
                else if (sorte < 0.5) sim.enviar({ tipo: 'byte', trecho: rnd() < 0.5 });
                else if (sorte < 0.65) sim.enviar({ tipo: 'falha', causa: CAUSAS[Math.floor(rnd() * CAUSAS.length)], hls: rnd() < 0.5 });
                sim.paused = false;
                sim.avancar(500 + rnd() * 9000, false);
            }
            expect(sim.e.fase, `semente ${seed}: ainda ${sim.e.fase}/${sim.e.tentativa} depois de ${(sim.t - inicio) / 1000} s`).toBe('erro');
        }
    });
});


describe('ajustes da 5ª revisão (cada achado, uma sequência)', () => {
    const filmeComEsperaAberta = () => {
        const sim = new Sim({ vivo: false });
        sim.pos = 1820;
        sim.abrir();
        sim.falha('network', true); // religa
        sim.avancar(5000); // sem trecho: vira a tentativa 1/4, com o vídeo ainda aberto
        expect(sim.e.fase).toBe('esperando');
        expect(sim.e.deAberta).toBe(true);
        return sim;
    };

    it('a pessoa pula durante o aviso: rede que volta, tela que acende e vídeo que volta a tocar levam o ponto NOVO', () => {
        const a = filmeComEsperaAberta();
        a.pos = 1850;
        a.enviar({ tipo: 'rede_voltou' });
        expect(a.e.posRetomar).toBe(1850);

        const b = filmeComEsperaAberta();
        b.pos = 1850;
        b.oculta = true;
        b.enviar({ tipo: 'tela', acesa: false });
        expect(b.e.posRetomar).toBe(1850);

        const c = filmeComEsperaAberta();
        c.pos = 1850;
        c.log = [];
        c.tocando(); // o filme não parou: adota, sem voltar ao ponto antigo
        expect(c.e.fase).toBe('aberta');
        expect(c.log.some(f => f.tipo === 'buscar')).toBe(false);
    });

    it('filme travado: pular o trecho ruim e voltar a tocar não devolve ao trecho que travou', () => {
        const sim = new Sim({ vivo: false });
        sim.pos = 1820;
        sim.abrir();
        sim.avancar(17_000); // parado: o vigia conta o travamento (aos 16 s) e a espera de 2 s ainda não venceu
        expect(sim.e.tentativa).toBe(1);
        sim.pos = 1850;
        sim.log = [];
        sim.tocando();
        expect(sim.e.fase).toBe('aberta');
        expect(sim.log.some(f => f.tipo === 'buscar')).toBe(false);
    });

    it('canal congelado cujo 1º recarregar falha antes do manifesto não zera o contador depois', () => {
        const sim = new Sim({ vivo: true });
        sim.lista = 100;
        sim.abrir();
        sim.falha('network'); // 1/4, lista 100 guardada
        sim.avancar(2000);
        sim.lista = null; // a recarga recusada nem abriu o manifesto
        sim.falha('network'); // 2/4
        expect(sim.e.listaNaFalha).toBe(100);
        sim.avancar(4000);
        sim.lista = 100; // volta a abrir, mas a lista continua parada em 100
        sim.abrir();
        sim.avancar(SAUDE_MS + 2 * VIGIA_MS, true);
        expect(sim.e.tentativa).toBe(2);
    });

    it('a prova de saúde conta só a imagem que andou: 12,2 s não valem 15', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        sim.pos = 0.2;
        sim.avancar(VIGIA_MS);
        for (let i = 1; i <= 3; i++) { sim.pos = 0.2 + 4 * i; sim.avancar(VIGIA_MS); }
        expect(sim.e.vigia!.andandoMs).toBeCloseTo(200 + 3 * 4000, 0);
        expect(sim.e.vigia!.andandoMs).toBeLessThan(SAUDE_MS);
    });

    it('trecho lento que chega depois da espera agendada, com a imagem andando, cancela a recarga', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        sim.falha('network', true);
        sim.avancar(RELIGAR_MS); // sem trecho em 5 s: 1/4 agendado
        expect(sim.e.fase).toBe('esperando');
        sim.log = [];
        sim.enviar({ tipo: 'byte', trecho: true });
        expect(sim.e.fase).toBe('aberta');
        sim.avancar(3000, true);
        expect(sim.foi('recarregar')).toBe(false);
    });

    it('relógio corrigido para trás não estica o prazo de silêncio', () => {
        const sim = new Sim({ vivo: false });
        sim.t -= 3_600_000;
        const r = sim.enviar({ tipo: 'timer', id: sim.e.timer!.id });
        expect(r.efeitos).toContainEqual(expect.objectContaining({ tipo: 'armar', ms: SILENCIO_MS }));
    });

    it('pessoa_pulou: o ponto do pulo vence o da falha na carga e na espera, e nada muda no canal ao vivo', () => {
        const sim = new Sim({ vivo: false });
        sim.pos = 1000;
        sim.abrir();
        sim.falha('network');
        sim.avancar(2000); // recarregando, posição 1000 guardada
        expect(sim.e.fase).toBe('carregando');
        sim.enviar({ tipo: 'pessoa_pulou', pos: 1030 });
        expect(sim.e.posRetomar).toBe(1030);
        sim.pos = 0;
        sim.log = [];
        sim.meta();
        expect(sim.log).toContainEqual({ tipo: 'buscar', pos: 1030 });

        const canal = new Sim({ vivo: true });
        canal.enviar({ tipo: 'pessoa_pulou', pos: 1030 });
        expect(canal.e.posRetomar).toBeNull();
    });

    it('primeira carga: o OK repetido não conta como pausa; depois de uma falha, vale a intenção', () => {
        const sim = new Sim({ vivo: true });
        expect(primeiraCarga(sim.e)).toBe(true);
        expect(viewDe(sim.e).pelaIntencao).toBe(false);
        sim.falha('network');
        sim.avancar(2000);
        expect(primeiraCarga(sim.e)).toBe(false);
        expect(viewDe(sim.e).pelaIntencao).toBe(true);
    });

    it('fonte nova com a tela apagada: a vista manda o useHls não carregar até ela acender', () => {
        const oculto = estadoInicial({ vivo: true, autoPlay: true, src: 'a', oculta: true, t: 0 });
        expect(viewDe(oculto).parada).toBe(true);
        expect(viewDe(estadoInicial({ vivo: true, autoPlay: true, src: 'a', t: 0 })).parada).toBe(false);
    });
});

describe('ajustes da 6ª revisão (cada achado, uma sequência)', () => {
    it('canal saudável com falhas de rede a cada 14 s e trecho tardio nunca é derrubado', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        for (let i = 0; i < 40; i++) {
            sim.lista = i;
            sim.falha('network', true);
            sim.avancar(6000, true); // religar vence (5 s) e a espera 1/4 nasce com o vídeo aberto
            sim.lista = i + 0.5; // a lista andou
            sim.enviar({ tipo: 'byte', trecho: true }); // trecho tardio: adota, sem recarregar
            sim.avancar(8000, true);
            expect(sim.e.fase).toBe('aberta');
        }
        expect(sim.foi('recarregar')).toBe(false);
        expect(sim.foi('desistir')).toBe(false);
    });

    it('imagem parada há 12 s com bytes chegando: o religar leve não se repete, a falha conta (sem laço sem limite)', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        for (let i = 0; i < 14; i++) { sim.avancar(1000); sim.enviar({ tipo: 'byte', trecho: true }); } // imagem parada, trechos chegam
        expect(sim.e.fase).toBe('aberta');
        // falhas de rede com trecho no meio e a imagem sempre parada
        for (let i = 0; i < 40 && sim.e.tentativa === 0; i++) {
            sim.falha('network', true);
            sim.enviar({ tipo: 'byte', trecho: true });
            sim.avancar(500);
            sim.enviar({ tipo: 'byte', trecho: true });
        }
        expect(sim.e.tentativa).toBeGreaterThan(0);
    });

    it('relógio corrigido para trás com a imagem parada e falhas em sequência: a falha ainda conta (sem laço religar/trecho sem fim)', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        sim.avancar(2000);
        sim.t -= 3_600_000; // a TV acerta o relógio com o player aberto
        for (let i = 0; i < 60 && sim.e.tentativa === 0; i++) {
            sim.falha('network', true);
            sim.avancar(500);
            sim.enviar({ tipo: 'byte', trecho: true });
            sim.avancar(500);
        }
        expect(sim.e.tentativa, 'a imagem parada nunca foi medida e o laço não acabou').toBeGreaterThan(0);
    });

    it('relógio corrigido para trás: o silêncio vence em até 2 prazos, não no tamanho da correção', () => {
        const sim = new Sim({ vivo: false });
        sim.t -= 3_600_000;
        sim.enviar({ tipo: 'timer', id: sim.e.timer!.id }); // 1º vencimento depois da correção: rearma
        sim.avancar(2 * SILENCIO_MS);
        expect(sim.e.tentativa).toBe(1);
    });

    it('OK a mais depois de VOLTAR AO VIVO, do standby e de Tentar de novo não vira pausa', () => {
        // Tentar de novo (canal que já tocava, tela de erro)
        const a = new Sim({ vivo: true });
        a.abrir();
        for (let i = 0; i < 6 && a.e.fase !== 'erro'; i++) { a.falha('network'); a.avancar(20000); }
        expect(a.e.fase).toBe('erro');
        a.enviar({ tipo: 'pessoa_tenta' });
        expect(a.e.fase).toBe('carregando');
        expect(primeiraCarga(a.e)).toBe(true);
        expect(viewDe(a.e).pelaIntencao).toBe(false);
        // volta do standby
        const b = new Sim({ vivo: true });
        b.abrir();
        b.enviar({ tipo: 'tela', acesa: false });
        b.enviar({ tipo: 'tela', acesa: true });
        expect(b.e.fase).toBe('carregando');
        expect(primeiraCarga(b.e)).toBe(true);
        // VOLTAR AO VIVO descartando o replay
        const c = new Sim({ vivo: true });
        c.abrir();
        c.enviar({ tipo: 'pessoa_pausa', replayUrl: 'r' });
        c.enviar({ tipo: 'pessoa_ao_vivo' });
        expect(c.e.fonte).toBe('principal');
        expect(primeiraCarga(c.e)).toBe(true);
    });

    it('pessoa_pulou com a tela de erro no ar: o OK reabre no ponto novo', () => {
        const sim = new Sim({ vivo: false });
        sim.pos = 1802;
        sim.abrir();
        for (let i = 0; i < 6 && sim.e.fase !== 'erro'; i++) { sim.falha('network'); sim.avancar(20000); sim.meta(); }
        expect(sim.e.fase).toBe('erro');
        sim.enviar({ tipo: 'pessoa_pulou', pos: 1832 });
        expect(sim.e.posRetomar).toBe(1832);
    });

    it('canal saudável com a imagem sempre andando: falha a cada 10 s e trecho 6,5 s depois nunca o derruba', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        for (let i = 0; i < 40; i++) {
            sim.lista = i;
            sim.falha('network', true); // religar leve (5 s)
            sim.avancar(6500, true); // o religar vence, a espera 1/4 nasce com o vídeo aberto
            sim.lista = i + 0.5; // a lista andou
            sim.enviar({ tipo: 'byte', trecho: true }); // trecho tardio: adota
            sim.avancar(3500, true);
            expect(sim.e.fase).toBe('aberta');
        }
        expect(sim.foi('recarregar')).toBe(false);
        expect(sim.foi('desistir')).toBe(false);
    });

    it('a imagem anda 1,5 s depois do último tick e para: recusas a cada 3 s com trecho no meio contam falha', () => {
        const sim = new Sim({ vivo: false });
        sim.abrir();
        sim.avancar(VIGIA_MS, true); // tick com a imagem andando
        sim.avancar(1500, true); // anda mais um pouco sem tick e então congela
        sim.paused = false;
        for (let i = 0; i < 60 && sim.e.tentativa === 0; i++) {
            sim.falha('network', true);
            sim.enviar({ tipo: 'byte', trecho: true });
            sim.avancar(3000); // imagem parada
        }
        expect(sim.e.tentativa).toBeGreaterThan(0);
    });

    it('10 s de imagem, congela 6 s e 1 s de imagem depois do trecho tardio: a imagem andada antes da falha não vale como saúde', () => {
        const sim = new Sim({ vivo: true });
        sim.abrir();
        let desistiu = false;
        for (let i = 0; i < 12 && !desistiu; i++) {
            sim.avancar(10000, true); // imagem andando (menos que SAUDE_MS)
            sim.lista = i;
            sim.falha('network', true);
            sim.avancar(6000); // a imagem congela no religar (o buffer acabou)
            sim.lista = i + 0.5;
            sim.enviar({ tipo: 'byte', trecho: true }); // trecho tardio: adota
            sim.avancar(1000, true); // 1 s de imagem
            sim.avancar(1000);
            desistiu = sim.foi('desistir');
        }
        expect(sim.e.tentativa + (desistiu ? 99 : 0)).toBeGreaterThan(1);
    });

    it('carga que nunca abre, com recusa e trecho se alternando: um religar leve só, depois a falha conta e avisa', () => {
        const sim = new Sim({ vivo: true }); // nunca vem o loadedmetadata
        const inicio = sim.t;
        while (sim.e.tentativa === 0 && sim.t - inicio < 600_000) {
            sim.avancar(9000);
            sim.falha('network', true); // recusa a cada 10 s
            sim.avancar(1000);
            sim.enviar({ tipo: 'byte', trecho: true }); // e um trecho 1 s depois
        }
        expect(sim.t - inicio).toBeLessThanOrEqual(30_000);
    });
});
