// Lembretes de programa (backlog item 3): 🔔 num programa futuro → aviso na
// tela ~1 min antes com botão "Assistir agora". Timers vivem enquanto o app
// está aberto (sem Node/serviço na TV); o estado persiste em localStorage e
// é reidratado no boot, então lembrete perdido com o app fechado não some —
// só não dispara notificação.

import { scopedKey } from './profileScope';
import { writeJson } from './safeStorage';

// Lembretes seguem o perfil (item 54)
const KEY = () => scopedKey('neostream_reminders');
const LEAD_MS = 60 * 1000; // avisa 1 min antes
const KEEP_AFTER_MS = 10 * 60 * 1000; // guarda 10 min após o início (limpeza)
// Quanto o disparo pode vir fora da hora sem reagendar: o setTimeout atrasa um
// pouco, mas o relógio adiantado ou a TV acordando da espera passam disso
const TOLERANCIA_MS = 60 * 1000;

export interface Reminder {
    id: string; // `${streamId}|${startMs}`
    streamId: number;
    channelName: string;
    programTitle: string;
    /** epoch ms do início do programa (já com o offset de fuso aplicado) */
    startMs: number;
}

type Listener = (reminder: Reminder) => void;

let listeners: Listener[] = [];
const timers = new Map<string, ReturnType<typeof setTimeout>>();
// Ids cujo timer foi parado por suspender(): o reset(true) seguinte os trata como armados
const suspensos = new Set<string>();

// Ids em memória: o guia pergunta `has()` por bloco desenhado, a cada render e
// a cada tecla. O localStorage segue sendo a verdade; a chave do perfil vai
// junto pra troca de perfil não servir o Set do anterior.
let idsEm: { chave: string; ids: Set<string> } | null = null;

function read(): Reminder[] {
    try {
        const raw = localStorage.getItem(KEY());
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? (parsed as Reminder[]).filter(r => r && r.id && r.startMs) : [];
    } catch {
        return [];
    }
}

/**
 * Pelo safeStorage: com a quota cheia poda os caches antes de desistir.
 * O Set de ids em memória só acompanha o que de fato foi gravado: se a
 * gravação falhou ele é descartado e relido do disco, pra has() não dizer
 * que o lembrete existe.
 */
function write(list: Reminder[]): boolean {
    const ok = writeJson(KEY(), list).ok;
    idsEm = ok ? { chave: KEY(), ids: new Set(list.map(r => r.id)) } : null;
    return ok;
}

function fire(reminder: Reminder): void {
    for (const listener of listeners) {
        try {
            listener(reminder);
        } catch {
            // Um listener quebrado não pode derrubar os outros
        }
    }
}

function schedule(reminder: Reminder, avisarSeComecou = false): void {
    clearTimer(reminder.id);
    const delay = reminder.startMs - LEAD_MS - Date.now();
    // setTimeout com delay > ~24.8 dias estoura o int32 e dispara na hora;
    // lembrete tão distante nem precisa de timer agora.
    if (delay > 2 ** 31 - 1) return;
    if (delay <= 0) {
        // Já passou da hora do aviso mas o programa ainda não começou. Sai da
        // lista ao avisar, como o disparo do timer: o reset() ao voltar da
        // espera reagendaria tudo e avisaria de novo a cada volta
        // Voltando da espera, o que tinha timer armado e já começou há pouco
        // também avisa (o App diz "já começou"); sem isto o reset() matava o
        // timer vencido e o aviso sumia em silêncio
        const agora = Date.now();
        if (reminder.startMs > agora || (avisarSeComecou && reminder.startMs >= agora - KEEP_AFTER_MS)) {
            reminderService.remove(reminder.id);
            fire(reminder);
        }
        return;
    }
    timers.set(reminder.id, setTimeout(() => {
        timers.delete(reminder.id);
        // Não confia que o relógio andou como o timer prometeu: com a TV em
        // espera o JavaScript pausa e o disparo vem horas depois (ou o relógio
        // pula). Confere a hora de verdade antes de avisar.
        const falta = reminder.startMs - Date.now();
        if (falta > LEAD_MS + TOLERANCIA_MS) {
            schedule(reminder);
            return;
        }
        if (falta < -KEEP_AFTER_MS) {
            // Começou há tempo demais: avisar agora seria ruído
            reminderService.remove(reminder.id);
            return;
        }
        // Sai da lista ANTES de avisar: quem ouve o disparo (o painel ⏰ Meus
        // lembretes relê a lista nessa hora) tem de ver o estado já final
        reminderService.remove(reminder.id);
        fire(reminder);
    }, delay));
}

function clearTimer(id: string): void {
    const timer = timers.get(id);
    if (timer) {
        clearTimeout(timer);
        timers.delete(id);
    }
}

export type EstadoLembrete = 'criado' | 'removido' | 'cheio';

export const reminderService = {
    reminderId(streamId: number, startMs: number): string {
        return `${streamId}|${startMs}`;
    },

    list(): Reminder[] {
        return read();
    },

    /**
     * O que a tela ⏰ Meus lembretes mostra: do mais próximo ao mais distante,
     * sem o que já passou da janela de limpeza (o mesmo corte do init). O init
     * só poda no boot: o lembrete que já estava no ar ao ligar não tem timer
     * e, com o app aberto, passa da janela sem sair da lista guardada.
     */
    upcoming(): Reminder[] {
        const now = Date.now();
        return read()
            .filter(r => r.startMs > now - KEEP_AFTER_MS)
            .sort((a, b) => a.startMs - b.startMs);
    },

    /** O programa do lembrete já começou (no painel: selo NO AR, e o OK assiste em vez de cancelar). */
    isOnAir(reminder: Reminder, now: number = Date.now()): boolean {
        return reminder.startMs <= now;
    },

    has(streamId: number, startMs: number): boolean {
        const chave = KEY();
        if (!idsEm || idsEm.chave !== chave) idsEm = { chave, ids: new Set(read().map(r => r.id)) };
        return idsEm.ids.has(this.reminderId(streamId, startMs));
    },

    /**
     * Liga/desliga o lembrete. 'cheio' = não coube na memória nem depois da
     * poda do cache: nada foi guardado nem armado, e quem chama não pode dizer
     * que criou (nem que removeu).
     */
    toggle(input: Omit<Reminder, 'id'>): EstadoLembrete {
        const id = this.reminderId(input.streamId, input.startMs);
        const list = read();
        const index = list.findIndex(r => r.id === id);
        if (index >= 0) {
            list.splice(index, 1);
            write(list);
            clearTimer(id);
            return 'removido';
        }
        const reminder: Reminder = { ...input, id };
        list.push(reminder);
        // Não coube nem depois da poda: sem lembrete guardado, não diz que criou
        // (o aviso ficaria armado só até a TV desligar, e o OK de novo criaria outro)
        if (!write(list)) return 'cheio';
        schedule(reminder);
        return 'criado';
    },

    remove(id: string): void {
        write(read().filter(r => r.id !== id));
        clearTimer(id);
    },

    /** Reidrata os timers no boot e limpa os vencidos. */
    /**
     * Troca de perfil: mata os timers do perfil ANTERIOR e reidrata os do
     * perfil que acabou de entrar. Sem isto o aviso de um perfil disparava
     * dentro de outro — e os lembretes do novo perfil nunca eram agendados.
     */
    /**
     * Para os timers sem mexer na lista guardada (a escolha de perfil cobre a
     * tela: ninguém veria o aviso, que sairia da lista sem ser visto). O
     * reset() seguinte rearma e avisa os que venceram nesse meio-tempo.
     */
    suspender(): void {
        for (const id of timers.keys()) suspensos.add(id);
        for (const timer of timers.values()) clearTimeout(timer);
        timers.clear();
    },

    reset(avisarAtrasados = false): void {
        // Só quem tinha timer armado: o lembrete que já estava "no ar" ao ligar
        // a TV não tem timer e não pode reavisar a cada volta
        const armados = avisarAtrasados ? new Set([...timers.keys(), ...suspensos]) : undefined;
        suspensos.clear();
        for (const timer of timers.values()) clearTimeout(timer);
        timers.clear();
        reminderService.init(armados);
    },

    /** Sem provedor ativo (Sair): só desarma, não há lembrete a reidratar. */
    parar(): void {
        for (const timer of timers.values()) clearTimeout(timer);
        timers.clear();
    },

    init(armados?: Set<string>): void {
        const now = Date.now();
        const alive = read().filter(r => r.startMs > now - KEEP_AFTER_MS);
        write(alive);
        for (const reminder of alive) schedule(reminder, armados?.has(reminder.id));
    },

    subscribe(listener: Listener): () => void {
        listeners.push(listener);
        return () => {
            listeners = listeners.filter(l => l !== listener);
        };
    },
};
