import { esc } from './html.mjs';
import { pairPath } from './meta.mjs';
import { fmtName, FORMATS, TARGETS } from '../tools/converter/formats.mjs';
import { PAIRS } from '../tools/converter/pairs.mjs';

export const directory = {
  en: {
    dirTitle: 'Free file converter online | HEIC photos, MOV video and audio',
    dirDesc: 'Convert HEIC to JPG, turn GIFs into MP4s or extract MP3 audio from a video. Check which formats work together. Files stay in your browser.',
    dirBig: 'Drop a photo, video or audio file.',
    dirLead: 'Choose your source format below, or drop a file above to see the available outputs.',
    jump: 'Check which formats work together',
    heading: 'What can I convert my file to?',
    notes: {
      heic: ['Can I convert HEIC to MP3?', 'A still HEIC photo has no audio track to extract. For the picture, choose JPG or PNG. For sound from an iPhone Live Photo, open it in Photos, tap More (…), then Save as Video. If the video has sound, use the video file to make an MP3.'],
      gif: ['Can I convert a GIF to MP3?', 'A GIF stores images and timing, with no sound. To recover audio, find the original video. To keep the animation, choose MP4. PNG gives you the first frame.'],
      mov: ['Can I convert MOV to HEIC?', 'This converter can make an MP4 or GIF from a MOV file. For a still photo, pause the video on the frame you want and save a snapshot in your video player. To keep just the sound, choose MP3.'],
      mp4: ['How do I get audio from an MP4?', 'Choose MP3 for a small audio file or WAV for editing. Play the original first to check it has sound. A silent recording cannot supply missing audio.']
    },
    apple: 'Apple’s Live Photo instructions',
    audio: 'Extract audio from a video'
  },
  pl: {
    dirTitle: 'Darmowy konwerter plików online | Zdjęcia HEIC, filmy i dźwięk',
    dirDesc: 'Zamień HEIC na JPG, zapisz GIF jako MP4 lub wyodrębnij MP3 z filmu. Sprawdź dostępne formaty. Pliki zostają w Twojej przeglądarce.',
    dirBig: 'Upuść zdjęcie, film lub plik audio.',
    dirLead: 'Wybierz format źródłowy poniżej albo upuść plik u góry strony, żeby zobaczyć dostępne formaty zapisu.',
    jump: 'Sprawdź, na co możesz zamienić plik',
    heading: 'W jakim formacie mogę zapisać plik?',
    notes: {
      heic: ['Czy można zamienić HEIC na MP3?', 'Samo zdjęcie HEIC nie ma ścieżki dźwiękowej. Obraz możesz zapisać jako JPG lub PNG. Jeśli masz zdjęcie Live Photo z iPhone’a, otwórz je w aplikacji Zdjęcia i w menu Więcej (…) wybierz „Zachowaj jako wideo”. Jeśli film ma dźwięk, możesz z niego wyodrębnić MP3.'],
      gif: ['Czy można zamienić GIF na MP3?', 'GIF zawiera obrazy i informacje o czasie ich wyświetlania. Nie zawiera dźwięku. Żeby odzyskać nagranie, znajdź oryginalny film. Wybierz MP4, żeby zachować animację, lub PNG, żeby zapisać pierwszą klatkę.'],
      mov: ['Czy można zamienić MOV na HEIC?', 'Tutaj możesz zapisać film MOV jako MP4 lub GIF. Jeśli potrzebujesz zdjęcia, zatrzymaj film na wybranej klatce i zapisz ją w odtwarzaczu. Jeśli chcesz zachować sam dźwięk, wybierz MP3.'],
      mp4: ['Jak wyciągnąć dźwięk z MP4?', 'Wybierz MP3, jeśli zależy Ci na małym pliku, albo WAV do dalszej obróbki. Najpierw odtwórz film i sprawdź, czy słychać nagranie. Z niemego filmu nie odzyskasz dźwięku.']
    },
    apple: 'Instrukcja Apple dla Live Photo',
    audio: 'Wyodrębnij dźwięk z filmu'
  }
};

export function formatGuide(lang) {
  const copy = directory[lang];
  const options = Object.entries(copy.notes).map(([from, [q, a]]) => {
    const targets = TARGETS[FORMATS[from].kind];
    const links = PAIRS.filter(p => p.from === from && targets.includes(p.to)).map(p =>
      `<li><a href="/${pairPath(p, lang)}" data-track="tool_link_clicked" data-to="${p.id}">${esc(fmtName(from, lang))} → ${esc(fmtName(p.to, lang))}</a></li>`);
    const help = from === 'heic' ? `<p><a href="https://support.apple.com/${lang === 'pl' ? 'pl-pl' : 'en-us'}/105029">${esc(copy.apple)}</a><br><a href="#g-video-audio">${esc(copy.audio)}</a></p>` : '';
    return `<details class="faq" id="from-${from}"${from === 'heic' ? ' open' : ''}><summary>${esc(q)}</summary>
      <div class="faq-a"><p>${esc(a)}</p>${help}<ul class="pair-links">${links.join('')}</ul></div></details>`;
  });
  return `<section class="ft-faq" id="formats" aria-labelledby="formats-heading"><h2 id="formats-heading">${esc(copy.heading)}</h2>${options.join('')}</section>`;
}
