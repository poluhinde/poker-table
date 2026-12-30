import { useEffect, useRef, useState } from 'react';
import { seatLayout, wideFocusSeatLayout, type SeatLayout } from './seatLayout';
import type { PlayerView } from '../shared/types';

const storageKey = 'poker.tvLayout.v2';
type Part = 'seat' | 'closed' | 'open';
type Slot = SeatLayout & { openX: number; openY: number };
function point(s: Slot, part: Part) {
  if (part === 'open') return { x: s.openX, y: s.openY };
  if (part === 'closed') return { x: s.cardX, y: s.cardY };
  return { x: s.x, y: s.y };
}
type Layout = {
  manual: boolean;
  width: number;
  closed: number;
  open: number;
  slots: Slot[];
  ids: string[];
};
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
function previewHands() {
  const deck = ['S', 'H', 'D', 'C'].flatMap(suit =>
    ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'].map(rank => rank + suit));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return Array.from({ length: 10 }, (_, slot) => deck.slice(slot * 2, slot * 2 + 2));
}
function initial(): Layout {
  return {
    manual: false,
    width: 90,
    closed: 4,
    open: 7,
    ids: Array(10).fill(''),
    slots: Array.from({ length: 10 }, (_, i) => {
      const seat = wideFocusSeatLayout(i, 10);
      return { ...seat, openX: seat.cardX, openY: seat.cardY };
    }),
  };
}
function load(): Layout {
  try {
    const v = JSON.parse(
      localStorage.getItem(storageKey) ?? localStorage.getItem('poker.tvLayout.v1') ?? 'null',
    );
    if (
      v &&
      typeof v.manual === 'boolean' &&
      Number.isFinite(v.width) &&
      Array.isArray(v.ids) &&
      v.ids.length === 10 &&
      v.ids.every((id: unknown) => typeof id === 'string') &&
      Array.isArray(v.slots) &&
      v.slots.length === 10 &&
      v.slots.every((s: Slot) => s && [s.x, s.y, s.cardX, s.cardY].every(Number.isFinite))
    ) {
      const first = v.slots[0];
      return {
        manual: v.manual,
        width: clamp(v.width, 45, 200),
        ids: v.ids,
        closed: clamp(v.closed ?? first.closed ?? 4, 2, 14),
        open: clamp(v.open ?? first.open ?? 7, 2, 14),
        slots: v.slots.map((s: Slot) => ({
          x: s.x,
          y: s.y,
          cardX: s.cardX,
          cardY: s.cardY,
          openX: Number.isFinite(s.openX) ? s.openX : s.cardX,
          openY: Number.isFinite(s.openY) ? s.openY : s.cardY,
        })),
      };
    }
  } catch {
    /* Start with the automatic layout. */
  }
  return initial();
}
export function useTvLayout(players: PlayerView[], focus: boolean, requestReset: () => void) {
  const [layout, setLayout] = useState(load);
  const beforeEdit = useRef<Layout | null>(null);
  const scaleDrag = useRef<{ id: number; x: number; value: number; length: number } | null>(null);
  const [editing, edit] = useState(false);
  const [hands, setHands] = useState<string[][]>([]);
  const [selected, select] = useState(0);
  const [part, setPart] = useState<Part>('seat');
  const [error, setError] = useState(false);
  const tableRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    id: number;
    slot: number;
    part: Part;
    x: number;
    y: number;
    left: number;
    top: number;
    w: number;
    h: number;
  } | null>(null);
  const manual = focus && layout.manual;
  const roster = JSON.stringify(players.map((p) => p.id));
  useEffect(() => {
    if (!manual || !players.length) return;
    setLayout((old) => {
      const current: string[] = JSON.parse(roster);
      const ids = old.ids.map((id) => (current.includes(id) ? id : ''));
      for (const id of current) if (!ids.includes(id)) ids[ids.indexOf('')] = id;
      return ids.every((id, i) => id === old.ids[i]) ? old : { ...old, ids };
    });
  }, [roster, manual, players.length]);
  useEffect(() => {
    if (!focus) edit(false);
  }, [focus]);
  useEffect(() => {
    if (editing) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(layout));
      setError(false);
    } catch {
      setError(true);
    }
  }, [layout, editing]);
  function update(slot: number, values: Partial<Slot>) {
    setLayout((old) => ({
      ...old,
      slots: old.slots.map((s, i) => (i === slot ? { ...s, ...values } : s)),
    }));
  }
  function position(slot: number, part: Part, x: number, y: number) {
    x = clamp(x, 3, 97);
    y = clamp(y, 3, 97);
    update(
      slot,
      part === 'open'
        ? { openX: x, openY: y }
        : part === 'closed'
          ? { cardX: x, cardY: y }
          : { x, y },
    );
  }
  function slotFor(id: string) {
    return layout.ids.indexOf(id);
  }
  const pointer = {
    onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
      if (!editing || !manual || !e.isPrimary || e.button !== 0) return;
      const target = e.target as HTMLElement;
      const el = target.closest<HTMLElement>('[data-layout-slot]');
      if (!el) return;
      const slot = Number(el.dataset.layoutSlot),
        s = layout.slots[slot];
      if (!s) return;
      const cards = target.closest('.seat-cards');
      const targetPart = cards
        ? cards.classList.contains('revealed-hand')
          ? 'open'
          : 'closed'
        : 'seat';
      const origin = point(s, targetPart);
      const rect = e.currentTarget.getBoundingClientRect();
      drag.current = {
        id: e.pointerId,
        slot,
        part: targetPart,
        x: e.clientX,
        y: e.clientY,
        left: origin.x,
        top: origin.y,
        w: rect.width,
        h: rect.height,
      };
      select(slot);
      setPart(targetPart);
      e.currentTarget.setPointerCapture(e.pointerId);
      e.preventDefault();
    },
    onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
      const d = drag.current;
      if (editing && d && d.id === e.pointerId)
        position(
          d.slot,
          d.part,
          d.left + (100 * (e.clientX - d.x)) / d.w,
          d.top + (100 * (e.clientY - d.y)) / d.h,
        );
    },
    onLostPointerCapture() {
      drag.current = null;
    },
  };
  const s = layout.slots[selected];
  function nudge(x: number, y: number) {
    const origin = point(s, part);
    position(selected, part, origin.x + x, origin.y + y);
  }
  function resetToAutomatic() {
    const wide = window.matchMedia('(min-width: 1100px)').matches;
    const width = tableRef.current?.parentElement?.clientWidth ?? window.innerWidth;
    const closed = width >= 700 ? 5 : 4;
    const active = players.filter(player => !player.eliminated);
    const slots = layout.slots.map((_, slot) => {
      const index = active.findIndex(player => player.id === layout.ids[slot]);
      const seatIndex = index < 0 ? slot : index;
      const count = index < 0 ? layout.slots.length : active.length;
      const seat = wide ? wideFocusSeatLayout(seatIndex, count) : seatLayout(seatIndex, count, true);
      return { ...seat, openX: seat.cardX, openY: seat.cardY };
    });
    setLayout(old => ({ ...old, width: 100, closed, open: wide ? 7 : closed, slots }));
  }
  const toolbar = (
    <>
      <select
        aria-label="Раскладка стола"
        value={layout.manual ? 'manual' : 'auto'}
        onChange={(e) => {
          edit(false);
          setLayout((old) => ({ ...old, manual: e.target.value === 'manual' }));
        }}
      >
        <option value="auto">Автоматическое позиционирование</option>
        <option value="manual">Ручное позиционирование</option>
      </select>
      {manual && (
        <button className="secondary" onClick={() => { setHands(previewHands()); beforeEdit.current = layout; edit(true); }}>
          Настроить
        </button>
      )}
      {error && <small role="alert">Браузер не сохранил раскладку</small>}
    </>
  );
  const editor = manual && editing && (
    <div className="tv-editor">
      <label>
        Стол{' '}
        <input
          type="range"
          min="45"
          max="200"
          aria-label="Масштаб стола"
          className="tv-scale-slider"
          step="1"
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return;
            e.preventDefault();
            const input = e.currentTarget;
            input.focus({ preventScroll: true });
            input.setPointerCapture(e.pointerId);
            const rect = input.getBoundingClientRect();
            const length = Math.max(1, rect.width - 18);
            const clicked = clamp(Math.round(45 + (e.clientX - rect.left - 9) * 155 / length),45,200);
            const thumbX = rect.left + 9 + length * (layout.width - 45) / 155;
            const value = Math.abs(e.clientX - thumbX) <= 10 ? layout.width : clicked;
            scaleDrag.current = { id:e.pointerId, x:e.clientX, value, length };
            setLayout(old => ({ ...old, width:value }));
          }}
          onPointerMove={(e) => {
            const drag = scaleDrag.current;
            if (!drag || drag.id !== e.pointerId) return;
            const width = clamp(Math.round(drag.value + (e.clientX-drag.x)*155/drag.length),45,200);
            setLayout(old => old.width === width ? old : { ...old,width });
          }}
          onLostPointerCapture={() => { scaleDrag.current = null; }}
          value={layout.width}
          onChange={(e) => setLayout({ ...layout, width: Number(e.target.value) })}
        />{' '}
        <output className="tv-scale-value">{layout.width}%</output>
      </label>
      <select
        aria-label="Место для настройки"
        value={selected}
        onChange={(e) => select(Number(e.target.value))}
      >
        {layout.slots.map((_, i) => (
          <option key={i} value={i}>
            {i + 1} · {players.find((p) => p.id === layout.ids[i])?.name ?? 'Свободно'}
          </option>
        ))}
      </select>
      <select
        aria-label="Элемент для настройки"
        value={part}
        onChange={(e) => setPart(e.target.value as typeof part)}
      >
        <option value="seat">Метка игрока</option>
        <option value="closed">Закрытые карты</option>
        <option value="open">Открытые карты</option>
      </select>
      {part !== 'seat' && (
        <label>
          Размер карт{' '}
          <input
            type="range"
            min="2"
            max="14"
            step=".5"
            value={layout[part]}
            onChange={(e) => setLayout({ ...layout, [part]: Number(e.target.value) })}
          />
        </label>
      )}
      {(
        [
          [-1, 0, '←', 'Влево'],
          [0, -1, '↑', 'Вверх'],
          [0, 1, '↓', 'Вниз'],
          [1, 0, '→', 'Вправо'],
        ] as const
      ).map(([x, y, label, name]) => (
        <button key={name} className="secondary" aria-label={name} onClick={() => nudge(x, y)}>
          {label}
        </button>
      ))}
      <button className="secondary" onClick={requestReset}>Сбросить</button>
      <button className="secondary" onClick={() => {
        const saved = beforeEdit.current;
        if (saved) setLayout(current => ({ ...saved, ids: current.ids }));
        beforeEdit.current = null;
        edit(false);
      }}>Отменить</button>
      <button className="secondary" onClick={() => { beforeEdit.current = null; edit(false); }}>Готово</button>
    </div>
  );
  return {
    layout,
    manual,
    editing: manual && editing,
    hands,
    resetToAutomatic,
    slotFor,
    selected,
    part,
    toolbar,
    editor,
    tableRef,
    pointer,
  };
}
