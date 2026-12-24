// Login Page - Premium design with full TV navigation
// Tizen-compatible: no readOnly, no type=password (uses CSS masking)
import { useState, useRef, useEffect, useCallback } from 'react';
import type { KeyboardEvent } from 'react';
import { FaTv, FaServer, FaUser, FaLock, FaSignInAlt, FaStar, FaArrowLeft, FaGlobe } from 'react-icons/fa';
import { api, ErroDeLogin } from '../services/api';
import { storage } from '../services/storage';
import { playlistService } from '../services/playlistService';
import { useTVNavigation, teclaFechaCampo } from '../hooks/useTVNavigation';
import { useTranslation } from '../hooks/useTranslation';
import { metadadosDoIdioma, type Language, type TranslationKey } from '../i18n';
import { LanguageSelection } from './LanguageSelection';
import './Login.css';
import { accountService } from '../services/accountService';
import { foiRebaixadoParaHttp, normalizarUrlDoServidor } from '../services/api';

interface LoginProps {
    onLoginSuccess: () => void;
    /** Fluxo ➕ Adicionar playlist: não pré-preencher com a credencial ativa */
    startBlank?: boolean;
    /**
     * Voltar (botão, OK no foco 6 e tecla Voltar do controle). Quem abriu o
     * Login decide pra onde ele volta: Configurações no ➕ Adicionar playlist,
     * boas-vindas no primeiro uso. Antes era `window.location.reload()`: o
     * bundle inteiro subia de novo e o ➕ terminava na Home.
     */
    onBack: () => void;
}

// Navigation order: 0=url, 1=username, 2=password, 3=includeTV, 4=includeVOD, 5=lang, 6=back, 7=submit
const MAX_FOCUS = 7;

export function Login({ onLoginSuccess, onBack, startBlank = false }: LoginProps) {
    const { t } = useTranslation();
    const [url, setUrl] = useState('');
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [includeTV, setIncludeTV] = useState(true);
    const [includeVOD, setIncludeVOD] = useState(true);
    // Chave de tradução (não a frase): trocar o idioma pelo 🌐 com o erro na tela
    // tem de reescrevê-lo no idioma novo.
    const [error, setError] = useState<{ chave: TranslationKey; status?: number } | null>(null);
    const [loading, setLoading] = useState(false);
    const [focusedField, setFocusedField] = useState(0);
    const [editingField, setEditingField] = useState<number | null>(null);
    // 🌐 abre a escolha de idioma POR CIMA do formulário, sem sair do Login.
    // Antes o botão levava o App para a tela de idioma do primeiro uso, que
    // conclui no checkAuth do boot: o Login desmontava, o que foi digitado no
    // D-pad sumia e a pessoa caía na Welcome (ou, no ➕ Adicionar playlist, de
    // volta à playlist antiga). O Voltar de lá ainda era o pedido de SAÍDA do
    // app. Aqui o formulário continua montado (só escondido), e o evento
    // `neostream-lang-change` que a LanguageSelection dispara re-renderiza tudo
    // já traduzido.
    const [escolhendoIdioma, setEscolhendoIdioma] = useState(false);
    const abrirIdioma = useCallback(() => setEscolhendoIdioma(true), []);
    const fecharIdioma = useCallback(() => setEscolhendoIdioma(false), []);

    const urlRef = useRef<HTMLInputElement>(null);
    const usernameRef = useRef<HTMLInputElement>(null);
    const passwordRef = useRef<HTMLInputElement>(null);

    // Check for saved credentials on mount
    useEffect(() => {
        if (startBlank) return;
        const saved = storage.getCredentials();
        if (saved) {
            setUrl(saved.url || '');
            setUsername(saved.username || '');
            setPassword(saved.password || '');
        }
    }, [startBlank]);

    // Listen for focus/blur on inputs to track editing state reliably
    useEffect(() => {
        const inputs = [urlRef.current, usernameRef.current, passwordRef.current];

        const handleFocus = (e: FocusEvent) => {
            const target = e.target as HTMLInputElement;
            if (target === urlRef.current) setEditingField(0);
            else if (target === usernameRef.current) setEditingField(1);
            else if (target === passwordRef.current) setEditingField(2);
        };

        const handleBlur = () => {
            setEditingField(null);
        };

        inputs.forEach(input => {
            if (input) {
                input.addEventListener('focus', handleFocus);
                input.addEventListener('blur', handleBlur);
            }
        });

        return () => {
            inputs.forEach(input => {
                if (input) {
                    input.removeEventListener('focus', handleFocus);
                    input.removeEventListener('blur', handleBlur);
                }
            });
        };
    }, []);

    // Conferência em voo: o Voltar (e sair da tela) aborta por aqui. Sem isto a
    // resposta tardia gravava a conta desistida como ativa por baixo do app.
    const loginAbortRef = useRef<AbortController | null>(null);
    useEffect(() => () => loginAbortRef.current?.abort(), []);

    const handleLogin = useCallback(async () => {
        // O D-pad não passa pelo disabled dos botões: OK repetido em Entrar
        // disparava dois logins ao mesmo tempo
        if (loginAbortRef.current) return;
        if (!url || !username || !password) {
            setError({ chave: 'login_error_empty' });
            return;
        }

        const tentativa = new AbortController();
        loginAbortRef.current = tentativa;
        setLoading(true);
        setError(null);

        try {
            const auth = await api.authenticate(url, username, password, tentativa.signal);
            // Desistiu (Voltar) enquanto o provedor respondia: não grava nada
            if (tentativa.signal.aborted) return;
            // O app tenta HTTP quando o HTTPS falha (TV velha, CA antiga). Se
            // isso aconteceu, a senha passa a trafegar em texto claro na URL
            // de toda requisição — e o aviso precisa sobreviver ao Login, que
            // desmonta no instante seguinte. Fica guardado com a conta e
            // aparece em Configurações → Minha conta.
            accountService.save(auth, foiRebaixadoParaHttp(url, api.getBaseUrl()));
            localStorage.setItem('includeTV', includeTV.toString());
            localStorage.setItem('includeVOD', includeVOD.toString());
            // Guarda a URL LIMPA: o link m3u que o provedor manda carrega
            // usuário e senha na query, e era ele que voltava visível em
            // texto claro no campo Servidor na próxima abertura do Login
            const urlLimpa = normalizarUrlDoServidor(url);
            storage.saveCredentials({ url: urlLimpa, username, password });
            playlistService.registerFromLogin({ url: urlLimpa, username, password });
            onLoginSuccess();
        } catch (err: unknown) {
            // Cancelado por quem desistiu: não é falha de login
            if (tentativa.signal.aborted) return;
            const codigo = err instanceof ErroDeLogin ? err.codigo : null;
            if (codigo === 'cancelado') return;
            if (codigo === 'url') setError({ chave: 'login_error_invalid_url' });
            else if (codigo === 'credencial') setError({ chave: 'login_error_auth' });
            else if (codigo === 'recusado') setError({ chave: 'login_error_refused', status: (err as ErroDeLogin).status });
            else if (codigo === 'rede') setError({ chave: 'login_error_connection' });
            else if (codigo === 'tempo') setError({ chave: 'login_error_timeout' });
            else if (codigo === 'resposta') setError({ chave: 'login_error_response' });
            else setError({ chave: 'login_error_generic' });
        } finally {
            if (loginAbortRef.current === tentativa) loginAbortRef.current = null;
            if (!tentativa.signal.aborted) setLoading(false);
        }
    }, [includeTV, includeVOD, onLoginSuccess, password, url, username]);

    // Blur all inputs - used when closing keyboard
    const blurAllInputs = useCallback(() => {
        urlRef.current?.blur();
        usernameRef.current?.blur();
        passwordRef.current?.blur();
    }, []);

    const stopEditingInput = useCallback(() => {
        blurAllInputs();
        setEditingField(null);
        window.setTimeout(() => {
            const active = document.activeElement as HTMLElement | null;
            if (active?.tagName === 'INPUT') {
                active.blur();
            }
        }, 0);
    }, [blurAllInputs]);

    const handleInputKeyDown = useCallback((event: KeyboardEvent<HTMLInputElement>) => {
        if (teclaFechaCampo(event)) {
            event.preventDefault();
            event.stopPropagation();
            stopEditingInput();
        }
    }, [stopEditingInput]);

    // Voltar com o login em andamento desiste dele e fica no formulário; o
    // seguinte sai da tela. O mesmo vale para o botão e o OK no foco 6.
    const voltar = useCallback(() => {
        const emVoo = loginAbortRef.current;
        if (emVoo) {
            emVoo.abort();
            loginAbortRef.current = null;
            setLoading(false);
            return;
        }
        onBack();
    }, [onBack]);

    const handleEnter = useCallback(() => {
        // If editing an input, blur it (close keyboard)
        if (editingField !== null) {
            stopEditingInput();
            return;
        }

        // Handle action based on focused field
        switch (focusedField) {
            case 0: // URL input - start editing
                urlRef.current?.focus();
                break;
            case 1: // Username input
                usernameRef.current?.focus();
                break;
            case 2: // Password input
                passwordRef.current?.focus();
                break;
            case 3: // Include TV checkbox
                setIncludeTV(v => !v);
                break;
            case 4: // Include VOD checkbox
                setIncludeVOD(v => !v);
                break;
            case 5: // Language button
                abrirIdioma();
                break;
            case 6: // Back button
                voltar();
                break;
            case 7: // Submit button
                handleLogin();
                break;
        }
    }, [editingField, focusedField, stopEditingInput, abrirIdioma, handleLogin, voltar]);

    const handleBackAction = useCallback(() => {
        // If editing, just blur (close keyboard)
        if (editingField !== null) {
            stopEditingInput();
            return;
        }
        voltar();
    }, [editingField, stopEditingInput, voltar]);

    useTVNavigation({
        onNavigate: (direction) => {
            // Don't navigate if editing an input
            if (editingField !== null) return;

            if (direction === 'up') {
                setFocusedField(Math.max(0, focusedField - 1));
            }
            if (direction === 'down') {
                setFocusedField(Math.min(MAX_FOCUS, focusedField + 1));
            }
            if (direction === 'left' && focusedField >= 5) {
                setFocusedField(5);
            }
            if (direction === 'right' && focusedField >= 5) {
                setFocusedField(Math.min(MAX_FOCUS, focusedField + 1));
            }
        },
        onEnter: handleEnter,
        onBack: handleBackAction,
        // A tela de idioma tem D-pad próprio: sem isto o mesmo ↓ andava nos
        // dois e o Voltar dela também recarregava a página por baixo
        enabled: !escolhendoIdioma,
    });

    useEffect(() => {
        if (editingField !== null) return;
        urlRef.current?.blur();
        usernameRef.current?.blur();
        passwordRef.current?.blur();
    }, [editingField]);

    // Get current language label
    const currentLang = metadadosDoIdioma[storage.getSettings().language as Language]?.sigla ?? metadadosDoIdioma.pt.sigla;

    return (
        <>
        {/* Escondido (não desmontado) enquanto escolhe o idioma: os campos e
            os ouvintes de focus/blur dos inputs seguem vivos. `hidden` não
            serve — o display:flex da classe venceria o do navegador. */}
        <div className="login-container ns-surface" style={escolhendoIdioma ? { display: 'none' } : undefined}>
            {/* Animated Background */}
            <div className="login-bg ns-surface-decor">
                <div className="login-orb login-orb-1" />
                <div className="login-orb login-orb-2" />
                <div className="login-orb login-orb-3" />
                <div className="login-grid" />
            </div>

            {/* Content */}
            <div className="login-content">
                {/* Logo */}
                <div className="login-logo">
                    <div className="login-logo-bg">
                        <FaTv className="login-logo-icon" />
                    </div>
                    <h1 className="login-title">NeoStream</h1>
                    <div className="login-badge">
                        <FaStar size={12} />
                        <span style={{ marginLeft: '8px' }}>IPTV LOGIN</span>
                    </div>
                </div>

                {/* Formulário e dicas na coluna da direita: em 130% a tela já não
                    cabia na altura com logo e formulário empilhados */}
                <div className="login-main">
                <form onSubmit={(e) => { e.preventDefault(); blurAllInputs(); }} className="login-form">
                    {error && (
                        <div className="login-error">
                            <span>❌</span>
                            <span>{t(error.chave)}{error.status ? ` (HTTP ${error.status})` : ''}</span>
                        </div>
                    )}


                    {/* URL Input */}
                    <div className="login-field">
                        <label>{t('login_server')}</label>
                        <div
                            className={`login-input-wrap ${focusedField === 0 ? 'focused' : ''} ${editingField === 0 ? 'editing' : ''}`}
                            onClick={() => { setFocusedField(0); urlRef.current?.focus(); }}
                        >
                            <FaServer size={18} />
                            <input
                                ref={urlRef}
                                type="text"
                                value={url}
                                onChange={(e) => setUrl(e.target.value)}
                                placeholder="http://example.com:8080"
                                disabled={loading}
                                tabIndex={-1}
                                onKeyDown={handleInputKeyDown}
                                autoComplete="off"
                                autoCorrect="off"
                                spellCheck={false}
                            />
                            {focusedField === 0 && editingField !== 0 && (
                                <span className="login-input-hint">{t('login_hint_edit')}</span>
                            )}
                        </div>
                    </div>

                    {/* Username Input */}
                    <div className="login-field">
                        <label>{t('login_user')}</label>
                        <div
                            className={`login-input-wrap ${focusedField === 1 ? 'focused' : ''} ${editingField === 1 ? 'editing' : ''}`}
                            onClick={() => { setFocusedField(1); usernameRef.current?.focus(); }}
                        >
                            <FaUser size={18} />
                            <input
                                ref={usernameRef}
                                type="text"
                                value={username}
                                onChange={(e) => setUsername(e.target.value)}
                                disabled={loading}
                                tabIndex={-1}
                                onKeyDown={handleInputKeyDown}
                                autoComplete="off"
                                autoCorrect="off"
                                spellCheck={false}
                            />
                            {focusedField === 1 && editingField !== 1 && (
                                <span className="login-input-hint">{t('login_hint_edit')}</span>
                            )}
                        </div>
                    </div>

                    {/* Password Input - type="text" with CSS masking for Tizen compatibility */}
                    <div className="login-field">
                        <label>{t('login_password')}</label>
                        <div
                            className={`login-input-wrap ${focusedField === 2 ? 'focused' : ''} ${editingField === 2 ? 'editing' : ''}`}
                            onClick={() => { setFocusedField(2); passwordRef.current?.focus(); }}
                        >
                            <FaLock size={18} />
                            <input
                                ref={passwordRef}
                                type="text"
                                className="login-password-input"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                disabled={loading}
                                tabIndex={-1}
                                onKeyDown={handleInputKeyDown}
                                autoComplete="off"
                                autoCorrect="off"
                                spellCheck={false}
                            />
                            {focusedField === 2 && editingField !== 2 && (
                                <span className="login-input-hint">{t('login_hint_edit')}</span>
                            )}
                        </div>
                    </div>

                    {/* Checkboxes for TV and VOD */}
                    <div className="login-checkboxes">
                        <div
                            className={`login-checkbox ${focusedField === 3 ? 'focused' : ''}`}
                            onClick={() => setIncludeTV(!includeTV)}
                            tabIndex={-1}
                        >
                            <span className={`login-checkbox-mark ${includeTV ? 'checked' : ''}`}>
                                {includeTV && '✓'}
                            </span>
                            <span>{t('login_include_tv')}</span>
                        </div>

                        <div
                            className={`login-checkbox ${focusedField === 4 ? 'focused' : ''}`}
                            onClick={() => setIncludeVOD(!includeVOD)}
                            tabIndex={-1}
                        >
                            <span className={`login-checkbox-mark ${includeVOD ? 'checked' : ''}`}>
                                {includeVOD && '✓'}
                            </span>
                            <span>{t('login_include_vod')}</span>
                        </div>
                    </div>

                    {/* Buttons */}
                    <div className="login-buttons">
                        {/* Language Button */}
                        <button
                            type="button"
                            onClick={abrirIdioma}
                            className={`login-btn login-btn-lang ${focusedField === 5 ? 'focused' : ''}`}
                            disabled={loading}
                            tabIndex={-1}
                        >
                            <FaGlobe size={18} />
                            <span>{currentLang}</span>
                        </button>

                        <button
                            type="button"
                            onClick={voltar}
                            className={`login-btn login-btn-secondary ${focusedField === 6 ? 'focused' : ''}`}
                            tabIndex={-1}
                        >
                            <FaArrowLeft size={18} />
                            <span>{t('login_back')}</span>
                        </button>

                        <button
                            type="button"
                            onClick={handleLogin}
                            className={`login-btn login-btn-primary ${focusedField === 7 ? 'focused' : ''}`}
                            disabled={loading}
                            tabIndex={-1}
                        >
                            {loading ? (
                                <>
                                    <div className="login-spinner" />
                                    <span>{t('login_authenticating')}</span>
                                </>
                            ) : (
                                <>
                                    <FaSignInAlt size={18} />
                                    <span>{t('login_submit')}</span>
                                </>
                            )}
                        </button>
                    </div>
                </form>

                {/* Navigation hint for TV */}
                <div className="login-hint">
                    <span>{t('login_hint_nav')}</span>
                    <span>•</span>
                    <span>{t('login_hint_select')}</span>
                    <span>•</span>
                    <span>{t('login_hint_back')}</span>
                </div>
                </div>
            </div>
        </div>
        {/* Escolher conclui e Voltar desiste: os dois devolvem ao formulário.
            Aqui o Voltar NÃO é o pedido de saída do app, como no primeiro uso. */}
        {escolhendoIdioma && (
            <LanguageSelection onComplete={fecharIdioma} onRequestExit={fecharIdioma} />
        )}
        </>
    );
}
