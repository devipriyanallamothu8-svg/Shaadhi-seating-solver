'use strict';

/**
 * Builds a winter-wedding hall layout.
 * - warmth: 0..1, highest near the middle of the hall (heaters).
 * - draught: true on the entrance row (row 0) and the window column (col 0).
 * - accessible: wide aisle tables with room for wheelchairs (centre columns, not on the entrance row).
 */
function makeVenue({ tables = 52, seats = 8, cols = 8 } = {}) {
  const rows = Math.ceil(tables / cols);
  const cx = (cols - 1) / 2;
  const cy = (rows - 1) / 2;
  const maxDist = Math.hypot(cx, cy) || 1;
  const list = [];
  for (let i = 0; i < tables; i++) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const warmth = Math.max(0, 1 - Math.hypot(col - cx, row - cy) / maxDist);
    list.push({
      id: 'T' + String(i + 1).padStart(2, '0'),
      capacity: seats,
      row,
      col,
      warmth: Math.round(warmth * 100) / 100,
      draught: row === 0 || col === 0,
      accessible: col >= 2 && col <= cols - 3 && row >= 1,
    });
  }
  return { name: 'Winter reception hall', cols, rows, tables: list };
}

module.exports = { makeVenue };
