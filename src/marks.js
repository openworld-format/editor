// where the marks of the things in one cell stand: a single mark is centred, several are side by side.
// x is the cell's centre in pixels (a number), u the pixels of one cell; returns the x of mark i of n, as a number.
export function markX(x, i, n, u) {
  return x + (i - (n - 1) / 2) * u * 0.42;
}
