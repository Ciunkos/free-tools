/* Send files: copy (EN, PL), the first screen (pick, share a link and QR code, preview, progress) and the page below.
   Client: app.mjs (+ protocol.mjs, transfer.mjs, peer.mjs, signal.mjs, crypto.mjs, codes.mjs, pick.mjs, save.mjs,
   icons.mjs, vendor/). The Worker's side: edge/transfer-room*.mjs and edge/turn.mjs. */
import { esc, inline } from '../../src/html.mjs';
import { BAZA, TOOLS, HUB, HUB_NAME, sciezka, innyLang } from '../../src/meta.mjs';
import { shell, faqLd, webApp, i18nScript } from '../../src/shell.mjs';
import { GLYPH } from './icons.mjs';

export const ID = 'send-files';

const C = {
  en: {
    title: 'Send Files Between Devices: Free, No Upload, No Sign-Up',
    ogTitle: 'Send files and folders straight to another device',
    metaDescription: 'Send files and whole folders from a computer or phone straight to another device with a link or QR code. Nothing is uploaded. No account, no size limit.',
    crumb: 'Send files',
    h1: 'Send files to another device',
    big: 'Send files and folders straight to another device.',
    lead: 'Pick files or a whole folder, open the link or scan the QR code on the other device, and the files go straight there over an encrypted connection. Nothing is uploaded to a server, there is no account and no size limit. Phone to computer, computer to computer, any browser.',
    przemo: 'I set up a new laptop and wanted my whole projects folder on it. Every option meant uploading gigabytes to someone’s cloud and downloading them again, finding a USB stick, or hoping AirDrop works between two different systems. The small things were worse: I take a screenshot on my phone and send it to myself on Slack, only to get it onto the computer on my desk.\n\nSo I built this. Pick a folder, scan the code with the other device, done. The files go from one browser straight to the other, at full Wi-Fi speed when both are at home, and never sit on anyone’s server. I use it for screenshots every day.',
    more: 'How it works ↓',
    ui: {
      dropHere: 'Drop to send', chooseFiles: 'Choose files', chooseFolder: 'Choose a folder',
      hint: 'or drop them anywhere, or paste a screenshot', hintTouch: 'Photos, videos, any files',
      receive: 'Receive on this device instead', manual: 'Connect with codes, no server',
      private: 'Straight from this browser to the other one, encrypted. Never uploaded.',
      clutter: 'Skip system files (.DS_Store, Thumbs.db)',
      openOther: 'Open this on the other device', openOtherReceive: 'Send files to this device',
      openSub: 'Scan the code with the other device’s camera, or send yourself the link.',
      openSubReceive: 'Scan the code with your phone’s camera, pick files there, and they arrive here.', openSubReceiveTouch: 'Scan this code with the other device’s camera, or share the link with it. Files picked there arrive here.',
      link: 'Link to this transfer', copy: 'Copy link', copied: 'Link copied', share: 'Share',
      waiting: 'Waiting for the other device. Keep this page open.',
      waitingReceive: 'Waiting for files. Keep this page open.',
      connecting: 'Connecting…', connectingTo: 'Connecting to {device}…', reconnecting: 'Connection dropped. Reconnecting…',
      retrying: 'Still connecting. Trying another way…',
      cantConnect: 'These two devices could not connect. Put both on the same Wi-Fi or turn off a VPN, then try again.', tryAgain: 'Try again',
      relayBudget: 'The relay is not available right now ({when}). Put both devices on the same Wi-Fi and try again.',
      relayLimit: 'This link has used up its relay allowance. Put both devices on the same Wi-Fi, or start a new link.',
      relayLater: 'later', tooBigRelay: 'Over a relay, at most {size} can be sent. Put both devices on the same network for bigger transfers.',
      hostGone: '{device} closed the page. To get the files, ask for them to be sent again.', hostAway: 'Nobody is sending on this link right now. Is the page still open on the other device? An old link needs a new one.',
      badLink: 'This link does not work. Ask for a new one.', taken: 'This link is already open as the sender in another tab.',
      connected: 'Connected to {device}', path: { lan: 'Same network', direct: 'Direct', relay: 'Relayed', unknown: 'Connected' },
      pathTitle: { lan: 'Both devices are on the same network: the fastest way.', direct: 'Directly across the internet.', relay: 'Through a relay server, still encrypted end to end.', unknown: '' },
      sending: 'You are sending', sentK: 'Sent', zipFiles: 'files', zipPhotos: 'photos', zipVideos: 'videos', addMore: 'Add files', remove: 'Remove', nothing: 'Nothing picked yet.',
      items: { one: '{n} item', other: '{n} items' }, files: { one: '{n} file', other: '{n} files' }, photos: { one: '{n} photo', other: '{n} photos' }, videos: { one: '{n} video', other: '{n} videos' }, folders: { one: '{n} folder', other: '{n} folders' },
      offerFrom: '{device} wants to send you', fromDevice: 'From {device}', doneIn: '{size} in {time}', accept: 'Accept and save', decline: 'Decline', saveAs: 'Save as',
      nearbyH: 'Devices nearby', nearbyTap: 'Tap one to send it files.', nearbyTapSession: 'Or send straight to a device nearby:', nearbyAsked: 'Sending to a device nearby:', orShareLink: 'Or share the link instead:',
      nearbyEmpty: 'Open this page on another device on the same Wi-Fi and it shows up here.',
      nearbyCrowded: 'Too many devices on this network to list them. Use the link or the QR code.',
      nearbyOff: 'Devices nearby cannot be listed right now. Use the link or the QR code.',
      listComing: 'Getting the list of files…', listBad: 'The list of files from {device} could not be read. Ask for the files to be picked again.', nearbyName: 'Your name here', nearbyYou: 'You appear as', nearbyPickH: 'What should go to {name}?', nearbyPickHint: 'Or drop files here, or paste a screenshot.', nearbyVisible: 'Visible to devices on this network',
      inviteH: '{name} wants to send you files', inviteFrom: 'From {device}, on this network', waitingFor: 'Waiting for {name} to accept…', saidNotNow: '{name} said not now.', inviteShow: 'Show the files', inviteDecline: 'Not now',
      invited: 'Asked', inviteDeclined: '{name} said not now.', inviteGone: '{name} is no longer nearby.',
      nameAdj: ['Blue', 'Green', 'Golden', 'Silver', 'Red', 'Quiet', 'Swift', 'Clever', 'Happy', 'Brave', 'Wise', 'Bold'],
      nameNoun: ['Fox', 'Wolf', 'Hedgehog', 'Cat', 'Badger', 'Beaver', 'Eagle', 'Bison', 'Moose', 'Boar', 'Owl', 'Hare'],
      modeFolder: 'Into a folder', modeZip: 'One .zip', modeFiles: 'Separate files', modeFile: 'Download', modeSave: 'Save to…', modeSaveHint: 'Pick where it goes; written to disk as it arrives, any size.',
      modeFolderHint: 'Pick a folder; the files are written there as they arrive, with their folders.',
      modeZipHint: 'One file, streamed to disk as it arrives.', modeFilesHint: 'Each file on its own, ready to save or share.',
      memoryNote: 'This browser holds the files in memory until the end. For more than about 1.5 GB use Chrome or Edge on a computer.',
      all: 'Everything', showAll: 'Show all {n}', andMore: 'and {n} more',
      waitCurrent: 'Wait until the current transfer finishes.',
      progress: '{done} of {total}', speed: '{speed}/s', left: '{time} left', paused: 'Paused', pausedOther: 'Paused by the other device',
      pause: 'Pause', resume: 'Resume', cancel: 'Cancel', retry: 'Try again',
      sentTo: 'Sent to {device}', savedAll: 'Saved', savedFolder: 'Saved into {name}', savedZip: 'Saved {name}',
      declined: '{device} declined.', canceledByOther: 'The other device cancelled.', canceled: 'Cancelled.',
      failed: 'The transfer stopped: {why}', why: { read_error: 'a file could not be read on the sending device', write_error: 'a file could not be written', disk_full: 'the disk is full', no_permission: 'no permission to write there', folder_gone: 'the folder is gone (moved or deleted?)' },
      failedFile: 'File: {path} ({error})', stale: 'This page is out of date and the other device has the new one. Reload it so the two work together.', staleBusy: 'This page is out of date and the other device has the new one. Reload it when this transfer is done.', reload: 'Reload', barTo: 'Sending to {device}', barFrom: 'Receiving from {device}', failedKept: 'Saved before it stopped, and kept in the folder: {files} ({size}).', tryElsewhere: 'Try again', checking: 'Looking at what is there…', continueHint: 'Pick the same folder to continue where it stopped (files already there whole are not sent again), or another place.', earlierSome: '“{folder}” already holds some of these, {files} ({size}), from an earlier copy that stopped. Continue it and only the rest is sent; files changed since are sent again.', earlierAll: '“{folder}” already holds all of these ({files}, {size}), from an earlier copy.', continueCopy: 'Continue the copy', keepThem: 'Keep them, send nothing', newCopy: 'Save a new copy', continued: 'Continued in “{folder}”. Already there, so not sent again: {files} ({size}).', otherDevice: 'The other device', theyCouldNotSave: '{device} could not save it: {why}. They can pick another place.', peerGone: '{device} left: the page was closed or the device went to sleep. If it opens the link again, the transfer picks up where it stopped.',
      relaySameNet: 'You and {device} are on the same network, yet the browsers cannot reach each other directly, so this goes through the relay: only as fast as the internet upload.', relayLooking: 'This page keeps looking for a direct path and switches to it on its own.', relayMac: 'On a Mac, check System Settings → Privacy & Security → Local Network: your browser must be on there, on both devices.', relayApart: 'Office and guest Wi-Fi often keep devices apart; a VPN does too.', starting: 'Starting…', relaySlow: 'Through the relay, so only as fast as the slower internet upload. On one Wi-Fi a direct connection is many times faster: check that both devices are on the same network (not a guest one) and that no VPN is on, then start over.',
      problemsH: 'Not as sent: {files}', problemRenamed: 'saved as {as} (this browser does not write that name)', problemSkipped: 'not saved: the browser blocked it ({error})', problemUnreadable: 'not sent: it could not be read on the sending device (moved or deleted?)', notRead: 'Not sent, could not be read here (moved or deleted?): {files}',
      download: 'Download', downloadAll: 'Download all', shareFiles: 'Save or share', openFolder: 'Find it in the folder you picked.',
      sendBack: 'Send something back', sendTo: 'Send files to {device}', chooseToSend: 'Pick files to send',
      newTransfer: 'Start over', addDevice: 'Add another device', leaveWarn: 'Leaving this page stops the transfer.',
      peers: 'Connected devices', you: 'This device',
      manualH: 'Connect without a server', manualP: 'Two codes instead of a link: this device makes one, the other answers with its own. Nothing passes through any server.',
      makeCode: 'Make a code', haveCode: 'I have a code', makingCode: 'Making the code…',
      offerCodeH: 'Show this to the other device', offerCodeP: 'Scan it with the other device’s camera, or copy the code to it. Then paste or scan its reply here.',
      replyH: 'Its reply', pasteReply: 'Paste the reply code', pasteOffer: 'Paste the code from the other device', scan: 'Scan with the camera', stopScan: 'Stop the camera',
      answerH: 'Show this reply to the first device', answerP: 'Scan it with the first device or copy the code back to it. The connection starts when it has it.',
      badCode: 'That is not a code from this page.', codeCopy: 'Copy code', cameraFail: 'The camera is not available. Paste the code instead.',
      manualLost: 'The connection was lost. Make new codes to continue.', back: 'Back'
    },
    howH: 'How it works',
    steps: [
      ['Pick what to send', 'Choose files, a whole folder, or drop them on the page. On a computer you can paste a screenshot with **⌘V** or **Ctrl+V**.'],
      ['Open the link on the other device', 'Scan the QR code with a phone’s camera, or send the link to yourself however you like. The other device sees the names, sizes and previews first.'],
      ['Accept and save', 'The files travel straight between the two browsers. Save them into a folder (Chrome, Edge), as one .zip, or one by one; on a phone, straight to Photos.']
    ],
    receiveH: 'From a phone to this computer',
    receiveP: 'Press **Receive on this device instead**. The computer shows a QR code; scan it with the phone, pick photos or files there, and accept them here. It is the quickest way to get a screenshot from a phone onto a computer without messaging it to yourself.',
    privateH: 'Private by design',
    privateP: [
      'Files go over a WebRTC data channel between the two browsers, encrypted with DTLS. They are never uploaded, stored or seen by a server, including mine.',
      'To find each other, the two browsers exchange a few kilobytes of connection details through a small relay at ciunkos.com. The link carries a random 256-bit key after the **#**, a part browsers never send to any server. The relay only sees a fingerprint of it, so knowing its address does not let anyone in. Every connection detail is signed with that key, so not even the relay could slip in between.',
      'When two networks block a direct connection, a TURN relay can pass the encrypted data through. It still cannot read it. Without that, the page tells you to put both devices on the same Wi-Fi.'
    ],
    saveH: 'Where the files go', saveTable: 'Saving, device by device',
    saveRows: [
      ['Into a folder', 'Chrome, Edge, Opera on a computer', 'Each file is written as it arrives, folders and all. Nothing is overwritten: a second copy becomes “name (2)”.'],
      ['One .zip', 'Every browser', 'Streamed to disk in Chrome and Edge. Safari and Firefox build it in memory and download it at the end.'],
      ['Separate files', 'Every browser, phones too', 'Downloads, or the share sheet on a phone: Save to Photos, Files, or any app.']
    ],
    saveHead: ['How', 'Where it works', 'What happens'],
    tipsH: 'For the fastest transfer',
    tips: [
      'Put both devices on the same Wi-Fi or network. The data then never leaves your home or office, and moves as fast as the network allows.',
      'Keep both pages open and the phone unlocked while it sends. A phone that locks pauses the page; the transfer continues when it comes back.',
      'Moving a whole folder to a new computer? Choose **Into a folder** on the receiving computer: no zip to unpack afterwards.'
    ],
    manualH: 'No server at all: codes instead of a link',
    manualP: 'Press **Connect with codes, no server**. This device makes a code (as a QR code and as text); the other device scans or pastes it and answers with its own code, which goes back the same way. Then the two connect directly. It works without the signaling relay and is handy on a network you do not trust, but it needs a direct path between the devices.',
    faq: [
      { q: 'Is there a file size limit?', a: 'No. Files are streamed in small pieces, so a 50 GB folder works like a 5 MB photo. In Chrome and Edge the receiving side writes straight to disk. Safari and Firefox keep a .zip or separate files in memory until the end, which limits them to a few gigabytes. Through the relay (when the two devices cannot connect directly) one transfer can be up to 5 GB.' },
      { q: 'Are my files uploaded anywhere?', a: 'No. They go from one browser to the other over an encrypted WebRTC connection. Only a few kilobytes of connection details pass through the signaling relay, signed with a key that never leaves the two devices. When a relay is needed for the data itself, it passes encrypted bytes it cannot read.' },
      { q: 'Do both devices need to be on the same Wi-Fi?', a: 'No, but it is the fastest. Across different networks the browsers usually still connect directly. When strict networks block that, the transfer goes through a relay, up to 5 GB.' },
      { q: 'How do I send a screenshot from my phone to my computer?', a: 'On the computer press **Receive on this device instead**. Scan the QR code with the phone, pick the screenshot, and accept it on the computer. Or the other way: on the computer, paste a screenshot with ⌘V and scan the code with the phone.' },
      { q: 'Can I send a whole folder?', a: 'Yes. Choose a folder or drop it on the page; its subfolders come along. The other side can save it into a folder as it was, or as one .zip. System files like .DS_Store are left out unless you untick that.' },
      { q: 'Can someone else open my link?', a: 'Only someone who has the whole link. Its key is 256 random bits, so it cannot be guessed. The sending page shows every device that connects, and the transfer lasts only while that page is open.' },
      { q: 'Does it work on iPhone and Android?', a: 'Yes, in Safari, Chrome and other current browsers. On a phone, received photos and videos can go straight to Photos through the share sheet. Keep the screen on while sending; a locked phone pauses the page.' },
      { q: 'What happens if the connection drops?', a: 'The transfer pauses and picks up where it stopped when the connection is back, as long as both pages stay open.' },
      { q: 'Can I see the devices around me, like AirDrop?', a: 'Yes, on the same network. Every device with this page open on your Wi-Fi shows up under **Devices nearby**: tap one and it is asked to accept your files. A web page cannot use Bluetooth to find other devices (browsers only let it talk to accessories), so the page finds them by network instead. Not there? Some networks hide devices from each other; the link and QR code always work.' },
      { q: 'Who can see my device under Devices nearby?', a: 'Only pages open on the same network (the same public address), and only while this page is open. They see a made-up name and the kind of device, nothing else, and you can rename it or switch off **Visible to devices on this network**. Nothing arrives without your tap. For a nearby invitation the link’s key passes through the server once, so for the most private transfers use the QR code or the link, whose key never reaches it.' },
      { q: 'Is it free?', a: 'Yes. No account, no ads, no limits. The files never cost me anything to move, because they never pass through my servers.' },
      { q: 'Which browsers can save into a folder?', a: 'Chrome, Edge, Opera and other Chromium browsers on a computer. Safari and Firefox save a .zip or separate files instead.' }
    ]
  },
  pl: {
    title: 'Przesyłanie plików między urządzeniami: za darmo, bez wysyłania',
    ogTitle: 'Prześlij pliki i foldery prosto na inne urządzenie',
    metaDescription: 'Prześlij pliki i całe foldery z komputera albo telefonu prosto na inne urządzenie przez link lub kod QR. Nic nie trafia na serwer. Bez konta i limitu.',
    crumb: 'Prześlij pliki',
    h1: 'Prześlij pliki na inne urządzenie',
    big: 'Pliki i foldery prosto na inne urządzenie.',
    lead: 'Wybierz pliki albo cały folder, otwórz link lub zeskanuj kod QR na drugim urządzeniu, a pliki pójdą prosto tam szyfrowanym połączeniem. Nic nie trafia na serwer, nie ma konta ani limitu rozmiaru. Z telefonu na komputer, z komputera na komputer, w każdej przeglądarce.',
    przemo: 'Konfigurowałem nowego laptopa i chciałem mieć na nim cały folder z projektami. Każda opcja oznaczała wysłanie gigabajtów do czyjejś chmury i pobranie ich z powrotem, szukanie pendrive’a albo nadzieję, że AirDrop zadziała między dwoma różnymi systemami. Z drobiazgami było jeszcze gorzej: robię zrzut ekranu na telefonie i wysyłam go sobie na Slacku, tylko po to, żeby trafił na komputer na biurku.\n\nZrobiłem więc to. Wybierasz folder, skanujesz kod drugim urządzeniem i gotowe. Pliki idą z jednej przeglądarki prosto do drugiej, w domu z pełną prędkością Wi-Fi, i nigdy nie leżą na niczyim serwerze. Używam tego do zrzutów ekranu codziennie.',
    more: 'Jak to działa ↓',
    ui: {
      dropHere: 'Upuść, żeby wysłać', chooseFiles: 'Wybierz pliki', chooseFolder: 'Wybierz folder',
      hint: 'albo upuść je w dowolnym miejscu lub wklej zrzut ekranu', hintTouch: 'Zdjęcia, filmy, dowolne pliki',
      receive: 'Odbierz pliki na tym urządzeniu', manual: 'Połącz kodami, bez serwera',
      private: 'Prosto z tej przeglądarki do drugiej, szyfrowane. Nigdy nie trafia na serwer.',
      clutter: 'Pomiń pliki systemowe (.DS_Store, Thumbs.db)',
      openOther: 'Otwórz to na drugim urządzeniu', openOtherReceive: 'Wyślij pliki na to urządzenie',
      openSub: 'Zeskanuj kod aparatem drugiego urządzenia albo wyślij sobie link.',
      openSubReceive: 'Zeskanuj kod aparatem telefonu, wybierz tam pliki, a trafią tutaj.', openSubReceiveTouch: 'Zeskanuj ten kod aparatem drugiego urządzenia albo udostępnij mu link. Pliki wybrane tam trafią tutaj.',
      link: 'Link do tego przesyłania', copy: 'Kopiuj link', copied: 'Skopiowano link', share: 'Udostępnij',
      waiting: 'Czekam na drugie urządzenie. Nie zamykaj tej strony.',
      waitingReceive: 'Czekam na pliki. Nie zamykaj tej strony.',
      connecting: 'Łączę…', connectingTo: 'Łączę z: {device}…', reconnecting: 'Połączenie przerwane. Łączę ponownie…',
      retrying: 'Nadal łączę. Próbuję inną drogą…',
      cantConnect: 'Te dwa urządzenia nie mogą się połączyć. Podłącz oba do tego samego Wi-Fi albo wyłącz VPN i spróbuj ponownie.', tryAgain: 'Spróbuj ponownie',
      relayBudget: 'Przekaźnik jest teraz niedostępny ({when}). Podłącz oba urządzenia do tego samego Wi-Fi i spróbuj ponownie.',
      relayLimit: 'Ten link wykorzystał limit przekaźnika. Podłącz oba urządzenia do tego samego Wi-Fi albo utwórz nowy link.',
      relayLater: 'później', tooBigRelay: 'Przez przekaźnik można wysłać najwyżej {size}. Większe przesyłanie zrób w jednej sieci.',
      hostGone: '{device} zamknęło stronę. Aby dostać pliki, poproś o ponowne wysłanie.', hostAway: 'Nikt teraz nie wysyła pod tym linkiem. Czy strona jest wciąż otwarta na drugim urządzeniu? Stary link trzeba zastąpić nowym.',
      badLink: 'Ten link nie działa. Poproś o nowy.', taken: 'Ten link jest już otwarty jako nadawca w innej karcie.',
      connected: 'Połączono z: {device}', path: { lan: 'Ta sama sieć', direct: 'Bezpośrednio', relay: 'Przez przekaźnik', unknown: 'Połączono' },
      pathTitle: { lan: 'Oba urządzenia są w tej samej sieci: najszybciej, jak się da.', direct: 'Bezpośrednio przez internet.', relay: 'Przez serwer pośredniczący, nadal szyfrowane od końca do końca.', unknown: '' },
      sending: 'Wysyłasz', sentK: 'Wysłane', zipFiles: 'pliki', zipPhotos: 'zdjęcia', zipVideos: 'filmy', addMore: 'Dodaj pliki', remove: 'Usuń', nothing: 'Nic jeszcze nie wybrano.',
      items: { one: '{n} element', few: '{n} elementy', many: '{n} elementów', other: '{n} elementu' },
      files: { one: '{n} plik', few: '{n} pliki', many: '{n} plików', other: '{n} pliku' },
      photos: { one: '{n} zdjęcie', few: '{n} zdjęcia', many: '{n} zdjęć', other: '{n} zdjęcia' },
      videos: { one: '{n} film', few: '{n} filmy', many: '{n} filmów', other: '{n} filmu' },
      folders: { one: '{n} folder', few: '{n} foldery', many: '{n} folderów', other: '{n} folderu' },
      offerFrom: '{device} chce Ci wysłać', fromDevice: 'Od: {device}', doneIn: '{size} w {time}', accept: 'Akceptuj i zapisz', decline: 'Odrzuć', saveAs: 'Zapisz jako',
      nearbyH: 'Urządzenia w pobliżu', nearbyTap: 'Stuknij jedno, żeby wysłać mu pliki.', nearbyTapSession: 'Albo wyślij prosto na urządzenie w pobliżu:', nearbyAsked: 'Wysyłam na urządzenie w pobliżu:', orShareLink: 'Albo zamiast tego udostępnij link:',
      nearbyEmpty: 'Otwórz tę stronę na innym urządzeniu w tym samym Wi-Fi, a pojawi się tutaj.',
      nearbyCrowded: 'W tej sieci jest za dużo urządzeń, żeby je pokazać. Użyj linku albo kodu QR.',
      nearbyOff: 'Nie da się teraz pokazać urządzeń w pobliżu. Użyj linku albo kodu QR.',
      listComing: 'Pobieram listę plików…', listBad: 'Nie udało się odczytać listy plików z: {device}. Poproś o ponowne wybranie plików.', nearbyName: 'Twoja nazwa tutaj', nearbyYou: 'Twoja nazwa:', nearbyPickH: 'Co wysłać do: {name}?', nearbyPickHint: 'Albo upuść tu pliki lub wklej zrzut ekranu.', nearbyVisible: 'Widoczne dla urządzeń w tej sieci',
      inviteH: '{name} chce Ci wysłać pliki', inviteFrom: 'Z urządzenia {device} w tej sieci', waitingFor: 'Czekam, aż {name} przyjmie…', saidNotNow: '{name}: nie teraz.', inviteShow: 'Pokaż pliki', inviteDecline: 'Nie teraz',
      invited: 'Zapytano', inviteDeclined: '{name}: nie teraz.', inviteGone: '{name} nie ma już w pobliżu.',
      nameAdj: ['Niebieski', 'Zielony', 'Złoty', 'Srebrny', 'Rudy', 'Cichy', 'Szybki', 'Bystry', 'Wesoły', 'Śmiały', 'Mądry', 'Dzielny'],
      nameNoun: ['Lis', 'Wilk', 'Jeż', 'Kot', 'Borsuk', 'Bóbr', 'Orzeł', 'Żubr', 'Łoś', 'Dzik', 'Puchacz', 'Zając'],
      modeFolder: 'Do folderu', modeZip: 'Jeden .zip', modeFiles: 'Osobne pliki', modeFile: 'Pobierz', modeSave: 'Zapisz jako…', modeSaveHint: 'Wybierz, gdzie ma trafić; zapisywany na dysk w trakcie, dowolnego rozmiaru.',
      modeFolderHint: 'Wybierz folder; pliki zapisują się w nim na bieżąco, razem z podfolderami.',
      modeZipHint: 'Jeden plik, zapisywany na dysk na bieżąco.', modeFilesHint: 'Każdy plik osobno, gotowy do zapisania albo udostępnienia.',
      memoryNote: 'Ta przeglądarka trzyma pliki w pamięci do końca. Przy więcej niż około 1,5 GB użyj Chrome albo Edge na komputerze.',
      all: 'Wszystko', showAll: 'Pokaż wszystkie ({n})', andMore: 'i jeszcze {n}',
      waitCurrent: 'Poczekaj, aż skończy się obecne przesyłanie.',
      progress: '{done} z {total}', speed: '{speed}/s', left: 'zostało {time}', paused: 'Wstrzymano', pausedOther: 'Wstrzymane przez drugie urządzenie',
      pause: 'Wstrzymaj', resume: 'Wznów', cancel: 'Anuluj', retry: 'Spróbuj ponownie',
      sentTo: 'Wysłano do: {device}', savedAll: 'Zapisano', savedFolder: 'Zapisano w folderze {name}', savedZip: 'Zapisano {name}',
      declined: '{device} odrzuca.', canceledByOther: 'Drugie urządzenie anulowało.', canceled: 'Anulowano.',
      failed: 'Przesyłanie przerwane: {why}', why: { read_error: 'nie udało się odczytać pliku na urządzeniu wysyłającym', write_error: 'nie udało się zapisać pliku', disk_full: 'brak miejsca na dysku', no_permission: 'brak zgody na zapis w tym miejscu', folder_gone: 'folderu już nie ma (przeniesiony albo usunięty?)' },
      failedFile: 'Plik: {path} ({error})', stale: 'Ta strona jest nieaktualna, a drugie urządzenie ma nową. Odśwież ją, żeby obie działały razem.', staleBusy: 'Ta strona jest nieaktualna, a drugie urządzenie ma nową. Odśwież ją po zakończeniu tego przesyłania.', reload: 'Odśwież', barTo: 'Wysyłanie do: {device}', barFrom: 'Odbieranie od: {device}', failedKept: 'Przed przerwaniem zapisano i zostawiono w folderze: {files} ({size}).', tryElsewhere: 'Spróbuj ponownie', checking: 'Sprawdzam, co już tam jest…', continueHint: 'Wybierz ten sam folder, aby kontynuować od miejsca przerwania (pliki, które już tam są w całości, nie zostaną wysłane ponownie), albo inne miejsce.', earlierSome: '„{folder}” zawiera już część z nich, {files} ({size}), z wcześniejszego, przerwanego kopiowania. Kontynuuj, a przyjdzie już sama reszta; pliki zmienione od tamtej pory zostaną wysłane ponownie.', earlierAll: '„{folder}” ma już wszystkie te pliki ({files}, {size}), z wcześniejszego kopiowania.', continueCopy: 'Kontynuuj kopiowanie', keepThem: 'Zostaw je, nic nie wysyłaj', newCopy: 'Zapisz nową kopię', continued: 'Kontynuacja w „{folder}”. Nie wysłano ponownie tego, co już tam było: {files} ({size}).', otherDevice: 'Drugie urządzenie', theyCouldNotSave: '{device} nie może tego zapisać: {why}. Może wybrać inne miejsce.', peerGone: '{device} wyszło: strona została zamknięta albo urządzenie usnęło. Jeśli otworzy link ponownie, przesyłanie ruszy od miejsca, w którym stanęło.',
      relaySameNet: 'Ty i {device} jesteście w tej samej sieci, ale przeglądarki nie mogą połączyć się bezpośrednio, więc dane idą przez przekaźnik: tylko tak szybko, jak łącze w górę.', relayLooking: 'Ta strona dalej szuka połączenia bezpośredniego i sama się na nie przełączy.', relayMac: 'Na Macu sprawdź Ustawienia systemowe → Prywatność i ochrona → Sieć lokalna: przeglądarka musi być tam włączona, na obu urządzeniach.', relayApart: 'Sieci biurowe i dla gości często oddzielają od siebie urządzenia; VPN też.', starting: 'Rozpoczynam…', relaySlow: 'Przez przekaźnik, więc tylko tak szybko, jak pozwala wolniejsze łącze w górę. W jednej sieci Wi-Fi połączenie bezpośrednie jest wielokrotnie szybsze: sprawdź, czy oba urządzenia są w tej samej sieci (nie w sieci dla gości) i czy VPN jest wyłączony, potem zacznij od nowa.',
      problemsH: 'Inne niż wysłane: {files}', problemRenamed: 'zapisany jako {as} (ta przeglądarka nie zapisuje takiej nazwy)', problemSkipped: 'niezapisany: przeglądarka go zablokowała ({error})', problemUnreadable: 'niewysłany: nie udało się go odczytać na urządzeniu wysyłającym (przeniesiony albo usunięty?)', notRead: 'Niewysłane, nie udało się ich tu odczytać (przeniesione albo usunięte?): {files}',
      download: 'Pobierz', downloadAll: 'Pobierz wszystkie', shareFiles: 'Zapisz lub udostępnij', openFolder: 'Znajdziesz je w wybranym folderze.',
      sendBack: 'Wyślij coś z powrotem', sendTo: 'Wyślij pliki do: {device}', chooseToSend: 'Wybierz pliki do wysłania',
      newTransfer: 'Zacznij od nowa', addDevice: 'Dodaj kolejne urządzenie', leaveWarn: 'Opuszczenie strony zatrzyma przesyłanie.',
      peers: 'Połączone urządzenia', you: 'To urządzenie',
      manualH: 'Połączenie bez serwera', manualP: 'Dwa kody zamiast linku: to urządzenie tworzy jeden, drugie odpowiada swoim. Nic nie przechodzi przez żaden serwer.',
      makeCode: 'Utwórz kod', haveCode: 'Mam kod', makingCode: 'Tworzę kod…',
      offerCodeH: 'Pokaż to drugiemu urządzeniu', offerCodeP: 'Zeskanuj go aparatem drugiego urządzenia albo skopiuj tam kod. Potem wklej albo zeskanuj tutaj jego odpowiedź.',
      replyH: 'Odpowiedź', pasteReply: 'Wklej kod odpowiedzi', pasteOffer: 'Wklej kod z drugiego urządzenia', scan: 'Zeskanuj aparatem', stopScan: 'Wyłącz aparat',
      answerH: 'Pokaż tę odpowiedź pierwszemu urządzeniu', answerP: 'Zeskanuj ją pierwszym urządzeniem albo skopiuj tam kod. Połączenie ruszy, gdy go dostanie.',
      badCode: 'To nie jest kod z tej strony.', codeCopy: 'Kopiuj kod', cameraFail: 'Aparat jest niedostępny. Wklej kod.',
      manualLost: 'Połączenie zerwane. Utwórz nowe kody, żeby kontynuować.', back: 'Wróć'
    },
    howH: 'Jak to działa',
    steps: [
      ['Wybierz, co wysłać', 'Wybierz pliki, cały folder albo upuść je na stronę. Na komputerze możesz wkleić zrzut ekranu przez **⌘V** albo **Ctrl+V**.'],
      ['Otwórz link na drugim urządzeniu', 'Zeskanuj kod QR aparatem telefonu albo wyślij sobie link, jak chcesz. Drugie urządzenie najpierw widzi nazwy, rozmiary i podglądy.'],
      ['Zaakceptuj i zapisz', 'Pliki idą prosto między dwiema przeglądarkami. Zapisz je do folderu (Chrome, Edge), jako jeden .zip albo osobno; na telefonie prosto do Zdjęć.']
    ],
    receiveH: 'Z telefonu na ten komputer',
    receiveP: 'Naciśnij **Odbierz pliki na tym urządzeniu**. Komputer pokaże kod QR; zeskanuj go telefonem, wybierz tam zdjęcia albo pliki i zaakceptuj je tutaj. To najszybszy sposób, żeby przenieść zrzut ekranu z telefonu na komputer bez wysyłania go sobie w komunikatorze.',
    privateH: 'Prywatne z założenia',
    privateP: [
      'Pliki idą kanałem danych WebRTC między dwiema przeglądarkami, szyfrowane przez DTLS. Nigdy nie są wysyłane, przechowywane ani oglądane przez serwer, także mój.',
      'Żeby się znaleźć, przeglądarki wymieniają kilka kilobajtów danych połączenia przez mały przekaźnik na ciunkos.com. Link zawiera losowy 256-bitowy klucz po znaku **#**, a tej części przeglądarki nigdy nie wysyłają do serwera. Przekaźnik widzi tylko jego odcisk, więc sama znajomość adresu nikogo nie wpuści. Każda informacja o połączeniu jest podpisana tym kluczem, więc nawet przekaźnik nie mógłby się wcisnąć pomiędzy.',
      'Gdy dwie sieci blokują bezpośrednie połączenie, serwer TURN może przepuścić zaszyfrowane dane. Nadal nie może ich odczytać. Bez niego strona podpowie, żeby podłączyć oba urządzenia do tego samego Wi-Fi.'
    ],
    saveH: 'Gdzie trafiają pliki', saveTable: 'Zapisywanie na różnych urządzeniach',
    saveRows: [
      ['Do folderu', 'Chrome, Edge, Opera na komputerze', 'Każdy plik zapisuje się, gdy dotrze, razem z folderami. Nic nie jest nadpisywane: druga kopia dostaje nazwę „nazwa (2)”.'],
      ['Jeden .zip', 'Każda przeglądarka', 'Zapisywany na dysk na bieżąco w Chrome i Edge. Safari i Firefox budują go w pamięci i pobierają na końcu.'],
      ['Osobne pliki', 'Każda przeglądarka, też na telefonie', 'Pobieranie albo arkusz udostępniania na telefonie: Zapisz w Zdjęciach, Pliki lub dowolna aplikacja.']
    ],
    saveHead: ['Jak', 'Gdzie działa', 'Co się dzieje'],
    tipsH: 'Żeby było najszybciej',
    tips: [
      'Podłącz oba urządzenia do tego samego Wi-Fi albo sieci. Dane nie wychodzą wtedy poza dom czy biuro i lecą tak szybko, jak pozwala sieć.',
      'Nie zamykaj obu stron i nie blokuj telefonu podczas wysyłania. Zablokowany telefon wstrzymuje stronę; przesyłanie wraca, gdy go odblokujesz.',
      'Przenosisz cały folder na nowy komputer? Na komputerze odbierającym wybierz **Do folderu**: nie trzeba potem niczego rozpakowywać.'
    ],
    manualH: 'Zupełnie bez serwera: kody zamiast linku',
    manualP: 'Naciśnij **Połącz kodami, bez serwera**. To urządzenie tworzy kod (jako kod QR i jako tekst); drugie skanuje go albo wkleja i odpowiada swoim kodem, który wraca tą samą drogą. Potem oba łączą się bezpośrednio. Działa bez przekaźnika sygnalizacji i przydaje się w sieci, której nie ufasz, ale wymaga bezpośredniej drogi między urządzeniami.',
    faq: [
      { q: 'Czy jest limit rozmiaru?', a: 'Nie. Pliki idą małymi kawałkami, więc folder 50 GB działa jak zdjęcie 5 MB. W Chrome i Edge strona odbierająca zapisuje prosto na dysk. Safari i Firefox trzymają .zip albo osobne pliki w pamięci do końca, co ogranicza je do kilku gigabajtów. Przez przekaźnik (gdy urządzenia nie mogą połączyć się bezpośrednio) jedno przesłanie może mieć do 5 GB.' },
      { q: 'Czy moje pliki są gdzieś wysyłane?', a: 'Nie. Idą z jednej przeglądarki do drugiej szyfrowanym połączeniem WebRTC. Przez przekaźnik sygnalizacji przechodzi tylko kilka kilobajtów danych połączenia, podpisanych kluczem, który nie opuszcza obu urządzeń. Gdy dane muszą iść przez serwer pośredniczący, przechodzą przez niego zaszyfrowane i nie da się ich odczytać.' },
      { q: 'Czy oba urządzenia muszą być w tym samym Wi-Fi?', a: 'Nie, ale tak jest najszybciej. Między różnymi sieciami przeglądarki zwykle i tak łączą się bezpośrednio. Gdy restrykcyjne sieci to blokują, przesyłanie idzie przez przekaźnik, do 5 GB.' },
      { q: 'Jak przesłać zrzut ekranu z telefonu na komputer?', a: 'Na komputerze naciśnij **Odbierz pliki na tym urządzeniu**. Zeskanuj kod QR telefonem, wybierz zrzut i zaakceptuj go na komputerze. Albo odwrotnie: na komputerze wklej zrzut przez ⌘V i zeskanuj kod telefonem.' },
      { q: 'Czy mogę wysłać cały folder?', a: 'Tak. Wybierz folder albo upuść go na stronę; podfoldery idą razem z nim. Druga strona może zapisać go do folderu w tej samej postaci albo jako jeden .zip. Pliki systemowe, takie jak .DS_Store, są pomijane, chyba że odznaczysz tę opcję.' },
      { q: 'Czy ktoś inny może otworzyć mój link?', a: 'Tylko ktoś, kto ma cały link. Jego klucz to 256 losowych bitów, więc nie da się go zgadnąć. Strona wysyłająca pokazuje każde urządzenie, które się połączy, a przesyłanie trwa tylko, dopóki ta strona jest otwarta.' },
      { q: 'Czy działa na iPhonie i Androidzie?', a: 'Tak, w Safari, Chrome i innych aktualnych przeglądarkach. Na telefonie odebrane zdjęcia i filmy trafią prosto do Zdjęć przez arkusz udostępniania. Nie wygaszaj ekranu podczas wysyłania; zablokowany telefon wstrzymuje stronę.' },
      { q: 'Co się stanie, gdy połączenie się zerwie?', a: 'Przesyłanie się zatrzyma i ruszy od miejsca, w którym przerwało, gdy połączenie wróci, o ile obie strony są otwarte.' },
      { q: 'Czy widzę urządzenia wokół mnie, jak w AirDrop?', a: 'Tak, w tej samej sieci. Każde urządzenie z otwartą tą stroną w Twoim Wi-Fi pojawia się w **Urządzenia w pobliżu**: stuknij je, a dostanie prośbę o przyjęcie plików. Strona internetowa nie może szukać innych urządzeń przez Bluetooth (przeglądarki pozwalają jej rozmawiać tylko z akcesoriami), więc szuka ich po sieci. Nie ma go na liście? Niektóre sieci ukrywają urządzenia przed sobą; link i kod QR działają zawsze.' },
      { q: 'Kto widzi moje urządzenie w Urządzeniach w pobliżu?', a: 'Tylko strony otwarte w tej samej sieci (pod tym samym publicznym adresem) i tylko wtedy, gdy ta strona jest otwarta. Widzą wymyśloną nazwę i rodzaj urządzenia, nic więcej. Nazwę możesz zmienić albo wyłączyć **Widoczne dla urządzeń w tej sieci**. Nic nie przyjdzie bez Twojego stuknięcia. Przy zaproszeniu w pobliżu klucz linku raz przechodzi przez serwer, więc przy najbardziej prywatnych plikach użyj kodu QR albo linku, których klucz nigdy do niego nie trafia.' },
      { q: 'Czy to jest darmowe?', a: 'Tak. Bez konta, bez reklam, bez limitów. Przesyłanie plików nic mnie nie kosztuje, bo nie przechodzą przez moje serwery.' },
      { q: 'Które przeglądarki zapisują do folderu?', a: 'Chrome, Edge, Opera i inne przeglądarki oparte na Chromium na komputerze. Safari i Firefox zapisują zamiast tego .zip albo osobne pliki.' }
    ]
  }
};
export const COPY = C;

function surface(lang, T, U, paths) {
  const inny = innyLang(lang);
  return `${i18nScript({ lang, ...U })}
<section class="drop sf" id="sf" data-state="home" data-drop-text="${esc(U.dropHere)}" aria-labelledby="drop-h">
  <div class="sf-invite" id="sf-invite" role="alertdialog" aria-labelledby="sf-invite-h" aria-describedby="sf-invite-p" hidden>
    <div class="sf-invite-icon" id="sf-invite-icon" aria-hidden="true"></div>
    <div class="sf-invite-body"><p class="sf-invite-h" id="sf-invite-h"></p><p class="sf-invite-p" id="sf-invite-p"></p><p class="sf-invite-d" id="sf-invite-d"></p></div>
    <div class="sf-invite-actions"><button type="button" class="btn btn-sm sf-btn-quiet" id="sf-invite-no">${esc(U.inviteDecline)}</button><button type="button" class="btn btn-sm btn-primary" id="sf-invite-yes">${esc(U.inviteShow)}</button></div>
  </div>
  <div class="drop-top"><a href="/${HUB[lang]}" class="drop-crumb">ciunkos.com<span aria-hidden="true"> / </span>${esc(HUB_NAME[lang])}</a><a class="drop-lang" href="/${paths[inny]}" hreflang="${inny}" lang="${inny}" data-track="lang_switched" data-to="${inny}">${inny === 'pl' ? 'Polski' : 'English'}</a></div>
  <div class="drop-center sf-center">
    <h1 class="drop-h" id="drop-h">${esc(T.h1)}</h1>
    <div class="sf-home" id="sf-home">
      <p class="drop-big">${esc(T.big)}</p>
      <div class="sf-actions">
        <label class="drop-btn" for="sf-files">${GLYPH.files}<span>${esc(U.chooseFiles)}</span></label><input type="file" id="sf-files" class="sr" multiple>
        <label class="drop-btn drop-btn-alt sf-folder-btn" for="sf-folder">${GLYPH.folder}<span>${esc(U.chooseFolder)}</span></label><input type="file" id="sf-folder" class="sr" webkitdirectory aria-label="${esc(U.chooseFolder)}">
      </div>
      <p class="drop-hint sf-hint">${esc(U.hint)}</p>
      <div class="sf-nearby" id="sf-nearby" hidden>
        <h2 class="sf-near-h"><span id="sf-near-h">${esc(U.nearbyH)}</span> <span class="sf-near-sub" id="sf-near-sub">${esc(U.nearbyTap)}</span></h2>
        <ul class="sf-near-list" id="sf-near-list" aria-label="${esc(U.nearbyH)}"></ul>
        <p class="sf-near-empty" id="sf-near-empty">${esc(U.nearbyEmpty)}</p>
        <div class="sf-near-pick" id="sf-near-pick" role="group" aria-labelledby="sf-near-pick-h" hidden>
          <p class="sf-near-pick-h" id="sf-near-pick-h"></p>
          <div class="sf-actions">
            <label class="drop-btn drop-btn-sm" for="sf-files" id="sf-near-pick-files">${GLYPH.files}<span>${esc(U.chooseFiles)}</span></label>
            <label class="drop-btn drop-btn-sm drop-btn-alt sf-folder-btn" for="sf-folder">${GLYPH.folder}<span>${esc(U.chooseFolder)}</span></label>
            <button type="button" class="sf-chip" id="sf-near-pick-x">${esc(U.cancel)}</button>
          </div>
          <p class="sf-near-pick-hint">${esc(U.nearbyPickHint)}</p>
        </div>
        <div class="sf-near-me">
          <label class="sf-near-name"><span class="sf-near-icon-me" id="sf-near-me-icon" aria-hidden="true">${GLYPH.computer}</span>${esc(U.nearbyYou)}<input id="sf-name" maxlength="40" spellcheck="false" autocomplete="off" aria-label="${esc(U.nearbyName)}"></label>
          <label class="check sf-near-vis"><input type="checkbox" id="sf-visible" checked> ${esc(U.nearbyVisible)}</label>
        </div>
      </div>
      <div class="sf-alt">
        <button type="button" class="sf-chip" id="sf-receive">${GLYPH.download}<span>${esc(U.receive)}</span></button>
        <button type="button" class="sf-chip" id="sf-manual">${GLYPH.qr}<span>${esc(U.manual)}</span></button>
      </div>
      <label class="check sf-clutter"><input type="checkbox" id="sf-clutter" checked> ${esc(U.clutter)}</label>
    </div>
    <div class="sf-session" id="sf-session" hidden>
      <div class="sf-card sf-connect" id="sf-connect" hidden>
        <div class="sf-qr" id="sf-qr" role="img" aria-label="${esc(U.link)}"></div>
        <div class="sf-connect-side">
          <h2 class="sf-h" id="sf-connect-h">${esc(U.openOther)}</h2>
          <p class="sf-sub" id="sf-connect-sub">${esc(U.openSub)}</p>
          <div class="sf-linkrow"><label class="sr" for="sf-url">${esc(U.link)}</label><input id="sf-url" class="sf-url" readonly spellcheck="false"><button type="button" class="btn btn-sm" id="sf-copy">${GLYPH.copy}<span>${esc(U.copy)}</span></button><button type="button" class="btn btn-sm" id="sf-share" hidden>${GLYPH.share}<span>${esc(U.share)}</span></button></div>
        </div>
      </div>
      <p class="sf-status" id="sf-status" role="status" aria-live="polite"></p>
      <p class="sf-note sf-stale" id="sf-stale" role="alert" hidden><span id="sf-stale-t"></span> <button type="button" class="btn btn-sm" id="sf-stale-go"></button></p>
      <ul class="sf-peers" id="sf-peers" aria-label="${esc(U.peers)}"></ul>
      <div class="sf-stack" id="sf-out"></div>
      <div class="sf-stack" id="sf-in"></div>
      <p class="sr" id="sf-say" role="status" aria-live="polite" aria-atomic="true"></p>
      <div class="sf-card sf-pickbar" id="sf-pickbar" hidden>
        <p class="sf-h" id="sf-pickbar-h">${esc(U.chooseToSend)}</p>
        <div class="sf-actions">
          <label class="drop-btn drop-btn-sm" for="sf-files2">${GLYPH.files}<span>${esc(U.chooseFiles)}</span></label><input type="file" id="sf-files2" class="sr" multiple>
          <label class="drop-btn drop-btn-sm drop-btn-alt sf-folder-btn" for="sf-folder2">${GLYPH.folder}<span>${esc(U.chooseFolder)}</span></label><input type="file" id="sf-folder2" class="sr" webkitdirectory aria-label="${esc(U.chooseFolder)}">
        </div>
      </div>
      <p class="sf-foot"><button type="button" class="sf-chip" id="sf-more" hidden>${GLYPH.qr}<span>${esc(U.addDevice)}</span></button><a class="sf-link" id="sf-new" href="/${paths[lang]}">${esc(U.newTransfer)}</a></p>
    </div>
    <div class="sf-session sf-manual" id="sf-manual-panel" hidden>
      <div class="sf-card">
        <h2 class="sf-h">${esc(U.manualH)}</h2>
        <p class="sf-sub">${esc(U.manualP)}</p>
        <div class="sf-actions" id="sf-m-start"><button type="button" class="drop-btn drop-btn-sm" id="sf-m-make">${GLYPH.qr}<span>${esc(U.makeCode)}</span></button><button type="button" class="drop-btn drop-btn-sm drop-btn-alt" id="sf-m-have">${GLYPH.camera}<span>${esc(U.haveCode)}</span></button></div>
        <div class="sf-m-show" id="sf-m-show" hidden>
          <h3 class="sf-h3" id="sf-m-show-h"></h3>
          <p class="sf-sub" id="sf-m-show-p"></p>
          <div class="sf-qr sf-qr-sm" id="sf-m-qr" role="img"></div>
          <div class="sf-linkrow"><label class="sr" for="sf-m-code">${esc(U.codeCopy)}</label><input id="sf-m-code" class="sf-url" readonly spellcheck="false"><button type="button" class="btn btn-sm" id="sf-m-copy">${GLYPH.copy}<span>${esc(U.codeCopy)}</span></button></div>
        </div>
        <div class="sf-m-read" id="sf-m-read" hidden>
          <label class="sf-h3" for="sf-m-input" id="sf-m-read-l"></label>
          <div class="sf-linkrow"><input id="sf-m-input" class="sf-url" spellcheck="false" autocomplete="off" autocapitalize="off"><button type="button" class="btn btn-sm" id="sf-m-scan">${GLYPH.camera}<span>${esc(U.scan)}</span></button></div>
          <video class="sf-video" id="sf-m-video" playsinline muted hidden></video>
          <p class="sf-error" id="sf-m-error" role="alert" hidden></p>
        </div>
      </div>
      <p class="sf-foot"><a class="sf-link" href="/${paths[lang]}">${esc(U.back)}</a></p>
    </div>
  </div>
  <a class="drop-more" href="#content">${esc(T.more)}</a>
</section>`;
}

function body(lang, T) {
  return `
<section aria-labelledby="how"><h2 id="how">${esc(T.howH)}</h2>
  <ol class="steps sf-steps">${T.steps.map(([h, p]) => `<li><h3>${esc(h)}</h3><p>${inline(p)}</p></li>`).join('')}</ol>
</section>
<section aria-labelledby="receive-h"><h2 id="receive-h">${esc(T.receiveH)}</h2>
  <p>${inline(T.receiveP)}</p>
</section>
<section aria-labelledby="private-h"><h2 id="private-h">${esc(T.privateH)}</h2>
  ${T.privateP.map((p) => `<p>${inline(p)}</p>`).join('\n  ')}
</section>
<section aria-labelledby="save-h"><h2 id="save-h">${esc(T.saveH)}</h2>
  <div class="table-wrap" role="region" aria-label="${esc(T.saveTable)}" tabindex="0"><table class="ref">
    <thead><tr>${T.saveHead.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${T.saveRows.map(([a, b, c]) => `<tr><th scope="row">${esc(a)}</th><td>${esc(b)}</td><td>${esc(c)}</td></tr>`).join('')}</tbody>
  </table></div>
</section>
<section aria-labelledby="tips-h"><h2 id="tips-h">${esc(T.tipsH)}</h2>
  <ul class="sf-tips">${T.tips.map((t) => `<li>${inline(t)}</li>`).join('')}</ul>
</section>
<section aria-labelledby="manual-h"><h2 id="manual-h">${esc(T.manualH)}</h2>
  <p>${inline(T.manualP)}</p>
</section>`;
}

export function render({ lang, wersja, updated }) {
  const T = C[lang], U = T.ui;
  const path = { en: sciezka(ID, 'en'), pl: sciezka(ID, 'pl') };
  const url = BAZA + '/' + path[lang];
  const ld = [
    { '@context': 'https://schema.org', '@type': 'WebPage', '@id': url, url, name: T.title, description: T.metaDescription, inLanguage: lang, mainEntity: { '@id': url + '#app' } },
    { ...webApp({ id: ID, lang, url, C: T }), featureList: (lang === 'pl'
      ? ['Pliki i całe foldery, bez limitu rozmiaru', 'Bezpośrednio między przeglądarkami (WebRTC, szyfrowanie DTLS)', 'Link i kod QR z 256-bitowym kluczem', 'Podgląd nazw, rozmiarów i miniatur przed akceptacją', 'Zapis do folderu, jako .zip albo osobno', 'Z telefonu na komputer i odwrotnie', 'Wznawianie po zerwanym połączeniu', 'Tryb bez serwera: kody QR']
      : ['Files and whole folders, no size limit', 'Straight between browsers (WebRTC, DTLS encryption)', 'Link and QR code with a 256-bit key', 'Preview of names, sizes and thumbnails before accepting', 'Save into a folder, as a .zip or separately', 'Phone to computer and back', 'Resumes after a dropped connection', 'No-server mode with QR codes']) },
    faqLd(T.faq)
  ];
  return shell({
    id: ID, layout: 'drop', lang, wersja, path, C: T, ld, updated,
    surface: surface(lang, T, U, path), body: body(lang, T),
    styles: [`${ID}/style.css`], scripts: [`${ID}/app.mjs`], themeColor: TOOLS[ID].icon.bg
  });
}
