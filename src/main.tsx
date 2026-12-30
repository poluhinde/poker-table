import { useTvLayout } from './TvLayout';
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { io, type Socket } from 'socket.io-client';
import { STAGES, type TableView, type Action, type Result, type Command } from '../shared/types';
import { InvitationDialog } from './InvitationDialog';
import { useSeatOrder } from './useSeatOrder';
import { DealerChip } from './DealerChip';
import { PresetCombo } from './PresetCombo';
import { BlindTimer, BlindControls } from './BlindTimer';
import { cardFace } from './cardFaces';
import { seatLayout, wideFocusSeatLayout } from './seatLayout';
import './style.css';
const isHost = location.pathname === '/host',
  storageKey = isHost ? 'poker.host' : 'poker.player';
if (isHost && location.hash.length > 1) {
  localStorage.setItem(storageKey, location.hash.slice(1));
  history.replaceState(null, '', location.pathname);
}
// Pasting another invitation into this tab can be a fragment-only navigation.
window.addEventListener('hashchange', () => {
  const newInvitation = !isHost && new URLSearchParams(location.hash.slice(1)).has('invite');
  const newHostKey = isHost && /^#[a-f0-9]{64}$/.test(location.hash);
  if (newInvitation || newHostKey) location.reload();
});
const initialInvitation = !isHost
  ? new URLSearchParams(location.hash.slice(1)).get('invite')
  : null;
if (initialInvitation !== null) history.replaceState(null, '', location.pathname + location.search);
let invitationRequest: Promise<{ token: string }> | null = null;
function redeemInvitation() {
  return fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      invitation: initialInvitation,
      token: localStorage.getItem(storageKey),
    }),
  }).then(async (response) => {
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? 'Не удалось войти по ссылке');
    return result as { token: string };
  });
}
const symbols: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
type PeekMode = 'slide' | 'off';
const peekLabels: Record<PeekMode, string> = { slide: 'Сдвигать рубашку', off: 'Выкл.' };
function PeekGesture({ value }: { value: string }) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [pressed, setPressed] = useState(false);
  const start = useRef<{ x: number; y: number; width: number; id: number } | null>(null);
  function close() {
    start.current = null;
    setPressed(false);
    setOffset({ x: 0, y: 0 });
  }
  useEffect(() => {
    window.addEventListener('blur', close);
    document.addEventListener('visibilitychange', close);
    return () => {
      window.removeEventListener('blur', close);
      document.removeEventListener('visibilitychange', close);
    };
  }, []);
  return <>
    {pressed && <span className="peek-outline" aria-hidden="true" />}
    {(offset.x !== 0 || offset.y !== 0) && <span className="peek-slice" aria-hidden="true">
      <img src={cardFace(value)} alt="" draggable={false} />
      <span className="card-back peek-cover" style={{ transform: 'translate(' + offset.x + 'px, ' + offset.y + 'px)' }}><span>♠</span></span>
    </span>}
    <span className="peek-corner" title="Потяните рубашку в любую сторону"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (!e.isPrimary || e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setPressed(true);
        start.current = { x: e.clientX, y: e.clientY, width: e.currentTarget.parentElement!.offsetWidth, id: e.pointerId };
      }}
      onPointerMove={(e) => {
        const drag = start.current;
        if (!drag || drag.id !== e.pointerId) return;
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        const travel = Math.hypot(dx, dy);
        const shift = Math.min(drag.width * 0.8, Math.max(0, travel - 3) * 0.55);
        const scale = travel ? shift / travel : 0;
        setOffset({ x: dx * scale, y: dy * scale });
      }}
      onPointerUp={close} onPointerCancel={close} onLostPointerCapture={close}
    />
  </>;
}
function Card({
  value,
  open = true,
  animate = false,
  index = 0,
  small = false,
  peek = 'off',
  boardSlot = false,
  winning = false,
}: {
  value?: string;
  open?: boolean;
  animate?: boolean;
  index?: number;
  small?: boolean;
  peek?: PeekMode;
  boardSlot?: boolean;
  winning?: boolean;
}) {
  const suit = value?.slice(-1) ?? 'S',
    rank = value?.slice(0, -1) ?? '';
  return (
    <div
      role="img"
      className={
        'card ' +
        (small ? 'small ' : '') +
        (animate ? 'motion ' : '') +
        (value && open ? 'revealed' : '') +
        (winning ? ' winning-card' : '')
      }
      style={{ '--i': index } as React.CSSProperties}
      aria-label={
        value && open
          ? rank + ' ' + symbols[suit]
          : boardSlot
            ? 'Пустое место для общей карты'
            : 'Закрытая карта'
      }
    >
      <div className="card-inner" aria-hidden="true">
        <div className={boardSlot ? 'card-back board-slot' : 'card-back'}>
          {!boardSlot && <span>♠</span>}
        </div>
        {value && open && (
          <div className="card-front">
            <img className="card-art" src={cardFace(value)} alt="" draggable={false} />
          </div>
        )}
      </div>
      {peek !== 'off' && value && !open && <PeekGesture value={value} />}
    </div>
  );
}
function cardsToLift(cards: string[] = [], combination: string[] = []): string[] {
  const selected = cards.filter((card) => combination.includes(card));
  return selected.length < cards.length ? selected : [];
}
function RebuyDots({ count }: { count: number }) {
  return (
    <>
      <span className="sr-only">Ребаев: {count}</span>
      {count > 0 && (
        <span className="rebuy-dots" title={`Ребаев: ${count}`} aria-hidden="true">
          {Array.from({ length: count }, (_, index) => (
            <i key={index} />
          ))}
        </span>
      )}
    </>
  );
}
function PhoneFullscreen() {
  const [active, setActive] = useState(!!document.fullscreenElement);
  const [error, setError] = useState(false);
  useEffect(() => {
    const sync = () => setActive(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  if (!document.fullscreenEnabled) return null;
  const label = active ? 'Выйти из полноэкранного режима' : 'Открыть на весь экран';
  return <div className="phone-fullscreen">
    <button type="button" className="secondary" aria-label={label} title={label} onClick={async () => {
      setError(false);
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch { setError(true); }
    }}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d={active ? 'M3 8h5V3m8 0v5h5M3 16h5v5m8 0v-5h5' : 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6'} />
      </svg>
    </button>
    {error && <small role="status">Браузер не смог переключить режим</small>}
  </div>;
}
function ScreenInfo() {
  const read = () => ({
    screen: window.screen.width + ' × ' + window.screen.height,
    viewport: window.innerWidth + ' × ' + window.innerHeight,
  });
  const [size, setSize] = useState(read);
  useEffect(() => {
    const update = () => setSize(read());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return <details className="screen-info" onToggle={(e) => { if (e.currentTarget.open) setSize(read()); }}>
    <summary>Экран</summary>
    <div><strong>Размеры в браузере</strong><br />
      Экран: {size.screen}<br />Окно: {size.viewport}<br />
      <small>Ширина × высота в CSS-пикселях</small>
    </div>
  </details>;
}
function App() {
  const [token, setToken] = useState(() =>
      initialInvitation !== null ? '' : (localStorage.getItem(storageKey) ?? ''),
    ),
    [table, setTable] = useState<TableView | null>(null),
    [connected, setConnected] = useState(false),
    [error, setError] = useState(''),
    [code, setCode] = useState(''),
    [name, setName] = useState(''),
    [busy, setBusy] = useState(false),
    [holding, setHolding] = useState(false),
    [motion, setMotion] = useState(false),
    [dealMotion, setDealMotion] = useState(false);
  const [autoJoin, setAutoJoin] = useState(initialInvitation !== null);
  const [invitation, setInvitation] = useState<{
    name: string;
    invitation: string;
    playerId: string;
    code?: string;
  } | null>(null);
  useEffect(() => {
    if (!autoJoin || initialInvitation === null) return;
    let active = true;
    // Share the request across StrictMode effect replay: no duplicate session creation.
    invitationRequest ??= redeemInvitation();
    invitationRequest
      .then((result) => {
        if (!active) return;
        localStorage.setItem(storageKey, result.token);
        setToken(result.token);
        setAutoJoin(false);
        setError('');
      })
      .catch((e) => {
        if (!active) return;
        setAutoJoin(false);
        setError(e instanceof Error ? e.message : 'Нет связи с сервером');
      });
    return () => {
      active = false;
    };
  }, [autoJoin]);
  const [confirm, setConfirm] = useState<{
    action: Action | 'showCards' | 'resetLayout';
    hand?: number;
    playerId?: string;
    playerPresetId?: string;
    blindPresetId?: string;
    title: string;
    description: string;
  } | null>(null);
  const [hostPort, setHostPort] = useState<number>();
  const [newGamePreset, setNewGamePreset] = useState('');
  const [playerPresetName, setPlayerPresetName] = useState('');
  const [playerPresetId, setPlayerPresetId] = useState('');
  const [rosterSaved, setRosterSaved] = useState(false);
  const [randomSeating, setRandomSeating] = useState(false);
  const [ctrlHeld, setCtrlHeld] = useState(false);
  useEffect(() => {
    const update = (event: KeyboardEvent) => setCtrlHeld(event.ctrlKey);
    const reset = () => setCtrlHeld(false);
    window.addEventListener('keydown', update);
    window.addEventListener('keyup', update);
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', reset);
    return () => {
      window.removeEventListener('keydown', update);
      window.removeEventListener('keyup', update);
      window.removeEventListener('blur', reset);
      document.removeEventListener('visibilitychange', reset);
    };
  }, []);
  const [hostShare, setHostShare] = useState(false);
  const [tableFocus, setTableFocus] = useState(false);
  const [riverResultReady, setRiverResultReady] = useState(false);
  useEffect(() => {
    setRiverResultReady(false);
    if (table?.stage !== 'river') return;
    // Fifth card: 280 ms stagger + 580 ms flip, then 500 ms to see the river.
    const timeout = window.setTimeout(() => setRiverResultReady(true), 1360);
    return () => window.clearTimeout(timeout);
  }, [table?.hand, table?.stage]);
  const [networkReady, setNetworkReady] = useState(false);
  const [addresses, setAddresses] = useState<{ url: string }[]>([]),
    [addressIndex, setAddressIndex] = useState(0);
  const socketRef = useRef<Socket | null>(null),
    prior = useRef<TableView | null>(null);
  useEffect(() => {
    const hide = () => setHolding(false);
    document.addEventListener('visibilitychange', hide);
    const events = ['blur', 'pointerup', 'pointercancel', 'keyup'] as const;
    events.forEach((e) => window.addEventListener(e, hide));
    return () => {
      document.removeEventListener('visibilitychange', hide);
      events.forEach((e) => window.removeEventListener(e, hide));
    };
  }, []);
  useEffect(() => {
    if (!token) return;
    const socket = io({
      auth: { role: isHost ? 'host' : 'player', token },
      reconnectionDelay: 700,
      reconnectionDelayMax: 3000,
    });
    socketRef.current = socket;
    const clear = () => {
      localStorage.removeItem(storageKey);
      setToken('');
      setTable(null);
      setHolding(false);
      setConnected(false);
      setError('Доступ завершён. Введите актуальный код или обратитесь к ведущему.');
    };
    socket.on('connect', () => {
      setConnected(true);
      setError('');
      if (isHost)
        fetch('/api/host-info', { headers: { Authorization: 'Bearer ' + token } })
          .then((r) => r.json())
          .then((v) => {
            if (v.addresses) setAddresses(v.addresses);
            if (v.hostPort) setHostPort(v.hostPort);
            setNetworkReady(true);
          })
          .catch(() => {
            setNetworkReady(true);
            setError('Не удалось получить адрес подключения');
          });
    });
    socket.on('state', (value: TableView) => {
      const previous = prior.current;
      setDealMotion(!!previous && value.hand !== previous.hand && value.stage === 'preflop');
      setMotion(!!previous && (value.hand !== previous.hand || value.stage !== previous.stage));
      if (!previous || value.hand !== previous.hand || value.stage === 'waiting') setHolding(false);
      prior.current = value;
      setTable(value);
    });
    socket.on('disconnect', () => {
      setConnected(false);
      setHolding(false);
      prior.current = null;
    });
    socket.on('connect_error', (e) => {
      setConnected(false);
      if (e.message === 'AUTH') {
        socket.disconnect();
        clear();
      }
    });
    socket.on('revoked', () => {
      socket.disconnect();
      clear();
    });
    return () => {
      socket.disconnect();
      socketRef.current = null;
      prior.current = null;
    };
  }, [token]);
  async function login(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Не удалось войти');
      localStorage.setItem(storageKey, result.token);
      setToken(result.token);
      setCode('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Нет связи с сервером');
    } finally {
      setBusy(false);
    }
  }
  function command(action: Action, extra: Partial<Command> = {}, done?: (ok: boolean) => void) {
    if (!table || !connected || busy) {
      done?.(false);
      return;
    }
    setBusy(true);
    setError('');
    socketRef
      .current!.timeout(6000)
      .emit(
        'command',
        { action, revision: table.revision, ...extra },
        (err: Error | null, result: Result) => {
          setBusy(false);
          done?.(!err && !!result?.ok);
          if (err) {
            setError('Ответ не получен. Проверьте состояние стола перед повтором.');
            return;
          }
          if (!result.ok) {
            setConfirm(null);
            setError(result.error ?? 'Не удалось выполнить действие');
            return;
          }
          setConfirm(null);
          if (action === 'blindPresetDelete' && newGamePreset === extra.blindPresetId) {
            setNewGamePreset('');
          }
          if (action === 'playerPresetDelete') {
            setPlayerPresetName('');
            setRosterSaved(false);
            if (playerPresetId === extra.playerPresetId) setPlayerPresetId('');
          }
          if (result.invitation) {
            setInvitation({
              name: result.name!,
              invitation: result.invitation,
              playerId: result.playerId!,
              code: result.code,
            });
            setName('');
          }
        },
      );
  }
  const seats = useSeatOrder(
    table,
    isHost && connected && !busy && table?.stage === 'waiting',
    (order, revision, done) => command('reorder', { order, revision }, done),
  );
  const [peekMode, setPeekMode] = useState<PeekMode>('slide');
  const [peekSettings, setPeekSettings] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);
  const gearRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!table?.selfId) return;
    const saved = localStorage.getItem('poker.peekMode') ?? localStorage.getItem('poker.peekMode.' + table.selfId);
    if (saved) {
      const mode = saved === 'off' ? 'off' : 'slide';
      setPeekMode(mode);
      localStorage.setItem('poker.peekMode', mode);
    }
  }, [table?.selfId]);
  useEffect(() => {
    if (!peekSettings) return;
    settingsRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    const outside = (e: PointerEvent) => {
      if (!settingsRef.current?.contains(e.target as Node)) setPeekSettings(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setPeekSettings(false); gearRef.current?.focus(); }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [peekSettings]);
  const peekMemoryKey = 'poker.viewedHand.' + (table?.selfId ?? '');
  const [viewedHand, setViewedHand] = useState('');
  function showFullHand() {
    if (!table || !connected || !table.cards?.length) return;
    const hand = String(table.hand);
    sessionStorage.setItem(peekMemoryKey, hand);
    setViewedHand(hand);
    setHolding(true);
  }
  useEffect(() => {
    if (!table?.selfId) return;
    if (table.stage === 'waiting') sessionStorage.removeItem(peekMemoryKey);
    setViewedHand(sessionStorage.getItem(peekMemoryKey) ?? '');
  }, [peekMemoryKey, table?.selfId, table?.stage]);
  const self = table?.players.find((p) => p.id === table.selfId),
    activeSeats = seats.players.filter((p) => !p.eliminated),
    activePlayers = table?.players.filter((p) => !p.eliminated) ?? [],
    visibleWinnerIds = riverResultReady && table?.stage === 'river' ? table.winnerIds : undefined,
    visibleWinningCards =
      riverResultReady && table?.stage === 'river' ? table.winningCards : undefined,
    raisedBoardCards = cardsToLift(table?.board, Object.values(visibleWinningCards ?? {}).flat()),
    raisedPlayerCards = Object.fromEntries(
      (table?.players ?? []).map((player) => [
        player.id,
        cardsToLift(player.shownCards, visibleWinningCards?.[player.id]),
      ]),
    ),
    winners = table?.players.filter((p) => visibleWinnerIds?.includes(p.id)) ?? [],
    winnerLabel = `${winners.length > 1 ? 'Победители' : 'Победитель'}: ${winners.map((p) => p.name).join(', ')}. Комбинация: ${table?.winningCombination ?? ''}.`,
    canAct = connected && !busy && !seats.dragging,
    stage = table?.stage ?? 'waiting';
  const tv = useTvLayout(isHost ? table?.players ?? [] : [], tableFocus && isHost, () => setConfirm({
    action: 'resetLayout',
    title: 'Сбросить раскладку?',
    description: 'Масштаб стола, размеры карт и позиции вернутся к автоматическим значениям для этого экрана.',
  }));
  const previewSeats = tv.editing ? [...seats.players] : [...activeSeats];
  if (tv.editing && !previewSeats.some(p => tv.slotFor(p.id) === tv.selected)) {
    previewSeats.push({ id: 'preview-slot', name: 'Место ' + (tv.selected + 1), seat: tv.selected + 1,
      online: false, inHand: false, eliminated: false, rebuys: 0 });
  }
  const dealerPosition = tv.manual && table?.dealerId ? tv.layout.slots[tv.slotFor(table.dealerId)] : undefined;
  const board = () => (
    <div className="board">
      {Array.from({ length: 5 }, (_, i) => (
        <Card
          key={(table?.hand ?? 0) + '-' + i}
          value={table?.board[i]}
          index={i}
          animate={motion}
          boardSlot
          winning={isHost && raisedBoardCards.includes(table?.board[i] ?? '')}
        />
      ))}
    </div>
  );
  const tableCaption = () => (
    <div
      className={winners.length ? 'table-caption winner-result' : 'table-caption'}
      aria-live="polite"
    >
      {winners.length
        ? winnerLabel
        : stage === 'waiting'
          ? 'Пусть вечер начнётся'
          : stage === 'river'
            ? 'Все карты на столе. Решение за вами.'
            : 'Общие карты открывает ведущий'}
    </div>
  );
  const delegated = !!table?.dealerControls && !!table.dealerId;
  const managesHand = isHost || (delegated && table?.selfId === table?.dealerId);
  useEffect(() => {
    if (!managesHand || stage === 'waiting')
      setConfirm((current) => current?.action === 'finish' ? null : current);
  }, [managesHand, stage]);
  const handControls = () => managesHand && (
    <div className="controls">
      <div className="control-buttons">
        {stage === 'waiting' ? (
          <button
            className="primary"
            disabled={!canAct || activePlayers.length < 2}
            onClick={() => command('deal')}
          >
            ♠ Раздать карты
          </button>
        ) : (
          <>
            {stage !== 'river' && (
              <button className="primary" disabled={!canAct} onClick={() => command('advance')}>
                {stage === 'preflop'
                  ? 'Открыть флоп'
                  : stage === 'flop'
                    ? 'Открыть тёрн'
                    : 'Открыть ривер'}{' '}
                →
              </button>
            )}
            <button
              className={stage === 'river' ? 'primary' : 'secondary'}
              disabled={!canAct}
              onClick={() =>
                setConfirm({
                  action: 'finish',
                  title: 'Завершить раздачу?',
                  description:
                    'Личные и общие карты исчезнут у всех игроков. Следующую раздачу вы запустите отдельно.',
                })
              }
            >
              Завершить раздачу
            </button>
          </>
        )}
      </div>
    </div>
  );
  return (
    <div
      className={
        'app ' +
        (isHost ? 'host-app' : 'player-app') +
        (isHost && table && tableFocus ? ' table-focus' : '')
      }
    >
      <PhoneFullscreen />
      {!isHost && !table && (
        <header className="topbar">
          <a className="brand" href="/">
            <span className="brand-mark">♠</span>
            <span>
              за столом<small>POKER COMPANION</small>
            </span>
          </a>
          <div className="header-right">
            <span className={'connection ' + (connected ? 'live' : '')}>
              <i />
              {connected ? 'На связи' : token ? 'Подключение…' : 'Локальный стол'}
            </span>
          </div>
        </header>
      )}
      {error && (
        <div className="message error" role="alert">
          {error}
          <button aria-label="Закрыть сообщение" onClick={() => setError('')}>
            ×
          </button>
        </div>
      )}
      {autoJoin ? (
        <main className="loading">
          <div className="spinner" />
          <h2>Входим по личной ссылке</h2>
          <p>Сейчас откроется ваше место за столом.</p>
        </main>
      ) : !token ? (
        <main className="login-layout">
          <section className="login-art">
            <div className="eyebrow">ЖИВЫЕ ЛЮДИ. НАСТОЯЩИЙ СТОЛ.</div>
            <h1>
              Карты — здесь.
              <br />
              <em>
                Всё остальное —<br />
                между вами.
              </em>
            </h1>
            <div className="hero-cards">
              <Card value="AS" />
              <Card value="KH" />
              <Card value="QC" />
            </div>
            <p>
              Без ставок и подсчёта очков.
              <br />
              Просто ваша колода на ваших устройствах.
            </p>
          </section>
          <section className="login-panel">
            <span className="eyebrow">{isHost ? 'ПАНЕЛЬ ВЕДУЩЕГО' : 'ВАШЕ МЕСТО ЗА СТОЛОМ'}</span>
            <h2>{isHost ? 'Откройте стол с ноутбука' : 'Присоединиться'}</h2>
            {isHost ? (
              <p>
                Запустите <strong>Start Poker.cmd</strong> в папке проекта. Он откроет панель с
                ключом ведущего.
              </p>
            ) : (
              <>
                <p>
                  Введите личный код от ведущего.
                  <br />
                  Ваши карты увидите только вы.
                </p>
                {initialInvitation !== null && (
                  <button
                    className="secondary wide"
                    onClick={() => {
                      invitationRequest = null;
                      setError('');
                      setAutoJoin(true);
                    }}
                  >
                    Повторить вход по ссылке
                  </button>
                )}
                <form onSubmit={login}>
                  <label htmlFor="code">Код игрока</label>
                  <input
                    id="code"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    placeholder="ABCDE-23456"
                    maxLength={24}
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                  />
                  <button className="primary wide" disabled={busy || !code.trim()}>
                    {busy ? 'Подключаемся…' : 'Занять место'}
                    <span>↗</span>
                  </button>
                </form>
                <div className="subtle-note">
                  Уже играли? Введите тот же код — текущая раздача сохранится.
                </div>
              </>
            )}
          </section>
        </main>
      ) : !table ? (
        <main className="loading">
          <div className="spinner" />
          <h2>Подключаемся к столу</h2>
          <p>Проверьте, что сервер работает и вы в одной Wi-Fi сети.</p>
        </main>
      ) : isHost ? (
        <main className="host-layout">
          <section className="game-panel">
            <div className="section-heading">
              <div>
                <div className="eyebrow">ТЕХАССКИЙ ХОЛДЕМ · ДО 10 ИГРОКОВ</div>
                <h1>Ваш вечер. Ваш стол.</h1>
              </div>
              <div className="table-view-actions">
                {tv.editing ? tv.editor : (<>
                {tableFocus && tv.toolbar}
                <ScreenInfo />
                <span className="hand-badge">
                  Раздача <b>{String(table.hand).padStart(2, '0')}</b>
                </span>
                <button
                  className="secondary table-view-toggle"
                  aria-pressed={tableFocus}
                  onClick={() => setTableFocus((value) => !value)}
                >
                  {tableFocus ? '↙ Полный вид' : '⛶ Только стол'}
                </button>
                </>)}
              </div>
            </div>
            <div
              ref={tv.tableRef} {...tv.pointer}
              className={'poker-table ' + (tv.manual ? 'tv-manual ' : '') + (tv.editing ? 'tv-editing' : dealMotion ? 'animate-deal' : '')}
              style={
                {
                  ...(tv.manual ? { width: tv.layout.width + '%', marginInline: 'auto' } : {}),
                  '--seat-bottom-gap':
                    (Math.max(
                      0,
                      ...activeSeats.map((_, i) => seatLayout(i, activeSeats.length, tableFocus).y),
                    ) -
                      100) /
                      1.45 +
                    '%',
                } as React.CSSProperties
              }
            >
              <div className="felt-ring" />
              <BlindTimer table={table} connected={connected} canAct={canAct} send={command} />
              <DealerChip
                position={dealerPosition}
                players={activeSeats}
                dealerId={table.dealerId}
                pending={table.dealerPending}
                onMove={
                  !tv.editing && canAct && activeSeats.length > 1
                    ? (playerId) => command('setDealer', { playerId })
                    : undefined
                }
              />
              <div className="table-center">
                <div className="table-wordmark">
                  ЗА СТОЛОМ <span>♠</span>
                </div>
                <div className="stage-pill">{STAGES[stage]}</div>
                {board()}
                {(!tableFocus || (stage === 'river' && winners.length > 0)) && tableCaption()}
              </div>
              {previewSeats.map((p, i) => {
                const slot = p.id === 'preview-slot' ? tv.selected : tv.slotFor(p.id);
                const custom = tv.manual ? tv.layout.slots[slot] : undefined;
                const preview = tv.editing && slot === tv.selected;
                const shown = tv.editing ? (tv.part === 'open' ? tv.hands[slot] : undefined) : p.shownCards;
                const seat = custom ?? seatLayout(i, previewSeats.length, tableFocus);
                const wideSeat = custom ?? wideFocusSeatLayout(i, previewSeats.length);
                return (
                  <div
                    key={p.id}
                    data-dealer-seat={p.id}
                    data-layout-slot={slot} data-selected={preview || undefined}
                    className={
                      'seat ' +
                      (!p.online ? 'offline' : '') +
                      ((tv.editing || p.inHand) ? ' active-seat' : ' inactive-seat') +
                      (!tv.editing && visibleWinnerIds?.includes(p.id)
                        ? ' winning-seat'
                        : !tv.editing && p.shownCards && winners.length
                          ? ' losing-hand'
                          : '')
                    }
                    style={
                      {
                        ...(custom ? { '--tv-card-width': (shown?.length ? tv.layout.open : tv.layout.closed) + 'cqw',
                          '--tv-dx': ((shown?.length ? custom.openX : custom.cardX)-custom.x) + 'cqw',
                          '--tv-dy': ((shown?.length ? custom.openY : custom.cardY)-custom.y) + 'cqh' } : {}),
                        '--seat-x': seat.x + '%',
                        '--seat-y': seat.y + '%',
                        '--wide-seat-x': wideSeat.x + '%',
                        '--wide-seat-y': wideSeat.y + '%',
                        '--wide-card-x': wideSeat.cardX - wideSeat.x + 'cqw',
                        '--wide-card-y': (wideSeat.cardY - wideSeat.y) / 1.45 + 'cqw',
                        '--dx': 50 - seat.x + 'cqw',
                        '--dy': (50 - seat.y) * 0.6 + 'cqw',
                        '--delay': i * 90 + 'ms',
                        '--card-x': seat.cardX - seat.x + 'cqw',
                        '--card-y': (seat.cardY - seat.y) / 1.45 + 'cqw',
                      } as React.CSSProperties
                    }
                  >
                    {(p.inHand || tv.editing) && (
                      <div
                        className={'seat-cards' + (shown?.length ? ' revealed-hand' : '')}
                        key={table.hand}
                      >
                        <Card
                          small
                          value={shown?.[0]}
                          winning={!tv.editing && raisedPlayerCards[p.id]?.includes(p.shownCards?.[0] ?? '')}
                        />
                        <Card
                          small
                          value={shown?.[1]}
                          winning={!tv.editing && raisedPlayerCards[p.id]?.includes(p.shownCards?.[1] ?? '')}
                        />
                      </div>
                    )}
                    <div className="seat-avatar">{p.name.slice(0, 1).toUpperCase()}</div>
                    <div className="seat-name" title={p.name}>
                      {p.name}
                    </div>
                    <RebuyDots count={p.rebuys} />
                  </div>
                );
              })}
              {!tv.editing && activeSeats.length === 0 && (
                <div className="empty-seat">
                  <span>＋</span>
                  {table.players.length
                    ? 'Все игроки выбыли'
                    : tableFocus
                      ? 'Добавьте игроков в полном виде'
                      : 'Добавьте игроков справа'}
                </div>
              )}
              {tableFocus && !tv.editing && handControls()}
            </div>
            {!tableFocus && handControls()}
            <div className="footnote">
              <span>◈ Личные карты видны всем после открытия игроком</span>
              <span>
                {table.dealerId
                  ? (table.dealerPending ? 'Следующий дилер: ' : 'Дилер: ') +
                    table.players.find((p) => p.id === table.dealerId)?.name
                  : 'Первый дилер выбирается случайно'}
              </span>
            </div>
          </section>
          <aside className="sidebar">

            <div className="join-panel">
              <button
                className="role-tag host-share-button"
                onClick={() => setHostShare(true)}
                title="QR-код и ссылка для входа ведущего с другого устройства"
                aria-haspopup="dialog"
              >
                ВЕДУЩИЙ <span aria-hidden="true">↗</span>
              </button>
            </div>
            <section className="players-panel">
              <div className="players-heading">
                <h2>Игроки</h2>
                <span>{table.players.length} / 10</span>
              </div>
              <p id="seat-help" className="tiny seat-help">
                {stage === 'waiting'
                  ? 'Потяните за ⠿ — места на столе изменятся сразу.'
                  : 'Перестановка мест доступна между раздачами.'}
              </p>
              <ol
                className={'player-list ' + (seats.dragging ? 'reordering' : '')}
                ref={seats.listRef}
                {...seats.listEvents}
                aria-label="Порядок посадки игроков"
              >
                {seats.players.map((p) => (
                  <li
                    key={p.id}
                    data-seat-row={p.id}
                    className={
                      (seats.dragging === p.id ? 'dragged-player ' : '') +
                      (p.eliminated ? 'eliminated-player' : '')
                    }
                  >
                    <button
                      className={'seat-handle' + (p.online ? ' connected' : '')}
                      type="button"
                      disabled={
                        !connected || busy || stage !== 'waiting' || table.players.length < 2
                      }
                      aria-label={
                        'Переместить ' +
                        p.name +
                        (p.eliminated
                          ? ', выбыл из турнира'
                          : p.online
                            ? ', подключён'
                            : ', не подключён')
                      }
                      aria-describedby="seat-help"
                      title="Перетащить; с клавиатуры — стрелки вверх/вниз"
                      onPointerDown={(e) => seats.startDrag(e, p.id)}
                      onKeyDown={(e) => seats.keyboardMove(e, p.id)}
                    >
                      <span className="seat-handle-dots" aria-hidden="true">
                        {Array.from({ length: 6 }, (_, index) => (
                          <i key={index} />
                        ))}
                      </span>
                    </button>
                    <div>
                      <strong title={p.name}>
                        {p.name}
                        {table.dealerId === p.id && (
                          <span
                            className="dealer-tag"
                            title={table.dealerPending ? 'Следующий дилер' : 'Дилер'}
                          >
                            D
                          </span>
                        )}
                      </strong>
                      <RebuyDots count={p.rebuys} />
                    </div>
                    <button
                      className="icon-button"
                      title="QR-код и ссылка игрока"
                      aria-label={'QR и ссылка для ' + p.name}
                      disabled={!canAct}
                      onClick={() => command('invite', { playerId: p.id })}
                    >
                      QR
                    </button>
                    <button
                      className="icon-button"
                      title="Добавить ребай · Ctrl + клик — убрать"
                      aria-label={(ctrlHeld ? 'Убрать ребай: ' : 'Добавить ребай: ') + p.name}
                      disabled={!canAct || (ctrlHeld && p.rebuys === 0)}
                      onPointerEnter={(event) => setCtrlHeld(event.ctrlKey)}
                      onClick={(event) => {
                        if (event.ctrlKey && p.rebuys === 0) return;
                        command(event.ctrlKey ? 'rebuyRemove' : 'rebuy', { playerId: p.id });
                      }}
                    >
                      {ctrlHeld ? '−R' : '+R'}
                    </button>
                    <button
                      className="icon-button"
                      title="Отметить как выбывшего из турнира"
                      aria-label={'Отметить как выбывшего: ' + p.name}
                      disabled={!canAct || p.eliminated}
                      onClick={() =>
                        setConfirm({
                          action: 'eliminate',
                          playerId: p.id,
                          title: `${p.name} выбыл из турнира?`,
                          description:
                            'Игрок останется в списке и вернётся за стол при начале новой игры.',
                        })
                      }
                    >
                      ↗
                    </button>
                    <button
                      className="icon-button"
                      aria-label={'Удалить ' + p.name}
                      disabled={!canAct || stage !== 'waiting'}
                      onClick={() =>
                        setConfirm({
                          action: 'remove',
                          playerId: p.id,
                          title: 'Удалить ' + p.name + '?',
                          description: 'Игрок потеряет доступ к столу.',
                        })
                      }
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ol>
              <div className="sr-only" role="status" aria-live="polite">
                {seats.announcement}
              </div>
              {!table.players.length && (
                <p className="empty-list">Пока никого. Первое место свободно.</p>
              )}
              <form
                className="add-player"
                onSubmit={(e) => {
                  e.preventDefault();
                  command('add', { name });
                }}
              >
                <label className="sr-only" htmlFor="name">
                  Имя игрока
                </label>
                <input
                  id="name"
                  placeholder="Имя игрока"
                  maxLength={24}
                  value={name}
                  disabled={stage !== 'waiting' || table.players.length >= 10}
                  onChange={(e) => setName(e.target.value)}
                />
                <button
                  className="add-button"
                  aria-label="Добавить игрока"
                  disabled={
                    !canAct || !name.trim() || stage !== 'waiting' || table.players.length >= 10
                  }
                >
                  ＋
                </button>
              </form>
              <p className="tiny">
                {stage !== 'waiting'
                  ? 'Состав можно менять между раздачами.'
                  : 'Порядок сохраняется после отпускания. На клавиатуре — стрелки ↑ и ↓.'}
              </p>
            </section>
            <section className="players-panel">
              <details className="player-presets">
                <summary className="eyebrow">СОСТАВЫ ИГРОКОВ</summary>
                <form
                  className="new-game-presets"
                  onSubmit={(event) => {
                    event.preventDefault();
                    command('playerPresetSave', { name: playerPresetName }, (ok) =>
                      setRosterSaved(ok),
                    );
                  }}
                >
                  <PresetCombo
                    presets={table.playerPresets ?? []}
                    value={playerPresetName}
                    disabled={!canAct}
                    onChange={(name) => {
                      setPlayerPresetName(name);
                      setRosterSaved(false);
                    }}
                    onDelete={(preset) =>
                      setConfirm({
                        action: 'playerPresetDelete',
                        playerPresetId: preset.id,
                        title: `Удалить состав «${preset.name}»?`,
                        description: 'Сохранённый состав будет удалён из списка.',
                      })
                    }
                  />
                  <button
                    className="secondary"
                    disabled={!canAct || !table.players.length || !playerPresetName.trim()}
                  >
                    Сохранить текущий состав
                  </button>
                  <p className="tiny">
                    Сохраняются имена и порядок всех игроков. Повторное сохранение с тем же
                    названием обновляет состав.
                  </p>
                  {rosterSaved && (
                    <p className="tiny" role="status">
                      Состав сохранён
                    </p>
                  )}
                </form>
              </details>
            </section>
            <BlindControls
              table={table}
              connected={connected}
              canAct={canAct}
              send={command}
              onDeletePreset={(preset) =>
                setConfirm({
                  action: 'blindPresetDelete',
                  blindPresetId: preset.id,
                  title: `Удалить набор «${preset.name}»?`,
                  description: 'Сохранённый набор блайндов будет удалён из списка.',
                })
              }
            />
            <div className="table-actions" aria-label="Управление игрой">
              <button
                className="secondary"
                disabled={!canAct}
                onClick={() =>
                  setConfirm({
                    action: 'newGame',
                    title: 'Начать новую игру?',
                    description:
                      'Карты и счётчик раздач будут сброшены. Таймер остановится на первом уровне блайндов. Игроки, настройки и QR-ссылки сохранятся. Первый дилер выбирается случайно.',
                  })
                }
              >
                Новая игра
              </button>
              <button
                className="secondary"
                disabled={!canAct}
                onClick={() =>
                  setConfirm({
                    action: 'newTable',
                    title: 'Новый стол',
                    description:
                      'Начнётся новый стол с выбранным составом. Карты, раздачи, ребаи и таймер будут сброшены. Игрокам понадобятся новые QR-ссылки.',
                  })
                }
              >
                Новый стол
              </button>
            </div>
          </aside>
        </main>
      ) : (
        <main className="player-layout">
          <section className="personal-hand">

            {self?.folded && <p>Вы сбросили карты</p>}
            <button
              type="button"
              className={
                'hand-cards ' + (dealMotion ? 'deal-in' : '') + (self?.folded ? ' folded-hand' : '')
              }
              key={table.hand}
              aria-label="Удерживайте карты, чтобы посмотреть"
              aria-pressed={holding}
              disabled={!connected || !table.cards?.length}
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={(e) => {
                if (e.button !== 0 || !e.isPrimary) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                showFullHand();
              }}
              onPointerUp={() => setHolding(false)}
              onPointerCancel={() => setHolding(false)}
              onLostPointerCapture={() => setHolding(false)}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  showFullHand();
                }
              }}
              onKeyUp={() => setHolding(false)}
              onBlur={() => setHolding(false)}
            >
              {[0, 1].map((i) => (
                <Card
                  key={i}
                  value={table.cards?.[i]}
                  peek={connected && self?.inHand && viewedHand !== String(table.hand) ? peekMode : 'off'}
                  open={!!self?.shownCards || (holding && connected)}
                  animate
                  index={i}
                />
              ))}
            </button>
            {!table.cards?.length && !self?.folded && (
              <h2>{self?.eliminated ? 'Вы выбыли из турнира' : 'Ваше место за столом готово'}</h2>
            )}
          </section>
          <section className="player-board">
            <div className="players-heading">
              <h2>На столе</h2>
            <BlindTimer table={table} connected={connected} canAct={false} />
            </div>
            {board()}
            {handControls()}

            {!!winners.length && (
              <p className="winner-result" aria-live="polite">
                {winnerLabel}
              </p>
            )}
          </section>
          <div className="player-card-actions">
            {self?.inHand && (
              <button
                className="secondary"
                disabled={!connected || busy}
                onClick={() => {
                  setBusy(true);
                  socketRef.current
                    ?.timeout(6000)
                    .emit('fold', table.hand, (err: Error | null, result: Result) => {
                      setBusy(false);
                      if (err || !result?.ok)
                        setError(result?.error ?? 'Не удалось сбросить карты');
                    });
                }}
              >
                Слить
              </button>
            )}
            {stage !== 'waiting' && !self?.folded && !!table.cards?.length && (
              <button
                className="secondary"
                disabled={!connected || busy || !!self?.shownCards}
                onClick={() =>
                  setConfirm({
                    action: 'showCards',
                    hand: table.hand,
                    title: 'Открыть карты всем?',
                    description: 'Ваши карты увидят ведущий и остальные игроки до конца раздачи.',
                  })
                }
              >
                {self?.shownCards ? 'Карты открыты' : 'Открыть карты всем'}
              </button>
            )}
          </div>
        </main>
      )}
      {isHost && table && hostShare && (
        <InvitationDialog
          host
          hostSettings={(
            <label className="dealer-control-option">
              <input type="checkbox" checked={table.dealerControls} disabled={!canAct}
                onChange={(e) => command('setDealerControls', { enabled: e.target.checked })} />
              Управление раздачей у дилера
            </label>
          )}
          hostPort={hostPort}
          addresses={addresses}
          networkReady={networkReady}
          addressIndex={addressIndex}
          onAddressChange={setAddressIndex}
          onClose={() => setHostShare(false)}
        />
      )}
      {invitation && (
        <InvitationDialog
          invitation={invitation}
          addresses={addresses}
          networkReady={networkReady}
          addressIndex={addressIndex}
          onAddressChange={setAddressIndex}
          onClose={() => setInvitation(null)}
          onReset={() => {
            setConfirm({
              action: 'recode',
              playerId: invitation.playerId,
              title: 'Заменить доступ для ' + invitation.name + '?',
              description: 'Прежние QR-код, ссылка и код перестанут работать. Карты сохранятся.',
            });
            setInvitation(null);
          }}
        />
      )}
      {confirm && (
        <div className="modal-backdrop">
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
          >
            <h2 id="confirm-title">{confirm.title}</h2>
            <p>{confirm.description}</p>
            {(confirm.action === 'newGame' || confirm.action === 'newTable') && table && (
              <div className="new-game-presets">
                {confirm.action === 'newTable' && (
                  <>
                    <label htmlFor="new-table-roster">Состав игроков</label>
                    <select
                      id="new-table-roster"
                      value={playerPresetId}
                      disabled={busy}
                      onChange={(event) => setPlayerPresetId(event.target.value)}
                    >
                      <option value="">Пустой стол — добавлю игроков вручную</option>
                      {(table.playerPresets ?? []).map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.name}
                        </option>
                      ))}
                    </select>
                    {playerPresetId && (
                      <p className="tiny">
                        {table.playerPresets
                          ?.find((preset) => preset.id === playerPresetId)
                          ?.players.join(', ')}
                      </p>
                    )}
                  </>
                )}

                <label className="blind-enable">
                  <input
                    type="checkbox"
                    checked={randomSeating}
                    disabled={busy}
                    onChange={(event) => setRandomSeating(event.target.checked)}
                  />
                  Случайная рассадка
                </label>
                <label htmlFor="new-game-preset">Набор блайндов</label>
                <select
                  id="new-game-preset"
                  value={newGamePreset}
                  disabled={busy}
                  onChange={(event) => setNewGamePreset(event.target.value)}
                >
                  <option value="">Текущие настройки</option>
                  {(table.blindPresets ?? []).map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                    </option>
                  ))}
                </select>
                {(() => {
                  const preset = table.blindPresets?.find((p) => p.id === newGamePreset);
                  const settings = preset ?? table.blinds;
                  return (
                    <p className="tiny">
                      {settings.minutes} мин · {settings.levels.length} уровней · начало{' '}
                      {settings.levels[0].small} / {settings.levels[0].big}
                    </p>
                  );
                })()}
                {!table.blindPresets?.length && (
                  <p className="tiny">Сохраните свой набор в настройках уровней блайндов.</p>
                )}
              </div>
            )}
            <div className="modal-actions">
              <button
                autoFocus
                className="secondary"
                disabled={busy}
                onClick={() => setConfirm(null)}
              >
                Отмена
              </button>
              <button
                className="primary"
                disabled={confirm.action !== 'resetLayout' && !canAct}
                onClick={() => {
                  if (confirm.action === 'resetLayout') {
                    tv.resetToAutomatic();
                    setConfirm(null);
                    return;
                  }
                  if (confirm.action === 'showCards') {
                    setBusy(true);
                    setError('');
                    socketRef.current
                      ?.timeout(6000)
                      .emit('showCards', confirm.hand, (err: Error | null, result: Result) => {
                        setBusy(false);
                        setConfirm(null);
                        if (err || !result?.ok)
                          setError(result?.error ?? 'Не удалось открыть карты');
                      });
                    return;
                  }
                  command(confirm.action, {
                    playerId: confirm.playerId,
                    ...(confirm.action === 'blindPresetDelete'
                      ? { blindPresetId: confirm.blindPresetId }
                      : {}),
                    ...(confirm.action === 'playerPresetDelete'
                      ? { playerPresetId: confirm.playerPresetId }
                      : {}),
                    ...(['newGame', 'newTable'].includes(confirm.action) ? { randomSeating } : {}),
                    ...(confirm.action === 'newTable' ? { playerPresetId } : {}),
                    ...(['newGame', 'newTable'].includes(confirm.action) && newGamePreset
                      ? { blindPresetId: newGamePreset }
                      : {}),
                  });
                }}
              >
                {confirm.action === 'resetLayout' ? 'Сбросить' : busy ? 'Выполняем…' : 'Подтвердить'}
              </button>
            </div>
          </section>
        </div>
      )}
      <footer>
        {(!isHost || !table) && <ScreenInfo />}
        ЗА СТОЛОМ <span>♠</span>{' '}
        {!isHost && self ? `· ${self.name}` : 'Раздаём карты. Остальное — за вами.'}
        {!isHost && self && (
          <div className="peek-settings" ref={settingsRef}
            onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setPeekSettings(false); }}>
            {peekSettings && <div className="peek-options" id="peek-options" role="group" aria-label="Просмотр карт">
              <strong>Просмотр карт</strong>
              {(Object.keys(peekLabels) as PeekMode[]).map((mode) => (
                <button key={mode} type="button" aria-pressed={peekMode === mode}
                  onClick={() => {
                    localStorage.setItem('poker.peekMode', mode);
                    setPeekMode(mode);
                    gearRef.current?.focus();
                    setPeekSettings(false);
                  }}>
                  {peekLabels[mode]} <span aria-hidden="true">{peekMode === mode ? '✓' : ''}</span>
                </button>
              ))}
            </div>}
            <button type="button" ref={gearRef} className="peek-gear" aria-label="Настройки просмотра карт"
              title="Настройки просмотра карт" aria-expanded={peekSettings} aria-controls={peekSettings ? 'peek-options' : undefined}
              onClick={() => setPeekSettings(!peekSettings)}><span aria-hidden="true">⚙</span></button>
          </div>
        )}
      </footer>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
