/* Markdown editor: copy (EN, PL), the full-screen editor surface and the reference below it.
   Client: app.mjs (+ render.mjs, fs.mjs, store.mjs, email.mjs, export.mjs, vendor/ for Monaco, markdown-it, KaTeX, Mermaid). */
import { esc, inline } from '../../src/html.mjs';
import { BAZA, ASSETY, TOOLS, HUB, HUB_NAME, sciezka, iconSvg } from '../../src/meta.mjs';
import { shell, faqLd, webApp } from '../../src/shell.mjs';
import { keyLabel } from './keys.mjs';

export const ID = 'markdown-editor';

const WELCOME = {
  en: [
    '# Welcome to the Markdown editor',
    '',
    'Write on the left, see the result on the right. Your text is saved in this browser as you type, and **Save** writes a real `.md` file to your disk.',
    '',
    '## Try it',
    '',
    '- **Bold**, *italic*, ~~strikethrough~~, `code` and [links](https://ciunkos.com/free-tools)',
    '- [x] Task lists you can tick in the preview',
    '- [ ] Press **Copy for email**, then paste into Gmail, Outlook or Slack',
    '',
    '| Shortcut | What it does |',
    '| --- | --- |',
    '| ⌘S | Save, to the same file every time |',
    '| ⌘O | Open a file |',
    '| F1 | Every command |',
    '',
    '> Drag a `.md` file onto this window to open it.',
    '',
    '```js',
    "const greet = (name) => 'Hello, ' + name + '!'",
    '```',
    '',
    'Diagrams and math load only when you use them: a fenced `mermaid` block draws a chart, and TeX between dollar signs becomes a formula.',
    '',
    'Start typing, or press ⌘A and Delete to clear this page.[^1]',
    '',
    '[^1]: Nothing is uploaded. Close the tab and your text is still here next time.',
    ''
  ].join('\n'),
  pl: [
    '# Witaj w edytorze Markdown',
    '',
    'Piszesz po lewej, wynik widzisz po prawej. Tekst zapisuje się w tej przeglądarce na bieżąco, a **Zapisz** tworzy prawdziwy plik `.md` na Twoim dysku.',
    '',
    '## Wypróbuj',
    '',
    '- **Pogrubienie**, *kursywa*, ~~przekreślenie~~, `kod` i [linki](https://ciunkos.com/darmowe-narzedzia)',
    '- [x] Listy zadań, które odhaczysz w podglądzie',
    '- [ ] Naciśnij **Kopiuj do maila** i wklej do Gmaila, Outlooka albo Slacka',
    '',
    '| Skrót | Co robi |',
    '| --- | --- |',
    '| ⌘S | Zapisuje, za każdym razem do tego samego pliku |',
    '| ⌘O | Otwiera plik |',
    '| F1 | Wszystkie polecenia |',
    '',
    '> Przeciągnij plik `.md` na to okno, żeby go otworzyć.',
    '',
    '```js',
    "const powitanie = (imie) => 'Cześć, ' + imie + '!'",
    '```',
    '',
    'Diagramy i wzory ładują się dopiero, gdy ich użyjesz: blok `mermaid` rysuje wykres, a TeX między znakami dolara zamienia się we wzór.',
    '',
    'Zacznij pisać albo naciśnij ⌘A i Delete, żeby wyczyścić stronę.[^1]',
    '',
    '[^1]: Nic nie jest wysyłane. Zamkniesz kartę, a tekst i tak tu będzie następnym razem.',
    ''
  ].join('\n')
};

const C = {
  en: {
    title: 'Online Markdown Editor with Live Preview: Free, Saves to Disk',
    ogTitle: 'Markdown editor with live preview that saves to a real file',
    metaDescription: 'Free online Markdown editor with live preview. Save .md files straight to disk, paste formatted text into Gmail or Slack, export PDF or HTML. No sign-up.',
    crumb: 'Markdown editor',
    h1: 'Online Markdown editor with live preview',
    lead: 'A free online Markdown editor: write in Monaco, the editor from VS Code, and a live GitHub-style preview follows beside it. **Save** writes back to the same `.md` file on your disk, like a desktop app, and **Copy for email** pastes into Gmail, Outlook or Slack with the formatting intact. No sign-up, and nothing you write leaves your browser.',
    przemo: 'I write in Markdown all day: notes from calls, email drafts, long Slack messages I want to read once more before sending. I kept opening the same preview site. Plain, fine, but every time it was download, find the file, rename it, and copying the result into Gmail lost the formatting.\n\nSo I built the editor I wanted. The VS Code editor, because my fingers know it. Save that writes back to the same file. A copy button made for email. And white, quiet, nothing else on screen. I use it every day.',
    ui: {
      app: 'Markdown editor', file: 'File name', unsaved: 'Unsaved changes', home: 'Free tools',
      view: 'View', edit: 'Edit', split: 'Split', preview: 'Preview',
      open: 'Open', save: 'Save', copyEmail: 'Copy for email', copyMore: 'More ways to copy', more: 'More',
      copyHtml: 'Copy HTML', copyMd: 'Copy Markdown', newDoc: 'New document', saveAs: 'Save as…', exportHtml: 'Download HTML', exportPdf: 'Save as PDF…',
      sync: 'Sync scrolling', focus: 'Focus mode', theme: 'Theme', auto: 'Auto', light: 'Light', dark: 'Dark', keys: 'Keyboard shortcuts',
      editor: 'Markdown source', previewLabel: 'Preview', resize: 'Resize the editor and preview',
      drop: 'Drop a Markdown file to open it', about: 'About and help',
      untitled: 'Untitled', welcome: WELCOME.en,
      words: { one: '{n} word', other: '{n} words' }, chars: { one: '{n} character', other: '{n} characters' }, read: '{n} min read', selection: 'Selected: {s}',
      pos: 'Ln {l}, Col {c}', savedLocal: 'Saved in this browser', savedDisk: 'Saved to {name}', dirtyDisk: 'Unsaved changes in {name}',
      opened: 'Opened {name}', undoHint: '{mod}Z brings the previous text back.', saved: 'Saved to {name}', downloaded: 'Downloaded {name}',
      downloadNote: 'This browser saves by downloading. Chrome and Edge save straight back to the same file.',
      copiedEmail: 'Copied. Paste it into Gmail, Outlook or Slack.', copiedHtml: 'HTML copied', copiedMd: 'Markdown copied', copiedCode: 'Code copied', copyFail: 'Could not copy. Select the preview and press {mod}C.',
      newDone: 'New document. {mod}Z brings the old text back.', notText: 'That does not look like a text file.', openFail: 'Could not open the file.', saveFail: 'Could not save the file.',
      renamed: 'Renamed. Save asks where to put {name}.', focusHint: 'Focus mode. Esc to leave.', copyCode: 'Copy',
      bold: 'Bold', italic: 'Italic', loading: 'Loading the editor…', diagram: 'Diagram', diagramError: 'This diagram has an error:'
    },
    keysH: 'Keyboard shortcuts',
    keys: [
      ['{mod}S', 'Save (to the same file once it has one)'], ['{mod}⇧S', 'Save as'], ['{mod}O', 'Open a file'], ['{mod}⇧E', 'Copy for email'],
      ['{alt}1 / 2 / 3', 'Edit, Split, Preview'], ['{mod}⇧F', 'Focus mode'], ['{mod}B / {mod}I', 'Bold, italic'], ['F1', 'Every command'],
      ['{mod}F / {mod}H', 'Find, replace'], ['{mod}D', 'Select the next match'], ['{alt}↑ / ↓', 'Move the line'], ['Esc', 'Leave focus mode']
    ],
    close: 'Close',
    howH: 'How to use it',
    steps: [
      ['Write or open', 'Type in the editor, paste text, press **Open**, or drag a `.md` file onto the page. The preview follows as you type and scrolls with you.'],
      ['Save to your disk', 'The first **Save** asks where to put the file and suggests a name from your first heading. After that **⌘S** (Ctrl+S) writes to the same file, without a dialog.'],
      ['Send it', '**Copy for email** puts formatted text on the clipboard for Gmail, Outlook, Apple Mail, Slack, Google Docs or Notion. Or copy the HTML, download an HTML file, or save a PDF.']
    ],
    start: 'Start writing',
    usesH: 'What it is good for',
    uses: [
      ['Daily notes', 'Keep one `notes.md` and open it each morning. Every **Save** goes to that file on your disk, where your backups and sync already are.'],
      ['Email drafts', 'Draft a long email with headings and lists, read it once in the preview, then **Copy for email** and paste into Gmail, Outlook or Apple Mail.'],
      ['Long Slack messages', 'Write it here first, where Enter adds a line instead of sending. Lists, links and code blocks paste into Slack formatted.'],
      ['README files and docs', 'Preview a `README.md` with GitHub Flavored Markdown: tables, task lists, footnotes, highlighted code and Mermaid diagrams.']
    ],
    saveH: 'Saving works like a desktop app',
    saveP: [
      'In Chrome, Edge, Opera and other Chromium browsers the editor uses the File System Access API. When you open or save a file, the browser lets the page write to that one file, and nothing else. A dot next to the name means there are changes not yet on disk. The browser remembers the file, so after a reload the next Save asks once for permission and writes to it again.',
      'Safari and Firefox do not offer that API yet. There **Open** reads a file and **Save** downloads a copy, usually into Downloads.',
      'On top of that, everything you type is kept in this browser (IndexedDB) and comes back when you return, even if you never saved. It stays on this device and is never sent anywhere.'
    ],
    copyH: 'Copy for email, Slack and Docs',
    copyP: 'Email apps ignore stylesheets, so pasting from most preview sites loses headings and spacing, or brings in odd fonts. **Copy for email** writes every style inline, with sizes relative to your own email font and no font or text colour of its own, so the text blends into your message. Task boxes become ☐ and ☑, diagrams become images, and math shows as its TeX. A plain-text copy goes along for apps that do not take formatting.',
    cheatH: 'Markdown cheat sheet',
    cheatHead: ['You type', 'You get'],
    cheat: [
      [['# Heading', '## Heading', '###### Heading'], 'Headings, level 1 to 6'],
      [['**bold**', '*italic*', '~~strike~~'], 'Bold, italic and struck-through text'],
      [['[text](https://example.com)'], 'A link'],
      [['![alt text](image.png)'], 'An image'],
      [['- item', '1. item'], 'Bulleted and numbered lists; Enter continues them'],
      [['- [ ] task', '- [x] done'], 'A task list; tick the boxes in the preview'],
      [['> quote'], 'A quote'],
      [['`code`'], 'Inline code'],
      [['```js'], 'A code block highlighted for that language, closed by three backticks'],
      [['| a | b |', '|---|---|'], 'A table: a header row, a divider, then rows'],
      [['text[^1]', '[^1]: note'], 'A footnote'],
      [['$E=mc^2$', '$$ … $$'], 'Math, inline or on its own line (KaTeX)'],
      [['```mermaid'], 'A diagram: flowchart, sequence, Gantt, pie and more'],
      [['<details>'], 'A section that opens on click'],
      [['---'], 'A horizontal line']
    ],
    faq: [
      { q: 'What is Markdown?', a: 'Markdown is a way to write formatted text as plain text. A line starting with `#` becomes a heading, words between `**` become bold, and lines starting with `-` become a list. The file stays readable as it is, and apps turn it into clean HTML. README files, notes apps, Slack, GitHub and most documentation use it.' },
      { q: 'Is this Markdown editor free?', a: 'Yes. No account, no ads, no paid tier, no limits. I built it for myself and keep it up for everyone.' },
      { q: 'Is my text uploaded anywhere?', a: 'No. The preview, saving, copying and exporting all happen in your browser. Your draft is kept in this browser’s own storage (IndexedDB) so it survives a closed tab, and you can clear it with **New document** or by clearing site data.' },
      { q: 'How do I save to the same file every time?', a: 'Use Chrome, Edge or another Chromium browser. Open the file with **Open** (or drag it in), or press **Save** once and pick a place. From then on **⌘S** (Ctrl+S on Windows) writes to that file without asking. **Save as** picks a new file.' },
      { q: 'Why does Safari or Firefox download the file instead?', a: 'They do not support the File System Access API that lets a page write to a file on your disk. In those browsers **Save** downloads the current version. Your draft is still saved in the browser as you type.' },
      { q: 'How do I paste Markdown into Gmail with formatting?', a: 'Write in the editor, press **Copy for email** (⌘⇧E, or Ctrl+Shift+E on Windows), and paste into the Gmail compose window. Headings, bold, lists, links, tables and code keep their look. The same works in Outlook, Apple Mail, Slack, Google Docs and Notion.' },
      { q: 'Which Markdown does it support?', a: 'CommonMark plus GitHub extensions: tables, task lists, strikethrough, autolinks and footnotes, and HTML such as `<details>` or `<kbd>`. Code blocks are highlighted for about 80 languages. Math uses KaTeX, diagrams use Mermaid.' },
      { q: 'How do I convert Markdown to PDF?', a: 'Write or open your Markdown, then choose **Save as PDF** in the **⋯** menu. Your browser’s print dialog opens with only the preview on the page; pick Save as PDF as the destination. Headings, tables, code and diagrams keep their layout, and short tables and code blocks are kept on one page.' },
      { q: 'How do I convert Markdown to HTML?', a: '**Download HTML** in the **⋯** menu saves a standalone `.html` file with the styles included. **Copy HTML**, under the arrow next to Copy for email, puts clean HTML on the clipboard for a website or a CMS.' },
      { q: 'Does it work offline?', a: 'Once the page has loaded you can keep writing, saving and copying without internet. Math and diagrams load the first time a document uses them, so that first time needs a connection.' },
      { q: 'Why the VS Code editor?', a: 'It is Monaco, the editor inside VS Code, so multiple cursors, find and replace, the command palette (F1), moving lines with Alt+arrows and the rest of those shortcuts work the same. ' },
      { q: 'Does it work on a phone or tablet?', a: 'Yes. On a phone the editor and the preview each take the whole screen; switch with **Edit** and **Preview** at the top. The editor uses a larger font there so the page does not zoom while you type, and your draft is saved as you go. On iPhone and iPad **Save** downloads the file.' },
      { q: 'Are images in the preview safe?', a: 'Images you link to load from their own sites, like on any web page. Scripts never run: everything the preview shows is cleaned by DOMPurify first, so a Markdown file from someone else cannot run code in this page.' }
    ]
  },
  pl: {
    title: 'Edytor Markdown online z podglądem na żywo: za darmo, zapis na dysk',
    ogTitle: 'Edytor Markdown z podglądem, który zapisuje do prawdziwego pliku',
    metaDescription: 'Darmowy edytor Markdown online z podglądem na żywo. Zapis plików .md prosto na dysk, kopiowanie z formatowaniem do Gmaila i Slacka, eksport do PDF i HTML.',
    crumb: 'Edytor Markdown',
    h1: 'Edytor Markdown online z podglądem na żywo',
    lead: 'Darmowy edytor Markdown online: piszesz w Monaco, edytorze z VS Code, a obok na żywo zmienia się podgląd w stylu GitHuba. **Zapisz** zapisuje zmiany w tym samym pliku `.md` na dysku, jak program na komputer, a **Kopiuj do maila** wkleja tekst do Gmaila, Outlooka albo Slacka razem z formatowaniem. Bez rejestracji, a to, co piszesz, nie opuszcza przeglądarki.',
    przemo: 'Piszę w Markdown cały dzień: notatki z rozmów, szkice maili, długie wiadomości na Slacku, które chcę przeczytać jeszcze raz przed wysłaniem. Ciągle otwierałem tę samą stronę z podglądem. Prosta, działa, ale za każdym razem: pobierz, znajdź plik, zmień nazwę, a skopiowany do Gmaila tekst gubił formatowanie.\n\nZrobiłem więc edytor, jakiego sam chciałem. Edytor z VS Code, bo palce go znają. Zapis do tego samego pliku. Przycisk do kopiowania zrobiony pod maile. I biało, cicho, nic więcej na ekranie. Używam go codziennie.',
    ui: {
      app: 'Edytor Markdown', file: 'Nazwa pliku', unsaved: 'Niezapisane zmiany', home: 'Darmowe narzędzia',
      view: 'Widok', edit: 'Edycja', split: 'Obok siebie', preview: 'Podgląd',
      open: 'Otwórz', save: 'Zapisz', copyEmail: 'Kopiuj do maila', copyMore: 'Inne sposoby kopiowania', more: 'Więcej',
      copyHtml: 'Kopiuj HTML', copyMd: 'Kopiuj Markdown', newDoc: 'Nowy dokument', saveAs: 'Zapisz jako…', exportHtml: 'Pobierz HTML', exportPdf: 'Zapisz jako PDF…',
      sync: 'Wspólne przewijanie', focus: 'Tryb skupienia', theme: 'Motyw', auto: 'Automatyczny', light: 'Jasny', dark: 'Ciemny', keys: 'Skróty klawiszowe',
      editor: 'Tekst w Markdown', previewLabel: 'Podgląd', resize: 'Zmień szerokość edytora i podglądu',
      drop: 'Upuść plik Markdown, żeby go otworzyć', about: 'Opis i pomoc',
      untitled: 'Bez tytułu', welcome: WELCOME.pl,
      words: { one: '{n} słowo', few: '{n} słowa', many: '{n} słów', other: '{n} słowa' }, chars: { one: '{n} znak', few: '{n} znaki', many: '{n} znaków', other: '{n} znaku' },
      read: '{n} min czytania', selection: 'Zaznaczone: {s}',
      pos: 'Wiersz {l}, kolumna {c}', savedLocal: 'Zapisane w tej przeglądarce', savedDisk: 'Zapisane w {name}', dirtyDisk: 'Niezapisane zmiany w {name}',
      opened: 'Otwarto {name}', undoHint: '{mod}Z przywraca poprzedni tekst.', saved: 'Zapisano w {name}', downloaded: 'Pobrano {name}',
      downloadNote: 'Ta przeglądarka zapisuje przez pobieranie. Chrome i Edge zapisują od razu do tego samego pliku.',
      copiedEmail: 'Skopiowane. Wklej do Gmaila, Outlooka albo Slacka.', copiedHtml: 'Skopiowano HTML', copiedMd: 'Skopiowano Markdown', copiedCode: 'Skopiowano kod', copyFail: 'Nie udało się skopiować. Zaznacz podgląd i naciśnij {mod}C.',
      newDone: 'Nowy dokument. {mod}Z przywraca poprzedni tekst.', notText: 'To nie wygląda na plik tekstowy.', openFail: 'Nie udało się otworzyć pliku.', saveFail: 'Nie udało się zapisać pliku.',
      renamed: 'Zmieniono nazwę. Zapisz zapyta, gdzie umieścić {name}.', focusHint: 'Tryb skupienia. Esc, żeby wyjść.', copyCode: 'Kopiuj',
      bold: 'Pogrubienie', italic: 'Kursywa', loading: 'Ładuję edytor…', diagram: 'Diagram', diagramError: 'Ten diagram ma błąd:'
    },
    keysH: 'Skróty klawiszowe',
    keys: [
      ['{mod}S', 'Zapisz (do tego samego pliku, gdy już go ma)'], ['{mod}⇧S', 'Zapisz jako'], ['{mod}O', 'Otwórz plik'], ['{mod}⇧E', 'Kopiuj do maila'],
      ['{alt}1 / 2 / 3', 'Edycja, obok siebie, podgląd'], ['{mod}⇧F', 'Tryb skupienia'], ['{mod}B / {mod}I', 'Pogrubienie, kursywa'], ['F1', 'Wszystkie polecenia'],
      ['{mod}F / {mod}H', 'Znajdź, zamień'], ['{mod}D', 'Zaznacz kolejne wystąpienie'], ['{alt}↑ / ↓', 'Przesuń wiersz'], ['Esc', 'Wyjdź z trybu skupienia']
    ],
    close: 'Zamknij',
    howH: 'Jak z niego korzystać',
    steps: [
      ['Pisz albo otwórz plik', 'Pisz w edytorze, wklej tekst, naciśnij **Otwórz** albo przeciągnij plik `.md` na stronę. Podgląd zmienia się na bieżąco i przewija się razem z tekstem.'],
      ['Zapisz na dysku', 'Pierwsze **Zapisz** pyta, gdzie umieścić plik, i podpowiada nazwę z pierwszego nagłówka. Potem **⌘S** (Ctrl+S) zapisuje do tego samego pliku, bez okna.'],
      ['Wyślij', '**Kopiuj do maila** wrzuca do schowka sformatowany tekst dla Gmaila, Outlooka, Apple Mail, Slacka, Dokumentów Google albo Notion. Możesz też skopiować HTML, pobrać plik HTML albo zapisać PDF.']
    ],
    start: 'Zacznij pisać',
    usesH: 'Do czego się przydaje',
    uses: [
      ['Codzienne notatki', 'Trzymaj jeden plik `notatki.md` i otwieraj go każdego ranka. Każde **Zapisz** trafia do tego pliku na dysku, tam gdzie już masz kopie zapasowe i synchronizację.'],
      ['Szkice maili', 'Napisz długi mail z nagłówkami i listami, przeczytaj go raz w podglądzie, a potem **Kopiuj do maila** i wklej do Gmaila, Outlooka albo Apple Mail.'],
      ['Długie wiadomości na Slacku', 'Napisz je najpierw tutaj, gdzie Enter dodaje wiersz zamiast wysyłać. Listy, linki i bloki kodu wklejają się do Slacka sformatowane.'],
      ['Pliki README i dokumentacja', 'Podgląd `README.md` z GitHub Flavored Markdown: tabele, listy zadań, przypisy, kolorowany kod i diagramy Mermaid.']
    ],
    saveH: 'Zapis działa jak w programie na komputer',
    saveP: [
      'W Chrome, Edge, Operze i innych przeglądarkach opartych na Chromium edytor korzysta z File System Access API. Gdy otwierasz albo zapisujesz plik, przeglądarka pozwala stronie zapisywać do tego jednego pliku i do niczego więcej. Kropka przy nazwie znaczy, że są zmiany, których jeszcze nie ma na dysku. Przeglądarka pamięta plik, więc po odświeżeniu strony następne Zapisz raz zapyta o zgodę i znowu zapisze do niego.',
      'Safari i Firefox jeszcze tego nie obsługują. Tam **Otwórz** wczytuje plik, a **Zapisz** pobiera kopię, zwykle do folderu Pobrane.',
      'Do tego wszystko, co piszesz, zostaje w tej przeglądarce (IndexedDB) i wraca, gdy tu wrócisz, nawet bez zapisywania. Zostaje na tym urządzeniu i nigdzie nie jest wysyłane.'
    ],
    copyH: 'Kopiowanie do maila, Slacka i dokumentów',
    copyP: 'Programy pocztowe ignorują arkusze stylów, więc tekst wklejony z większości stron z podglądem gubi nagłówki i odstępy albo przynosi dziwne czcionki. **Kopiuj do maila** zapisuje każdy styl w samym tekście, z rozmiarami liczonymi od czcionki Twojego maila i bez własnej czcionki czy koloru tekstu, więc tekst wtapia się w wiadomość. Pola zadań zmieniają się w ☐ i ☑, diagramy w obrazki, a wzory pokazują się jako TeX. Do tego idzie wersja bez formatowania dla programów, które go nie przyjmują.',
    cheatH: 'Ściągawka Markdown',
    cheatHead: ['Piszesz', 'Dostajesz'],
    cheat: [
      [['# Nagłówek', '## Nagłówek', '###### Nagłówek'], 'Nagłówki, poziomy od 1 do 6'],
      [['**pogrubienie**', '*kursywa*', '~~skreślenie~~'], 'Pogrubienie, kursywa i przekreślenie'],
      [['[tekst](https://example.com)'], 'Link'],
      [['![opis](obraz.png)'], 'Obrazek'],
      [['- punkt', '1. punkt'], 'Listy wypunktowane i numerowane; Enter je kontynuuje'],
      [['- [ ] zadanie', '- [x] zrobione'], 'Lista zadań; pola odhaczysz w podglądzie'],
      [['> cytat'], 'Cytat'],
      [['`kod`'], 'Kod w tekście'],
      [['```js'], 'Blok kodu kolorowany dla danego języka, zamykany trzema grawisami'],
      [['| a | b |', '|---|---|'], 'Tabela: wiersz nagłówka, linia podziału, potem wiersze'],
      [['tekst[^1]', '[^1]: przypis'], 'Przypis'],
      [['$E=mc^2$', '$$ … $$'], 'Wzór w tekście albo w osobnym wierszu (KaTeX)'],
      [['```mermaid'], 'Diagram: schemat blokowy, sekwencja, Gantt, wykres kołowy i inne'],
      [['<details>'], 'Sekcja rozwijana po kliknięciu'],
      [['---'], 'Pozioma linia']
    ],
    faq: [
      { q: 'Co to jest Markdown?', a: 'Markdown to sposób pisania sformatowanego tekstu zwykłym tekstem. Wiersz zaczynający się od `#` staje się nagłówkiem, słowa między `**` są pogrubione, a wiersze zaczynające się od `-` tworzą listę. Plik da się czytać bez żadnego programu, a aplikacje zamieniają go w czysty HTML. Używają go pliki README, aplikacje do notatek, Slack, GitHub i większość dokumentacji.' },
      { q: 'Czy ten edytor Markdown jest darmowy?', a: 'Tak. Bez konta, bez reklam, bez płatnej wersji i bez limitów. Zrobiłem go dla siebie i trzymam dla wszystkich.' },
      { q: 'Czy mój tekst jest gdzieś wysyłany?', a: 'Nie. Podgląd, zapis, kopiowanie i eksport dzieją się w przeglądarce. Szkic zostaje w pamięci tej przeglądarki (IndexedDB), więc przetrwa zamknięcie karty; usuniesz go przyciskiem **Nowy dokument** albo czyszcząc dane strony.' },
      { q: 'Jak zapisywać za każdym razem do tego samego pliku?', a: 'Użyj Chrome, Edge albo innej przeglądarki opartej na Chromium. Otwórz plik przyciskiem **Otwórz** (albo go przeciągnij) lub raz naciśnij **Zapisz** i wybierz miejsce. Od tej chwili **⌘S** (Ctrl+S w Windows) zapisuje do tego pliku bez pytania. **Zapisz jako** wybiera nowy plik.' },
      { q: 'Dlaczego Safari albo Firefox pobiera plik?', a: 'Nie obsługują File System Access API, które pozwala stronie zapisywać do pliku na dysku. W tych przeglądarkach **Zapisz** pobiera aktualną wersję. Szkic i tak zapisuje się w przeglądarce na bieżąco.' },
      { q: 'Jak wkleić Markdown do Gmaila z formatowaniem?', a: 'Napisz tekst w edytorze, naciśnij **Kopiuj do maila** (⌘⇧E, w Windows Ctrl+Shift+E) i wklej w oknie nowej wiadomości w Gmailu. Nagłówki, pogrubienia, listy, linki, tabele i kod zachowują wygląd. Tak samo działa w Outlooku, Apple Mail, Slacku, Dokumentach Google i Notion.' },
      { q: 'Jaki Markdown obsługuje?', a: 'CommonMark z rozszerzeniami GitHuba: tabele, listy zadań, przekreślenie, automatyczne linki i przypisy, a także HTML, na przykład `<details>` albo `<kbd>`. Bloki kodu są kolorowane dla około 80 języków. Wzory obsługuje KaTeX, diagramy Mermaid.' },
      { q: 'Jak zamienić Markdown na PDF?', a: 'Napisz albo otwórz tekst w Markdown i wybierz **Zapisz jako PDF** w menu **⋯**. Otworzy się okno drukowania przeglądarki z samym podglądem; jako drukarkę wybierz zapis do PDF. Nagłówki, tabele, kod i diagramy zachowują układ, a krótkie tabele i bloki kodu nie są dzielone między strony.' },
      { q: 'Jak zamienić Markdown na HTML?', a: '**Pobierz HTML** w menu **⋯** zapisuje samodzielny plik `.html` razem ze stylami. **Kopiuj HTML**, pod strzałką obok Kopiuj do maila, wrzuca czysty HTML do schowka, gotowy na stronę albo do CMS-a.' },
      { q: 'Czy działa bez internetu?', a: 'Po załadowaniu strony możesz dalej pisać, zapisywać i kopiować bez internetu. Wzory i diagramy ładują się za pierwszym razem, gdy dokument ich używa, więc wtedy potrzebne jest połączenie.' },
      { q: 'Dlaczego edytor z VS Code?', a: 'To Monaco, edytor z VS Code, więc wiele kursorów, znajdź i zamień, paleta poleceń (F1), przesuwanie wierszy Alt+strzałkami i reszta tych skrótów działa tak samo. ' },
      { q: 'Czy działa na telefonie i tablecie?', a: 'Tak. Na telefonie edytor i podgląd zajmują cały ekran; przełączasz je przyciskami **Edycja** i **Podgląd** na górze. Edytor ma tam większą czcionkę, żeby strona nie powiększała się podczas pisania, a szkic zapisuje się na bieżąco. Na iPhonie i iPadzie **Zapisz** pobiera plik.' },
      { q: 'Czy obrazki w podglądzie są bezpieczne?', a: 'Obrazki, do których linkujesz, ładują się z ich stron, jak na każdej stronie internetowej. Skrypty nigdy się nie uruchamiają: wszystko, co pokazuje podgląd, najpierw czyści DOMPurify, więc plik Markdown od kogoś innego nie uruchomi kodu na tej stronie.' }
    ]
  }
};
export const COPY = C;

/* Line icons, 24-unit grid, drawn with currentColor. */
const ic = (d, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const I = {
  open: ic('<path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2h7.4a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>'),
  save: ic('<path d="M12 4v10m0 0-4-4m4 4 4-4M5 16.5v1.5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-1.5"/>'),
  copy: ic('<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>'),
  chev: ic('<path d="m7 10 5 5 5-5"/>', 16),
  more: ic('<circle cx="5.5" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.2" fill="currentColor" stroke="none"/>'),
  edit: ic('<path d="M4 7h16M4 12h10M4 17h13"/>', 16),
  split: ic('<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M12 5v14"/>', 16),
  eye: ic('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>', 16),
  down: ic('<path d="M12 5v14m0 0-5-5m5 5 5-5"/>', 14)
};

/* The page shows the Windows and Linux form of each shortcut; app.mjs swaps in ⌘ ⌥ on a Mac. */
const kbd = (s) => keyLabel(s).split(' ').map((p) => (/^[/…]$/.test(p) ? p : `<kbd>${esc(p)}</kbd>`)).join(' ');

function surface(lang, T, U) {
  const item = (cmd, label, key = '', extra = '') => `<button type="button" role="menuitem" class="md-mi" data-cmd="${cmd}"${extra}><span>${esc(label)}</span>${key ? `<span class="md-key" data-key="${esc(key)}"></span>` : ''}</button>`;
  const radio = (cmd, label) => `<button type="button" role="menuitemradio" class="md-mi" data-cmd="${cmd}" aria-checked="false"><span>${esc(label)}</span></button>`;
  return `<section class="md-app" id="md-app" data-view="split" aria-label="${esc(U.app)}">
  <header class="md-bar">
    <div class="md-file">
      <a class="md-home" href="/${HUB[lang]}" title="${esc(HUB_NAME[lang])}" aria-label="${esc(U.home)}">${iconSvg(ID, 26)}</a>
      <label class="sr" for="md-name">${esc(U.file)}</label>
      <input id="md-name" class="md-name" value="${esc(U.untitled)}.md" spellcheck="false" autocomplete="off" enterkeyhint="done">
      <span class="md-dirty" id="md-dirty" role="img" aria-label="${esc(U.unsaved)}" title="${esc(U.unsaved)}" hidden></span>
    </div>
    <div class="md-views" role="radiogroup" aria-label="${esc(U.view)}">
      <button type="button" role="radio" class="md-view" data-view="edit" aria-checked="false" data-key="Alt+1">${I.edit}<span>${esc(U.edit)}</span></button>
      <button type="button" role="radio" class="md-view md-view-split" data-view="split" aria-checked="true" data-key="Alt+2">${I.split}<span>${esc(U.split)}</span></button>
      <button type="button" role="radio" class="md-view" data-view="preview" aria-checked="false" data-key="Alt+3">${I.eye}<span>${esc(U.preview)}</span></button>
    </div>
    <div class="md-actions">
      <button type="button" class="md-btn" data-cmd="open" data-key="Mod+O">${I.open}<span>${esc(U.open)}</span></button>
      <button type="button" class="md-btn" data-cmd="save" data-key="Mod+S">${I.save}<span>${esc(U.save)}</span></button>
      <div class="md-split-btn">
        <button type="button" class="md-btn md-primary" data-cmd="copyEmail" data-key="Mod+Shift+E">${I.copy}<span>${esc(U.copyEmail)}</span></button>
        <button type="button" class="md-btn md-primary md-caret" id="md-copy-more" aria-haspopup="menu" aria-expanded="false" aria-controls="md-copy-menu" aria-label="${esc(U.copyMore)}">${I.chev}</button>
        <div class="md-menu" id="md-copy-menu" role="menu" aria-label="${esc(U.copyMore)}" hidden>
          ${item('copyEmail', U.copyEmail, 'Mod+Shift+E')}
          ${item('copyHtml', U.copyHtml)}
          ${item('copyMd', U.copyMd)}
        </div>
      </div>
      <button type="button" class="md-btn md-icon" id="md-more" aria-haspopup="menu" aria-expanded="false" aria-controls="md-more-menu" aria-label="${esc(U.more)}" title="${esc(U.more)}">${I.more}</button>
      <div class="md-menu md-menu-end" id="md-more-menu" role="menu" aria-label="${esc(U.more)}" hidden>
        ${item('newDoc', U.newDoc)}
        ${item('open', U.open + '…', 'Mod+O')}
        ${item('saveAs', U.saveAs, 'Mod+Shift+S')}
        <div class="md-sep" role="separator"></div>
        ${item('exportHtml', U.exportHtml)}
        ${item('exportPdf', U.exportPdf)}
        <div class="md-sep" role="separator"></div>
        <button type="button" role="menuitemcheckbox" class="md-mi" data-cmd="sync" aria-checked="true"><span>${esc(U.sync)}</span></button>
        <button type="button" role="menuitemcheckbox" class="md-mi" data-cmd="focus" aria-checked="false"><span>${esc(U.focus)}</span><span class="md-key" data-key="Mod+Shift+F"></span></button>
        <div class="md-sep" role="separator"></div>
        <p class="md-mlabel" id="md-theme-label">${esc(U.theme)}</p>
        <div role="group" aria-labelledby="md-theme-label" class="md-theme">
          ${radio('theme-auto', U.auto)}${radio('theme-light', U.light)}${radio('theme-dark', U.dark)}
        </div>
        <div class="md-sep" role="separator"></div>
        ${item('keys', U.keys)}
      </div>
    </div>
  </header>
  <div class="md-panes" id="md-panes">
    <div class="md-editor" id="md-editor">
      <textarea id="md-text" class="md-text" aria-label="${esc(U.editor)}" spellcheck="true" autocapitalize="sentences" placeholder="${esc(U.loading)}"></textarea>
    </div>
    <div class="md-gutter" id="md-gutter" role="separator" aria-orientation="vertical" aria-label="${esc(U.resize)}" aria-controls="md-editor" aria-valuemin="20" aria-valuemax="80" aria-valuenow="50" tabindex="0"></div>
    <div class="md-preview" id="md-preview" tabindex="0" role="region" aria-label="${esc(U.previewLabel)}"><article class="md-doc" id="md-doc" lang="${lang}"></article></div>
  </div>
  <footer class="md-status">
    <span class="md-stat" id="md-stats" aria-live="off"></span>
    <span class="md-stat md-pos" id="md-pos"></span>
    <span class="md-stat md-saved" id="md-saved" data-state="local">${esc(U.savedLocal)}</span>
    <a class="md-about" href="#content">${esc(U.about)} ${I.down}</a>
  </footer>
  <div class="md-drop" id="md-drop" hidden><p>${esc(U.drop)}</p></div>
  <dialog class="md-dialog" id="md-keys" aria-labelledby="md-keys-h">
    <form method="dialog">
      <h2 id="md-keys-h">${esc(T.keysH)}</h2>
      <dl class="md-keylist">${T.keys.map(([k, v]) => `<div><dt data-keys="${esc(k)}">${kbd(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <button class="md-btn md-primary" value="close">${esc(T.close)}</button>
    </form>
  </dialog>
</section>`;
}

function body(lang, T) {
  return `
<section aria-labelledby="how"><h2 id="how">${esc(T.howH)}</h2>
  <ol class="md-steps">${T.steps.map(([h, p]) => `<li><h3>${esc(h)}</h3><p>${inline(p)}</p></li>`).join('')}</ol>
  <p><a class="btn btn-primary" href="#md-app" data-md-start>${esc(T.start)} ↑</a></p>
</section>

<section aria-labelledby="uses"><h2 id="uses">${esc(T.usesH)}</h2>
  <ul class="md-uses">${T.uses.map(([h, p]) => `<li><h3>${esc(h)}</h3><p>${inline(p)}</p></li>`).join('')}</ul>
</section>

<section aria-labelledby="saving"><h2 id="saving">${esc(T.saveH)}</h2>
  ${T.saveP.map((p) => `<p>${inline(p)}</p>`).join('\n  ')}
</section>

<section aria-labelledby="copying"><h2 id="copying">${esc(T.copyH)}</h2>
  <p>${inline(T.copyP)}</p>
</section>

<section aria-labelledby="cheat"><h2 id="cheat">${esc(T.cheatH)}</h2>
  <div class="table-wrap" role="region" aria-label="${esc(T.cheatH + (lang === 'pl' ? ': tabela' : ': table'))}" tabindex="0"><table class="md-cheat">
    <thead><tr>${T.cheatHead.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${T.cheat.map(([src, b]) => `<tr><td class="md-src">${src.map((c) => `<code>${esc(c)}</code>`).join(' ')}</td><td>${inline(b)}</td></tr>`).join('')}</tbody>
  </table></div>
</section>

<section aria-labelledby="keys"><h2 id="keys">${esc(T.keysH)}</h2>
  <div class="table-wrap" role="region" aria-label="${esc(T.keysH + (lang === 'pl' ? ': tabela' : ': table'))}" tabindex="0"><table class="md-cheat md-keytable">
    <tbody>${T.keys.map(([k, v]) => `<tr><td class="md-keys" data-keys="${esc(k)}">${kbd(k)}</td><td>${esc(v)}</td></tr>`).join('')}</tbody>
  </table></div>
</section>`;
}

export function render({ lang, wersja, updated }) {
  const T = C[lang], U = T.ui;
  const path = { en: sciezka(ID, 'en'), pl: sciezka(ID, 'pl') };
  const url = BAZA + '/' + path[lang];
  const ld = [
    { '@context': 'https://schema.org', '@type': 'WebPage', '@id': url, url, name: T.title, description: T.metaDescription, inLanguage: lang, mainEntity: { '@id': url + '#app' }, about: { '@type': 'Thing', name: 'Markdown' } },
    { ...webApp({ id: ID, lang, url, C: T }), featureList: (lang === 'pl'
      ? ['Edytor Monaco (VS Code)', 'Podgląd na żywo z GitHub Flavored Markdown', 'Zapis do tego samego pliku na dysku (File System Access API)', 'Kopiowanie z formatowaniem do maila i Slacka', 'Eksport do HTML i PDF', 'Wzory KaTeX i diagramy Mermaid', 'Autozapis w przeglądarce', 'Działa na telefonach i tabletach']
      : ['Monaco (VS Code) editor', 'Live GitHub Flavored Markdown preview', 'Save to the same file on disk (File System Access API)', 'Copy formatted text for email and Slack', 'Export to HTML and PDF', 'KaTeX math and Mermaid diagrams', 'Autosave in the browser', 'Works on phones and tablets']) },
    faqLd(T.faq)
  ];
  const v = '?v=' + wersja;
  return shell({
    id: ID, layout: 'surface', lang, wersja, path, C: T, ld, updated,
    surface: surface(lang, T, U), body: body(lang, T),
    styles: [`${ID}/style.css`, `${ID}/preview.css`], scripts: [`${ID}/app.mjs`],
    themeColor: '#ffffff',
    headExtra: `<link rel="modulepreload" href="${ASSETY}/${ID}/vendor/md.js${v}">\n<link rel="preload" href="${ASSETY}/${ID}/vendor/monaco.css${v}" as="style">\n<script type="application/json" id="i18n">${JSON.stringify({ lang, version: wersja, ...U }).replace(/</g, '\\u003c')}</script>`
  });
}

export const llms = (lang) => `${TOOLS[ID].name[lang]}: ${BAZA}/${sciezka(ID, lang)}`;
