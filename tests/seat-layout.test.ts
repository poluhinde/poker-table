import { describe, expect, it } from 'vitest';
import { seatLayout, wideFocusSeatLayout } from '../src/seatLayout';

type Box = { left: number; right: number; top: number; bottom: number };

function box(x: number, y: number, width: number, height: number): Box {
  return {
    left: x - width / 2,
    right: x + width / 2,
    top: y - height / 2,
    bottom: y + height / 2,
  };
}

function intersects(a: Box, b: Box, gap = 0.25): boolean {
  return (
    a.left < b.right + gap &&
    a.right > b.left - gap &&
    a.top < b.bottom + gap &&
    a.bottom > b.top - gap
  );
}

describe('Wide table seating', () => {
  it('keeps the lower-right corner clear at every table size', () => {
    for (let count = 2; count <= 10; count++) {
      for (let index = 0; index < count; index++) {
        const seat = wideFocusSeatLayout(index, count);
        expect(seat.x > 75 && seat.y > 75, `${count} players, seat ${index}`).toBe(false);
      }
    }
  });

  it('fits open, closed and mixed hands around the board, timer, buttons and each other', () => {
    // Percent of table width/height at the 1.45 table ratio. The board bounds
    // cover the range of wide viewport heights, with a small visual clearance.
    const board = { left: 17, right: 83, top: 35.8, bottom: 65.5 };
    const timer = { left: 3.5, right: 23, top: 92, bottom: 99 };
    const buttons = { left: 84.7, right: 96.5, top: 85.5, bottom: 99.2 };

    for (let count = 2; count <= 10; count++) {
      for (const mode of ['open', 'closed', 'mixed']) {
        const hands = Array.from({ length: count }, (_, index) => {
          const seat = wideFocusSeatLayout(index, count);
          const width = mode === 'open' || (mode === 'mixed' && index % 2 === 0) ? 7 : 5;
          return box(seat.cardX, seat.cardY, width * 2 + 0.4, width * 1.5 * 1.45);
        });
        hands.forEach((hand, index) => {
          for (const [name, obstacle] of Object.entries({ board, timer, buttons })) {
            expect(intersects(hand, obstacle), `${count} ${mode}, hand ${index} and ${name}`).toBe(
              false,
            );
          }
          for (let other = index + 1; other < count; other++) {
            expect(
              intersects(hand, hands[other]),
              `${count} ${mode}, hands ${index} and ${other}`,
            ).toBe(false);
          }
        });
      }
    }
  });

  it('retains the compact positions outside the wide table view', () => {
    for (let count = 2; count <= 10; count++) {
      for (let index = 0; index < count; index++) {
        const seat = seatLayout(index, count, false);
        const angle = (index / count) * Math.PI * 2 - Math.PI / 2;
        expect(seat.x).toBeCloseTo(50 + 43 * Math.cos(angle));
        expect(seat.y).toBeCloseTo(50 + 43 * Math.sin(angle));
      }
    }
  });

  it('keeps the existing table-view arrangement on small screens', () => {
    for (let count = 2; count <= 10; count++) {
      for (let index = 0; index < count; index++) {
        let angle = (index / count) * Math.PI * 2 - Math.PI / 2;
        if (count >= 5) {
          angle = -Math.PI / 2 + (index / count) * (Math.PI * 2 - Math.PI / 4);
          if (angle >= Math.PI / 6) angle += Math.PI / 4;
        }
        const seat = seatLayout(index, count, true);
        expect(seat.x).toBeCloseTo(50 + 43 * Math.cos(angle));
        expect(seat.y).toBeCloseTo(50 + 43 * Math.sin(angle));
      }
    }
  });
});
