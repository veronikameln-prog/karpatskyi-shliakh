// Тексти 3D-підйому на сторінці маршруту: які панелі показати й на якій частці стежки (0…1).
// Зупинки, висоти й межа лісу — з data/relief/climb-<id>.json; перекладаються, як і решта, за словниками data/i18n.
const STOPS = {
  Говерла: 'Найвища точка України. У ясну погоду видно весь Чорногірський хребет.',
  'Піп Іван': 'На вершині стоять кам\'яні стіни обсерваторії «Білий слон», збудованої 1938 року.',
  Петрос: 'Окремий крутий масив на захід від Говерли. Між ними – глибоке сідло.',
  Туркул: 'Під вершиною лежить озеро Несамовите, одне з найвищих у Карпатах.',
  Синяк: 'Найвища точка маршруту. Довкола – кам\'яні розсипи, типові для Горган.',
  'Хом\'як': 'Кам\'яниста вершина навпроти Синяка. Звідси видно Чорногору.',
  Сивуля: 'Найвища вершина Горган. Її схили вкриті кам\'яними розсипами.',
  Близниця: 'Найвища вершина Свидовця. Навколо – широкі полонини.',
  'Озеро Герешаска': 'Льодовикове озеро під горою Догяска.',
  Стій: 'Найвища вершина Боржави. Довкола – полонини майже без дерев.',
  Парашка: 'Найвища точка Сколівських Бескидів. Унизу – долина Опору.',
  'Озеро Синевир': '«Морське око» Карпат. Далі стежка обходить озеро навколо.',
  'Великий Верх': 'Перша вершина на хребті. Далі стежка йде відкритою полониною.',
  Ґимба: 'Остання вершина переходу. Далі – спуск до Пилипця.',
  'Водоспад Кам\'янка': 'Каскадний водоспад у лісі Сколівських Бескидів.',
};

/** Панелі після заголовка: { from, at, to, altitude, title, text }; from — з якої частки стежки видно, to — доки. */
export function climbPanels({ start, distanceKm, text }, { stops, profile, treeline, lengthKm, oneWay, rocky }) {
  const last = profile.length - 1;
  const heightAt = (share) => profile[Math.round(share * last)];
  const first = stops[0].at;
  const cross = profile.findIndex((h) => h > treeline) / last; // де стежка вперше виходить із лісу; від'ємне – ніде
  const open = cross >= 0 && first - cross > 0.13;
  const panels = [{
    from: 0.02,
    altitude: profile[0],
    title: start.replace(/\s*\(.*\)/, ''),
    text: oneWay ? `Старт маршруту. До мети й назад – ${distanceKm ?? Math.round(lengthKm * 2)} км.` : `Старт маршруту. Увесь перехід – ${Math.round(lengthKm)} км.`,
  }];
  if (cross < 0 || cross > 0.18) {
    const from = cross < 0 ? 0.2 : Math.min(0.2, cross * 0.4);
    panels.push({ from, altitude: heightAt(from), title: 'Ліс', text: open ? 'Стежка веде лісом угору. Ближче до верху дерева рідшають.' : 'Майже весь підйом стежка веде лісом.' });
  }
  if (open) {
    panels.push(rocky
      ? { from: cross, altitude: treeline, title: 'Кам\'яні розсипи', text: 'Вище лісу – каміння в лишайниках і гірська сосна.' }
      : { from: cross, altitude: treeline, title: 'Полонина', text: 'Ліс закінчується, далі – відкриті гірські луки.' });
  }
  for (const { name, altitude, at, kind, goal } of stops) {
    panels.push({ from: at - (at === 1 ? 0.09 : 0.045), at, altitude, title: name, text: kind === 'village' ? 'Тут маршрут закінчується.' : (goal && text) || STOPS[name] });
  }
  return panels.map((panel, i) => {
    const next = panels[i + 1];
    const from = Number(panel.from.toFixed(3));
    if (!panel.text) throw new Error(`Немає тексту для зупинки «${panel.title}»: додай у scripts/climb-panels.mjs`);
    // Далеку зупинку вже пройдено — ховаємо текст до наступної
    return next && panel.at && next.from - panel.at > 0.09 ? { ...panel, from, to: Number((panel.at + 0.05).toFixed(3)) } : { ...panel, from };
  });
}
