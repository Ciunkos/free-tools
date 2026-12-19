import { esc } from '../../src/html.mjs';

const guide = {
  en: {
    title: 'How to test a monitor for dead or stuck pixels',
    intro: 'A dark speck on white could be dust. Check the same spot on black, red, green and blue before you blame the panel.',
    start: 'Start the five-color test', back: 'Previous', next: 'Next', close: 'Finish',
    colors: ['White', 'Black', 'Red', 'Green', 'Blue'],
    help: 'Use the arrows at your own pace. Tap or move the pointer to bring the controls back. Press Esc or choose Finish to return here.',
    cards: [
      ['Dark on white', 'A black square surrounded by white pixels', 'Clean the surface with the screen off. If the dot stays in the same place on white and all three primary colors, the pixel may be dead.'],
      ['Bright on black', 'One green subpixel lit against black', 'A bright red, green or blue point on a black field can mean a subpixel stays on. Compare it with the same spot on the other colors.'],
      ['Missing one color', 'One dark point on a red field', 'A point that goes dark on red but looks normal on green and blue suggests a problem with the red subpixel. Try each color separately.']
    ],
    legend: 'Enlarged illustrations. The test changes colors only when you ask.',
    tip: 'Take a screenshot and open it on another display. If the mark travels with the image, check the app or the image file. If it stays on the original screen, try the monitor’s built-in self-test.',
    source: 'Test patterns and interpretation', copy: 'Copy link to this test', copied: 'Link copied',
    jump: ['Clean a display', 'Download white PNG', 'Play white video'],
    faq: { q: 'Can a white screen fix a dead pixel?', a: 'A white screen helps you find a dark spot. It cannot repair the panel. Check the spot on all five backgrounds and compare it with the monitor’s own test before contacting support.' }
  },
  pl: {
    title: 'Jak sprawdzić martwe piksele na monitorze lub telefonie?',
    intro: 'Czarna kropka na białym tle może być drobinką kurzu. Obejrzyj to samo miejsce na czerni, czerwieni, zieleni i niebieskim tle.',
    start: 'Włącz test pięciu kolorów', back: 'Wstecz', next: 'Dalej', close: 'Zakończ',
    colors: ['Biel', 'Czerń', 'Czerwień', 'Zieleń', 'Niebieski'],
    help: 'Zmieniaj kolory strzałkami. Stuknij w ekran lub porusz myszą, żeby znów zobaczyć przyciski. Klawisz Esc lub przycisk Zakończ przywróci tę stronę.',
    cards: [
      ['Czarna kropka na bieli', 'Czarny kwadrat wśród białych pikseli', 'Wyłącz ekran i usuń kurz. Jeśli punkt pozostaje czarny na bieli i na każdym z trzech kolorów podstawowych, piksel może być martwy.'],
      ['Jasna kropka na czerni', 'Zielony subpiksel świeci na czarnym tle', 'Czerwony, zielony lub niebieski punkt na czerni może oznaczać, że jeden subpiksel świeci cały czas. Sprawdź to samo miejsce na pozostałych tłach.'],
      ['Brakuje jednego koloru', 'Ciemny punkt na czerwonym tle', 'Punkt jest ciemny na czerwieni, a na zieleni i błękicie wygląda normalnie? Przyczyną może być niesprawny czerwony subpiksel. Sprawdź każdy kolor osobno.']
    ],
    legend: 'Rysunki w powiększeniu. Kolory w teście zmieniasz ręcznie.',
    tip: 'Zrób zrzut ekranu i otwórz go na innym urządzeniu. Jeśli kropka jest też na zrzucie, sprawdź aplikację lub plik. Jeśli widzisz ją tylko na pierwszym ekranie, uruchom wbudowany test monitora.',
    source: 'Plansze testowe i interpretacja wyników', copy: 'Kopiuj link do testu', copied: 'Link skopiowany',
    jump: ['Czyszczenie monitora', 'Białe tło PNG', 'Biały film MP4'],
    faq: { q: 'Czy biały ekran naprawi martwy piksel?', a: 'Białe tło pomaga znaleźć ciemny punkt. Sama zmiana koloru nie naprawi matrycy. Przed zgłoszeniem usterki sprawdź punkt na pięciu tłach i uruchom test w menu monitora.' }
  }
};
export const pixelFaq = lang => guide[lang].faq;

export function pixelControls(lang) {
  const t = guide[lang];
  return `<div class="pixel-bar ui" hidden>
    <output aria-live="polite" data-colors="${esc(JSON.stringify(t.colors))}"></output>
    <button type="button" data-pixel-prev aria-label="${t.back}">←</button>
    <button type="button" data-pixel-next>${t.next} →</button>
    <button type="button" data-pixel-close>${t.close}</button>
  </div>`;
}

// A pixel grid drawn at a constant magnification. The bright example lights only one subpixel.
function sample(i, alt) {
  const color = ['#fff', '#111925', '#ed4940'][i];
  return `<svg role="img" preserveAspectRatio="xMidYMid slice" aria-label="${esc(alt)}" viewBox="0 0 240 112" width="240" height="112">
    <defs><pattern id="grid-${i}" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="15" height="15" rx="2" fill="${color}"/></pattern></defs>
    <rect width="240" height="112" fill="${i ? '#060912' : '#c9d2dc'}"/><rect width="240" height="112" fill="url(#grid-${i})"/>
    <rect x="${i === 1 ? 117 : 112}" y="48" width="${i === 1 ? 5 : 15}" height="15" rx="1" fill="${i === 1 ? '#4cff74' : '#101820'}"/>
  </svg>`;
}

export function pixelGuide(lang) {
  const t = guide[lang];
  return `<section id="pixel-test" aria-labelledby="pixel-heading">
    <h2 id="pixel-heading">${t.title}</h2><p>${t.intro}</p>
    <button type="button" data-pixel-start hidden class="btn btn-primary btn-lg"><span class="pixel-dots" aria-hidden="true"></span>${t.start}</button>
    <p class="pixel-help" hidden>${t.help}</p>
    <figure class="pixel-guide">
      <div>${t.cards.map(([title, alt, text], i) => `<div>${sample(i,alt)}<h3>${title}</h3><p>${text}</p></div>`).join('')}</div>
      <figcaption>${t.legend}</figcaption>
    </figure>
    <p class="pixel-tip">${t.tip}</p>
    <p class="pixel-ref">${t.source} · <a href="https://www.eizo.be/monitor-test/" rel="noopener">EIZO Monitor Test</a></p>
    <nav class="pixel-links" aria-label="${t.start}">
      <a href="#pixel-test" data-pixel-copy hidden data-copied="${t.copied}">${t.copy}</a>
      ${['how','download','video'].map((id,i)=>`<a href="#${id}">${t.jump[i]}</a>`).join('')}
    </nav>
  </section>`;
}
