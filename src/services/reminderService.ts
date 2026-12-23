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

function read(): Reminder[] {
    try {
        const raw = localStorage.getItem(KEY());
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? (parsed as Reminder[]).filter(r => r && r.id && r.startMs) : [];
    } catch {
        return [];
    }
}

/** Pelo safeStorage: com a quota cheia poda os caches antes de desistir. */
function write(list: Reminder[]): boolean {
    return writeJson(KEY(), list).ok;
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

function schedule(reminder: Reminder): void {
    clearTimer(reminder.id);
    const delay = reminder.startMs - LEAD_MS - Date.now();
    // setTimeout com delay > ~24.8 dias estoura o int32 e dispara na hora;
    // lembrete tão distante nem precisa de timer agora.
    if (delay > 2 ** 31 - 1) return;
    if (delay <= 0) {
        // Já passou da hora do aviso mas o programa ainda não começou
        if (reminder.startMs > Date.now()) fire(reminder);
        return;
    }
    timers.set(reminder.id, setTimeout(() => {
        timers.delete(reminder.id);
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
        const id = this.reminderId(streamId, startMs);
        return read().some(r => r.id === id);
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
    reset(): void {
        for (const timer of timers.values()) clearTimeout(timer);
        timers.clear();
        reminderService.init();
    },

    init(): void {
        const now = Date.now();
        const alive = read().filter(r => r.startMs > now - KEEP_AFTER_MS);
        write(alive);
        for (const reminder of alive) schedule(reminder);
    },

    subscribe(listener: Listener): () => void {
        listeners.push(listener);
        return () => {
            listeners = listeners.filter(l => l !== listener);
        };
    },
};
