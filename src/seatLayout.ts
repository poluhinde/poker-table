export type SeatLayout = {
  x: number;
  y: number;
  cardX: number;
  cardY: number;
};

function circularSeatLayout(
  index: number,
  count: number,
  tableFocus: boolean,
  wide: boolean,
): SeatLayout {
  let angle = (index / count) * Math.PI * 2 - Math.PI / 2;
  if (tableFocus && count >= (wide ? 3 : 5)) {
    // Reserve the lower-right sector for the hand controls.
    const gapStart = wide ? Math.PI / 9 : Math.PI / 6;
    const gapSize = Math.PI / 4;
    angle = -Math.PI / 2 + (index / count) * (Math.PI * 2 - gapSize);
    if (angle >= gapStart) angle += gapSize;
  }
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  return {
    x: 50 + 43 * cosine,
    y: 50 + 43 * sine,
    cardX: 50 + 34 * cosine,
    cardY: 50 + 31 * sine,
  };
}

export function seatLayout(index: number, count: number, tableFocus: boolean): SeatLayout {
  return circularSeatLayout(index, count, tableFocus, false);
}

export function wideFocusSeatLayout(index: number, count: number): SeatLayout {
  const seat = circularSeatLayout(index, count, true, true);
  if (seat.y < 10 && seat.x > 40 && seat.x < 60) {
    return { ...seat, y: seat.y - 2.5 };
  }
  if (seat.y < 20 && seat.x > 15 && seat.x < 85) {
    return { ...seat, y: seat.y - 8, cardY: seat.cardY - 2 };
  }
  if (seat.x > 75 && seat.y < 20) {
    return { ...seat, cardX: seat.x - 10, cardY: seat.cardY - 2 };
  }
  if (seat.x < 25 && seat.y < 20) {
    return { ...seat, cardX: seat.x + 10, cardY: seat.cardY - 2 };
  }
  if (seat.x > 75 && seat.y >= 20) {
    const shift = seat.y >= 45 && seat.y <= 65 ? (count >= 10 ? 8 : 7) : 0;
    return { ...seat, y: seat.y + shift, cardX: 91, cardY: seat.y - 16 + shift };
  }
  if (seat.x < 25 && seat.y >= 20) {
    if (seat.y > 65) {
      return { x: 22, y: seat.y, cardX: 9, cardY: 82.6 };
    }
    const shift = seat.y >= 45 && seat.y <= 65 ? (count >= 10 ? 8 : 7) : 0;
    return { ...seat, y: seat.y + shift, cardX: 9, cardY: seat.y - 16 + shift };
  }
  if (seat.y > 85 && seat.x > 28 && seat.x < 72) {
    return { ...seat, cardY: seat.cardY - 4 };
  }
  return seat;
}
