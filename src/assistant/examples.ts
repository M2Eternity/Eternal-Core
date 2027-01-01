// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** Sentences in the assistant's own language: they are the ones its grammar understands, so they are not translated. */
import type { AssistantLanguage } from "./session";

export const EXAMPLES: Record<AssistantLanguage, Record<string, string[]>> = {
  it: {
    "ask-games": ["Apri Hollow Knight", "Riprendi l'ultimo gioco", "A cosa gioco stasera?", "Quanto ho giocato a Elden Ring?", "Quanto dura Hollow Knight?", "Quanti trofei ho in Elden Ring?", "Installa Stardew Valley", "Chiudi il gioco"],
    "ask-music": ["Metti un po' di musica", "Fammi sentire i Radiohead su Spotify", "Metti qualcosa di rilassante", "Che canzone è questa?", "Prossima canzone", "Metti in pausa", "Riproduzione casuale"],
    "ask-friends": ["Chi c'è online?", "Chiama Marco su Discord", "Rispondi alla chiamata", "Riaggancia", "Scrivi a Giulia che arrivo tra poco", "Leggimi i messaggi"],
    "ask-audio": ["Alza il volume", "Alza il volume del gioco", "Metti il volume al 30 per cento", "Togli l'audio", "Sposta l'audio sulle cuffie", "Spegni il microfono"],
    "ask-search": ["Cerca una guida per Bloodborne su YouTube", "Cerca Hades", "Apri Netflix", "Portami alla libreria", "Apri le impostazioni dell'audio", "Torna alla home"],
    "ask-time": ["Che tempo fa domani?", "Che tempo fa a Roma?", "Che ore sono?", "Che giorno è oggi?"],
    "ask-alarm": ["Svegliami alle 7 di mattina", "Metti un timer di 10 minuti", "Ricordami di buttare la pasta tra 12 minuti", "Avvisami alle 9 di sera", "Quanto manca al timer?", "Che sveglie ho?", "Cancella la sveglia delle 7", "Annulla tutti i timer"],
    "ask-pc": ["Quanta batteria ha il controller?", "Attiva Lossless Scaling con il moltiplicatore a 2", "Quanti FPS sto facendo?", "Quanto spazio libero ho?", "A che punto sono i download?", "Fai uno screenshot", "Alza la luminosità", "Attiva l'HDR", "Iberna il PC"],
    "ask-chat": ["Chi sei?", "Raccontami una barzelletta", "Consigliami un gioco rilassante", "Quanto fa 12 per 8?", "Chi ha inventato i videogiochi?"],
  },
  en: {
    "ask-games": ["Open Hollow Knight", "Resume my last game", "What should I play tonight?", "How long have I played Elden Ring?", "How long is Hollow Knight?", "How many trophies do I have in Elden Ring?", "Install Stardew Valley", "Close the game"],
    "ask-music": ["Play some music", "Play Radiohead on Spotify", "Play something relaxing", "What song is this?", "Next song", "Pause the music", "Shuffle"],
    "ask-friends": ["Who's online?", "Call Mark on Discord", "Answer the call", "Hang up", "Tell Julia that I'll be there soon", "Read me my messages"],
    "ask-audio": ["Turn up the volume", "Turn up the game volume", "Set the volume to 30 percent", "Mute", "Switch the audio to my headphones", "Turn off the microphone"],
    "ask-search": ["Find a guide for Bloodborne on YouTube", "Search for Hades", "Open Netflix", "Take me to the library", "Open the audio settings", "Go home"],
    "ask-time": ["What's the weather tomorrow?", "What's the weather in Rome?", "What time is it?", "What day is it today?"],
    "ask-alarm": ["Wake me up at 7 AM", "Set a timer for 10 minutes", "Remind me to drain the pasta in 12 minutes", "Remind me at 9 PM", "How much time is left on the timer?", "What alarms do I have?", "Cancel the 7 AM alarm", "Cancel all the timers"],
    "ask-pc": ["How much battery does the controller have?", "Turn on Lossless Scaling with the multiplier at 2", "How many FPS am I getting?", "How much free space do I have?", "How are my downloads going?", "Take a screenshot", "Turn up the brightness", "Turn on HDR", "Hibernate the PC"],
    "ask-chat": ["Who are you?", "Tell me a joke", "Recommend a relaxing game", "How much is 12 times 8?", "Who invented video games?"],
  },
  fr: {
    "ask-games": ["Ouvre Hollow Knight", "Reprends le dernier jeu", "On joue à quoi ce soir ?", "Combien de temps j'ai joué à Elden Ring ?", "Combien de temps dure Hollow Knight ?", "Combien de trophées j'ai sur Elden Ring ?", "Installe Stardew Valley", "Ferme le jeu"],
    "ask-music": ["Mets de la musique", "Fais-moi écouter Daft Punk sur Spotify", "Mets quelque chose de calme", "C'est quoi cette chanson ?", "Chanson suivante", "Mets en pause", "Lecture aléatoire"],
    "ask-friends": ["Qui est en ligne ?", "Appelle Marc sur Discord", "Réponds à l'appel", "Raccroche", "Dis à Julie que j'arrive bientôt", "Lis-moi mes messages"],
    "ask-audio": ["Monte le son", "Monte le son du jeu", "Mets le volume à 30 pour cent", "Coupe le son", "Passe le son sur le casque", "Coupe le micro"],
    "ask-search": ["Cherche un guide pour Bloodborne sur YouTube", "Cherche Hades", "Ouvre Netflix", "Emmène-moi à la bibliothèque", "Ouvre les réglages du son", "Retourne à l'accueil"],
    "ask-time": ["Quel temps fera-t-il demain ?", "Quel temps fait-il à Rome ?", "Quelle heure est-il ?", "Quel jour on est ?"],
    "ask-alarm": ["Réveille-moi à 7 heures du matin", "Mets un minuteur de 10 minutes", "Rappelle-moi d'égoutter les pâtes dans 12 minutes", "Préviens-moi à 9 heures du soir", "Il reste combien de temps au minuteur ?", "Quels réveils j'ai ?", "Annule le réveil de 7 heures", "Annule tous les minuteurs"],
    "ask-pc": ["Il reste combien de batterie à la manette ?", "Active Lossless Scaling avec le multiplicateur à 2", "Je suis à combien de FPS ?", "Il me reste combien d'espace ?", "Où en sont les téléchargements ?", "Fais une capture d'écran", "Augmente la luminosité", "Active le HDR", "Mets le PC en veille prolongée"],
    "ask-chat": ["Qui es-tu ?", "Raconte-moi une blague", "Conseille-moi un jeu relaxant", "Combien font 12 fois 8 ?", "Qui a inventé les jeux vidéo ?"],
  },
  de: {
    "ask-games": ["Öffne Hollow Knight", "Setz das letzte Spiel fort", "Was soll ich heute Abend spielen?", "Wie lange habe ich Elden Ring gespielt?", "Wie lange dauert Hollow Knight?", "Wie viele Trophäen habe ich in Elden Ring?", "Installiere Stardew Valley", "Schließ das Spiel"],
    "ask-music": ["Mach ein bisschen Musik an", "Spiel Radiohead auf Spotify", "Spiel was Entspannendes", "Welches Lied ist das?", "Nächstes Lied", "Pause", "Zufallswiedergabe"],
    "ask-friends": ["Wer ist online?", "Ruf Markus auf Discord an", "Nimm den Anruf an", "Leg auf", "Schreib Julia, dass ich gleich da bin", "Lies mir meine Nachrichten vor"],
    "ask-audio": ["Mach die Musik lauter", "Mach das Spiel lauter", "Stell die Lautstärke auf 30 Prozent", "Schalte den Ton aus", "Leg den Ton auf die Kopfhörer", "Schalte das Mikrofon aus"],
    "ask-search": ["Such eine Anleitung für Bloodborne auf YouTube", "Such nach Hades", "Öffne Netflix", "Bring mich zur Bibliothek", "Öffne die Audio-Einstellungen", "Geh zur Startseite"],
    "ask-time": ["Wie wird das Wetter morgen?", "Wie ist das Wetter in Rom?", "Wie spät ist es?", "Welcher Tag ist heute?"],
    "ask-alarm": ["Weck mich um 7 Uhr morgens", "Stell einen Timer auf 10 Minuten", "Erinnere mich in 12 Minuten an die Nudeln", "Erinnere mich um 9 Uhr abends", "Wie lange läuft der Timer noch?", "Welche Wecker habe ich gestellt?", "Lösche den Wecker um 7 Uhr", "Lösche alle Timer"],
    "ask-pc": ["Wie viel Akku hat der Controller?", "Schalte Lossless Scaling mit Multiplikator 2 ein", "Wie viele FPS habe ich?", "Wie viel Speicherplatz habe ich noch?", "Wie weit sind die Downloads?", "Mach einen Screenshot", "Mach den Bildschirm heller", "Schalte HDR ein", "Schick den PC in den Ruhezustand"],
    "ask-chat": ["Wer bist du?", "Erzähl mir einen Witz", "Empfiehl mir ein entspanntes Spiel", "Wie viel ist 12 mal 8?", "Wer hat Videospiele erfunden?"],
  },
  es: {
    "ask-games": ["Abre Hollow Knight", "Sigue con el último juego", "¿A qué juego esta noche?", "¿Cuánto he jugado a Elden Ring?", "¿Cuánto dura Hollow Knight?", "¿Cuántos trofeos tengo en Elden Ring?", "Instala Stardew Valley", "Cierra el juego"],
    "ask-music": ["Pon un poco de música", "Ponme a Radiohead en Spotify", "Pon algo relajante", "¿Qué canción es esta?", "Siguiente canción", "Pausa la música", "Modo aleatorio"],
    "ask-friends": ["¿Quién está conectado?", "Llama a Marcos por Discord", "Contesta la llamada", "Cuelga", "Dile a Julia que llego enseguida", "Léeme los mensajes"],
    "ask-audio": ["Sube el volumen", "Sube el volumen del juego", "Pon el volumen al 30 por ciento", "Quita el sonido", "Pasa el sonido a los auriculares", "Apaga el micrófono"],
    "ask-search": ["Busca una guía de Bloodborne en YouTube", "Busca Hades", "Abre Netflix", "Llévame a la biblioteca", "Abre los ajustes de audio", "Vuelve al inicio"],
    "ask-time": ["¿Qué tiempo hará mañana?", "¿Qué tiempo hace en Roma?", "¿Qué hora es?", "¿Qué día es hoy?"],
    "ask-alarm": ["Despiértame a las 7 de la mañana", "Pon un temporizador de 10 minutos", "Recuérdame escurrir la pasta en 12 minutos", "Avísame a las 9 de la noche", "¿Cuánto queda del temporizador?", "¿Qué alarmas tengo?", "Cancela la alarma de las 7", "Cancela todos los temporizadores"],
    "ask-pc": ["¿Cuánta batería tiene el mando?", "Activa Lossless Scaling con el multiplicador a 2", "¿A cuántos FPS voy?", "¿Cuánto espacio libre tengo?", "¿Cómo van las descargas?", "Haz una captura", "Sube el brillo", "Activa el HDR", "Hiberna el PC"],
    "ask-chat": ["¿Quién eres?", "Cuéntame un chiste", "Recomiéndame un juego relajante", "¿Cuánto es 12 por 8?", "¿Quién inventó los videojuegos?"],
  },
  pt: {
    "ask-games": ["Abre Hollow Knight", "Continua o último jogo", "O que eu jogo hoje à noite?", "Quanto tempo eu joguei Elden Ring?", "Quanto tempo dura Hollow Knight?", "Quantos troféus eu tenho em Elden Ring?", "Instala Stardew Valley", "Fecha o jogo"],
    "ask-music": ["Coloca uma música", "Toca Radiohead no Spotify", "Toca algo relaxante", "Que música é essa?", "Próxima música", "Pausa a música", "Modo aleatório"],
    "ask-friends": ["Quem está online?", "Liga pro Marcos no Discord", "Atende a ligação", "Desliga a ligação", "Fala pra Júlia que eu já estou chegando", "Lê as minhas mensagens"],
    "ask-audio": ["Aumenta o volume", "Aumenta o volume do jogo", "Coloca o volume em 30 por cento", "Tira o som", "Passa o som para a TV", "Desliga o microfone"],
    "ask-search": ["Procura um guia de Bloodborne no YouTube", "Procura Hades", "Abre a Netflix", "Me leva pra biblioteca", "Abre as configurações de áudio", "Volta pro início"],
    "ask-time": ["Como vai estar o tempo amanhã?", "Como está o tempo em Roma?", "Que horas são?", "Que dia é hoje?"],
    "ask-alarm": ["Me acorda às 7 da manhã", "Coloca um timer de 10 minutos", "Me lembra de escorrer o macarrão em 12 minutos", "Me avisa às 9 da noite", "Quanto falta pro timer?", "Quais alarmes eu tenho?", "Cancela o alarme das 7", "Cancela todos os timers"],
    "ask-pc": ["Quanta bateria tem o controle?", "Ativa o Lossless Scaling com o multiplicador em 2", "Quantos FPS tem o jogo?", "Quanto espaço livre eu tenho?", "Como estão os downloads?", "Tira um print", "Aumenta o brilho", "Ativa o HDR", "Hiberna o PC"],
    "ask-chat": ["Quem é você?", "Me conta uma piada", "Me recomenda um jogo relaxante", "Quanto é 12 vezes 8?", "Quem inventou os videogames?"],
  },
};

export const WAKE_PHRASE: Record<AssistantLanguage, string> = { it: "Ehi Aster", en: "Hey Aster", fr: "Hey Aster", de: "Hey Aster", es: "Hey Aster", pt: "Hey Aster" };

/** The first setup's trial: what is asked to say, and what must have been understood. */
export const TRIAL: Record<AssistantLanguage, { say: string; intent: string }[]> = {
  it: [{ say: "Ehi Aster, metti un po' di musica", intent: "music.any" }, { say: "Ehi Aster, che tempo fa domani?", intent: "weather" }, { say: "Ehi Aster, a cosa gioco stasera?", intent: "game.suggest" }],
  en: [{ say: "Hey Aster, play some music", intent: "music.any" }, { say: "Hey Aster, what's the weather tomorrow?", intent: "weather" }, { say: "Hey Aster, what should I play tonight?", intent: "game.suggest" }],
  fr: [{ say: "Hey Aster, mets de la musique", intent: "music.any" }, { say: "Hey Aster, quel temps fera-t-il demain ?", intent: "weather" }, { say: "Hey Aster, on joue à quoi ce soir ?", intent: "game.suggest" }],
  de: [{ say: "Hey Aster, mach ein bisschen Musik an", intent: "music.any" }, { say: "Hey Aster, wie wird das Wetter morgen?", intent: "weather" }, { say: "Hey Aster, was soll ich heute Abend spielen?", intent: "game.suggest" }],
  es: [{ say: "Hey Aster, pon un poco de música", intent: "music.any" }, { say: "Hey Aster, ¿qué tiempo hará mañana?", intent: "weather" }, { say: "Hey Aster, ¿a qué juego esta noche?", intent: "game.suggest" }],
  pt: [{ say: "Hey Aster, coloca uma música", intent: "music.any" }, { say: "Hey Aster, como vai estar o tempo amanhã?", intent: "weather" }, { say: "Hey Aster, o que eu jogo hoje à noite?", intent: "game.suggest" }],
};
