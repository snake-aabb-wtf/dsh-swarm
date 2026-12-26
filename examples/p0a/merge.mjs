export function merge(intervals) {
  const sorted = intervals.map(([start, end]) => [start, end]);
  sorted.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const result = [];
  for (const interval of sorted) {
    const last = result[result.length - 1];
    if (last && interval[0] <= last[1]) {
      last[1] = Math.max(last[1], interval[1]);
    } else {
      result.push(interval);
    }
  }
  return result;
}
