/** Чи почався новий рух коліщатка або тачпада. На Mac тачпад ще з секунду шле події за інерцією: вони лише слабшають,
    тож новий змах видно за паузою, зміною напряму або силою, що знову росте. */
export function newSwipe() {
  let [last, size, low, rise, way] = [-Infinity, 0, Infinity, 0, 0];
  return (delta, time) => {
    const now = Math.abs(delta);
    const fresh = time - last > 180 || Math.sign(delta) !== way;
    rise = now > size ? rise + 1 : 0;
    low = fresh ? now : Math.min(low, now);
    [last, size, way] = [time, now, Math.sign(delta)];
    return fresh || (rise > 1 && now > low * 2 + 6);
  };
}
