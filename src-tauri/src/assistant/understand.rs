// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! From the words heard to what the person wants: a command with its details, or a question with a written answer.
//! No model and nothing kept running: two text files read when the assistant is called.
use super::sound::{Language, Name, from_start, nearest, sounds};
use super::tongue;
use std::cell::RefCell;
use std::collections::HashMap;

/// A piece of a sentence as written in the file: `(a|b)` one of them, `[a]` maybe, `{name}` any words, `<name>` a group written once.
#[derive(Clone, Debug)]
enum Node { Word(String), Seq(Vec<Node>), Alt(Vec<Node>), Maybe(Box<Node>), Slot(String) }

struct Command { intent: String, sentence: Node }

struct Question { id: String, answers: Vec<String> }

pub struct Understanding {
    language: Language,
    commands: Vec<Command>,
    /// The closed lists: name → (value, ways to say it).
    lists: HashMap<String, Vec<(String, Vec<Vec<String>>)>>,
    questions: Vec<Question>,
    /// One per way of asking: the question it belongs to and the weight of each trait.
    ways: Vec<(usize, HashMap<u64, f32>)>,
    weights: HashMap<u64, f32>,
    /// The roots each question uses, in all its ways.
    words: Vec<std::collections::HashSet<String>>,
    same: HashMap<String, String>,
    /// What this PC has under a free word: the games of the library for {game}, the friends for {friend}.
    names: HashMap<String, Vec<Name>>,
    /// Those that may also be something this PC does not have: an artist, a city.
    open: std::collections::HashSet<String>,
    /// The words of the commands, as they sound.
    spelled: HashMap<String, Vec<char>>,
    /// And those of the closed lists: name → (value, how each way sounds).
    list_sounds: HashMap<String, Vec<(String, Vec<Vec<char>>)>>,
    /// In the sentence being read, whether the words between two places are one of the names of a slot that takes only those.
    there: RefCell<HashMap<(&'static str, usize, usize), bool>>,
}

/// The names that take the place of any words are few and fall in ordinary sentences: how near one of them must be.
/// «Attiva la modalità aereo» is not a setting of Aster, and «metti Chill Bill» stays a song.
const ONLY: [(&str, f32); 2] = [("setting", 0.8), ("app", 0.86)];

#[derive(Debug, Clone, PartialEq)]
pub enum Meaning {
    /// `ask`: understood by sound but not for sure, better to ask first; `or` is the other name it could be.
    Command { intent: String, details: Vec<(String, String)>, ask: bool, or: Option<String> },
    Question { id: String, answers: Vec<String> },
    Unknown,
}

/// Every way a sentence without free words can be said, up to a point.
fn spoken(node: &Node) -> Vec<Vec<String>> {
    const MOST: usize = 240;
    match node {
        Node::Word(word) => vec![vec![word.clone()]],
        Node::Slot(_) => vec![],
        Node::Maybe(inner) => { let mut all = vec![vec![]]; all.extend(spoken(inner)); all }
        Node::Alt(choices) => choices.iter().flat_map(spoken).collect(),
        Node::Seq(row) => row.iter().fold(vec![vec![]], |so_far, node| {
            let next = spoken(node);
            let mut all = vec![];
            // Taken here and there, not the first ones only: the last choices count as much.
            for (n, tail) in next.iter().enumerate() { for (m, head) in so_far.iter().enumerate() {
                if so_far.len() * next.len() > MOST && (n * 7 + m * 3) % (so_far.len() * next.len() / MOST + 1) != 0 { continue; }
                all.push([head.clone(), tail.clone()].concat());
            } }
            all
        }),
    }
}

/// Lower case, no accents, no punctuation: what a recogniser adds or drops at its own pleasure.
pub fn plain(text: &str, language: Language) -> Vec<String> {
    let mut flat = String::with_capacity(text.len());
    let own = tongue::of(language);
    let sign = |at: usize, italian: &str, english: &str| own.map_or_else(|| if language == Language::Italian { italian } else { english }.to_owned(), |own| own.sign(at));
    // «l'album» is two words where the article leans on the next one, «what's» is one.
    let leaning = matches!(language, Language::Italian | Language::French | Language::Portuguese);
    let text = if text.contains(['+', '×', '÷', '%']) { text.replace(" + ", &sign(0, " piu ", " plus ")).replace(" × ", &sign(1, " per ", " times ")).replace(" ÷ ", &sign(2, " diviso ", " divided by ")).replace('%', &sign(3, " per cento ", " percent ")) } else { text.to_owned() };
    for c in text.replace(['\'', '’'], if leaning { " " } else { "" }).chars().flat_map(char::to_lowercase) {
        let letter = match c {
            'œ' => { flat.push('o'); 'e' }
            'æ' => { flat.push('a'); 'e' }
            'ã' => 'a', 'õ' => 'o',
            'à' | 'á' | 'â' | 'ä' => 'a', 'è' | 'é' | 'ê' | 'ë' => 'e', 'ì' | 'í' | 'î' | 'ï' => 'i',
            'ò' | 'ó' | 'ô' | 'ö' => 'o', 'ù' | 'ú' | 'û' | 'ü' => 'u', 'ñ' => 'n', 'ç' => 'c',
            c if c.is_alphanumeric() => c,
            _ => ' ',
        };
        flat.push(letter);
    }
    flat.split_whitespace().map(str::to_owned).collect()
}

/// The words that carry nothing: the name called, the courtesies.
fn stripped(mut words: Vec<String>, language: Language) -> Vec<String> {
    // The recogniser sometimes writes them as in a text message.
    if language == Language::Italian { for w in &mut words { match w.as_str() { "ki" => *w = "chi".into(), "ke" => *w = "che".into(), _ => {} } } }
    const CALLS: [&str; 11] = ["ehi", "hey", "ei", "ehy", "hei", "ok", "okay", "ciao", "senti", "hi", "hello"];
    const NAMES: [&str; 6] = ["aster", "astra", "ester", "asters", "haster", "easter"];
    const OTHER_CALLS: [&str; 7] = ["he", "salut", "bonjour", "hallo", "hola", "oi", "ola"];
    let own = tongue::of(language);
    if words.len() > 1 && (CALLS.contains(&words[0].as_str()) || own.is_some() && OTHER_CALLS.contains(&words[0].as_str())) && NAMES.contains(&words[1].as_str()) { if words.len() > 2 { words.drain(..2); } else { words.pop(); } }
    else if words.len() > 1 && NAMES.contains(&words[0].as_str()) { words.remove(0); }
    if words.len() > 1 && words.last().is_some_and(|w| w == "aster") { words.pop(); }
    let courtesies: &[&[&str]] = match language {
        Language::Italian => &[&["per", "favore"], &["per", "piacere"], &["per", "cortesia"], &["grazie", "mille"], &["dai"], &["grazie"]],
        Language::English => &[&["please"], &["thank", "you"], &["thanks"], &["for", "me"], &["right", "now"]],
        _ => &[],
    };
    for polite in courtesies.iter().copied().chain(own.into_iter().flat_map(|own| own.polite.iter().map(Vec::as_slice))) {
        if words.len() > polite.len() {
            if words.ends_with_words(polite) { let n = words.len() - polite.len(); words.truncate(n); }
            else if words.starts_with_words(polite) { words.drain(..polite.len()); }
        }
    }
    words
}

trait Ends { fn ends_with_words(&self, tail: &[&str]) -> bool; fn starts_with_words(&self, head: &[&str]) -> bool; }
impl Ends for Vec<String> {
    fn ends_with_words(&self, tail: &[&str]) -> bool { self.len() >= tail.len() && self[self.len() - tail.len()..].iter().zip(tail).all(|(a, b)| a == b) }
    fn starts_with_words(&self, head: &[&str]) -> bool { self.len() >= head.len() && self.iter().zip(head).all(|(a, b)| a == b) }
}

/// Same word, or one letter heard wrong in a word long enough not to become another.
fn same_word(a: &str, b: &str) -> bool {
    if a == b { return true; }
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    if a.len().min(b.len()) < 6 || a.len().abs_diff(b.len()) > 1 || a[0] != b[0] { return false; }
    let head = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let tail = a.iter().rev().zip(b.iter().rev()).take_while(|(x, y)| x == y).count();
    head + tail + 1 >= a.len().max(b.len())
}

struct Reader<'a> { text: Vec<char>, at: usize, groups: &'a HashMap<String, Node>, language: Language }
impl Reader<'_> {
    fn any(&mut self) -> Result<Node, String> {
        let mut choices = vec![self.row()?];
        while self.text.get(self.at) == Some(&'|') { self.at += 1; choices.push(self.row()?); }
        Ok(if choices.len() == 1 { choices.pop().unwrap() } else { Node::Alt(choices) })
    }
    fn row(&mut self) -> Result<Node, String> {
        let mut row = Vec::new();
        while let Some(&c) = self.text.get(self.at) {
            match c {
                '|' | ')' | ']' => break,
                '(' => { self.at += 1; row.push(self.any()?); self.close(')')?; }
                '[' => { self.at += 1; let inner = self.any()?; self.close(']')?; row.push(Node::Maybe(Box::new(inner))); }
                '{' => { let name = self.name('}')?; row.push(Node::Slot(name)); }
                '<' => { let name = self.name('>')?; row.push(self.groups.get(&name).cloned().ok_or_else(|| format!("unknown group: {name}"))?); }
                c if c.is_whitespace() => self.at += 1,
                _ => {
                    let from = self.at;
                    while self.text.get(self.at).is_some_and(|c| !c.is_whitespace() && !"|()[]{}<>".contains(*c)) { self.at += 1; }
                    row.extend(plain(&self.text[from..self.at].iter().collect::<String>(), self.language).into_iter().map(Node::Word));
                }
            }
        }
        Ok(Node::Seq(row))
    }
    fn close(&mut self, with: char) -> Result<(), String> {
        if self.text.get(self.at) != Some(&with) { return Err(format!("no «{with}» in: {}", self.text.iter().collect::<String>())); }
        self.at += 1; Ok(())
    }
    fn name(&mut self, end: char) -> Result<String, String> {
        let from = self.at + 1;
        while self.text.get(self.at).is_some_and(|c| *c != end) { self.at += 1; }
        let name = self.text[from.min(self.at)..self.at].iter().collect(); self.close(end)?; Ok(name)
    }
}

fn spell(node: &Node, language: Language, into: &mut HashMap<String, Vec<char>>) {
    match node {
        Node::Word(w) => { if !into.contains_key(w) { into.insert(w.clone(), sounds(std::slice::from_ref(w), language)); } }
        Node::Seq(all) | Node::Alt(all) => all.iter().for_each(|n| spell(n, language, into)),
        Node::Maybe(inner) => spell(inner, language, into),
        Node::Slot(_) => {}
    }
}

/// A command recognised by its sound: how much the whole is alike, how much the name in it, and whether another one is as near.
struct Near { intent: String, details: Vec<(String, String)>, alike: f32, name: f32, tie: bool }

/// Not to be done on a guess.
const CAREFUL: [&str; 8] = ["game.close", "game.install", "friends.call", "friends.write", "friends.hangup", "pc.off", "pc.restart", "pc.hibernate"];

/// How far a sentence of sounds has been followed: the sounds explained, those left to a free word, and what did not match.
/// `off`: how badly the worst name matched.
#[derive(Clone, Default)]
struct Heard { known: usize, loose: usize, cost: f32, off: f32, details: Vec<(String, String)> }

struct Ear<'a> {
    it: &'a Understanding, heard: Vec<char>, starts: Vec<usize>, words: &'a [String], budget: f32,
    /// For each slot and place, the nearest name for every end.
    near: HashMap<(&'a str, usize), Vec<(usize, f32, &'a str)>>,
    best: Option<(f32, f32, Vec<(String, String)>, f32)>, steps: usize,
}
impl<'a> Ear<'a> {
    fn go(&mut self, left: &mut Vec<&'a Node>, at: usize, so_far: Heard) {
        self.steps += 1;
        if so_far.cost > self.budget || self.steps > 20_000 { return; }
        let Some(node) = left.pop() else {
            if at == self.heard.len() && so_far.known >= 4 {
                let alike = 1.0 - so_far.cost / so_far.known as f32;
                let score = so_far.known as f32 - 2.5 * so_far.cost - 0.7 * so_far.loose as f32;
                if self.best.as_ref().is_none_or(|b| score > b.0) { self.best = Some((score, alike, so_far.details, 1.0 - so_far.off)); }
            }
            return;
        };
        let it = self.it;
        match node {
            Node::Word(word) => for (end, cost) in self.ends(&it.spelled[word], at) {
                self.go(&mut left.clone(), end, Heard { known: so_far.known + end - at, cost: so_far.cost + cost, ..so_far.clone() });
            },
            Node::Seq(row) => { let mut path = left.clone(); path.extend(row.iter().rev()); self.go(&mut path, at, so_far); }
            Node::Alt(choices) => for one in choices { let mut path = left.clone(); path.push(one); self.go(&mut path, at, so_far.clone()); },
            Node::Maybe(inner) => { let mut path = left.clone(); path.push(inner); self.go(&mut path, at, so_far.clone()); self.go(&mut left.clone(), at, so_far); }
            Node::Slot(name) => {
                let known = |value: &str, end: usize, cost: f32| { let mut next = so_far.clone(); next.known += end - at; next.cost += cost; let one = (name.clone(), value.to_owned()); if !next.details.contains(&one) { next.details.push(one); } next };
                if let Some(list) = it.list_sounds.get(name) {
                    for (value, ways) in list { for way in ways { for (end, cost) in self.ends(way, at) { let next = known(value, end, cost); self.go(&mut left.clone(), end, next); } } }
                } else if let Some(names) = it.names.get(name).filter(|n| !n.is_empty()) {
                    if !self.near.contains_key(&(name.as_str(), at)) {
                        let mut ends: Vec<(usize, f32, &'a str)> = vec![(0, f32::MAX, ""); self.heard.len() + 1 - at];
                        for one in names { for way in &one.ways { for (n, cost) in from_start(way, &self.heard[at..]).into_iter().enumerate() { if cost < ends[n].1 { ends[n] = (at + n, cost, &one.name); } } } }
                        let good = ends.into_iter().enumerate().filter(|(n, e)| *n > 1 && e.1 <= 0.32 * *n as f32).map(|(_, e)| e).collect();
                        self.near.insert((name.as_str(), at), good);
                    }
                    for (end, cost, value) in self.near[&(name.as_str(), at)].clone() { let mut next = known(value, end, cost); next.off = next.off.max(cost / (end - at) as f32); self.go(&mut left.clone(), end, next); }
                } else if name == "game" || ONLY.iter().any(|(only, _)| only == name) { // Only guessed among those this PC has.
                } else if let Ok(from) = self.starts.binary_search(&at) {
                    for to in from + 1..self.starts.len() {
                        let end = self.starts[to]; let mut next = so_far.clone(); next.loose += end - at; next.details.push((name.clone(), self.words[from..to].join(" ")));
                        self.go(&mut left.clone(), end, next);
                    }
                }
            }
        }
    }
    /// Where a word may end, and what it costs.
    fn ends(&self, word: &[char], at: usize) -> Vec<(usize, f32)> {
        let rest = &self.heard[at..(at + word.len() + 2).min(self.heard.len())];
        let most = 0.4 * word.len() as f32 + 0.1;
        let mut row = from_start(word, rest);
        // «metti il»: the sound shared by two words is heard once.
        if at > 0 && word.len() > 1 && word[0] == self.heard[at - 1] { for (a, b) in row.iter_mut().zip(from_start(&word[1..], rest)) { *a = a.min(b); } }
        row.into_iter().enumerate().skip(1).filter(|(_, cost)| *cost <= most).map(|(n, cost)| (at + n, cost)).collect()
    }
}

/// How well a sentence fits: the more words it names itself, the better.
#[derive(Clone, Default)]
struct Fit { named: usize, loose: usize, skipped: usize, details: Vec<(String, String)> }

impl Understanding {
    pub fn read(language: Language, commands: &str, questions: &str, synonyms: &str) -> Result<Self, String> {
        let plain = |text: &str| plain(text, language);
        let mut it = Understanding { language, commands: vec![], lists: HashMap::new(), questions: vec![], ways: vec![], weights: HashMap::new(), words: vec![], same: HashMap::new(), names: HashMap::new(), open: Default::default(), spelled: HashMap::new(), list_sounds: HashMap::new(), there: Default::default() };
        let (mut groups, mut intent) = (HashMap::new(), String::new());
        for line in commands.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with('#')) {
            if let Some(rest) = line.strip_prefix('@') {
                let (name, text) = rest.split_once('=').ok_or(line)?;
                let node = Reader { text: text.chars().collect(), at: 0, groups: &groups, language }.any()?;
                groups.insert(name.trim().to_owned(), node);
            } else if let Some(rest) = line.strip_prefix('%') {
                let (name, text) = rest.split_once('=').ok_or(line)?;
                let list = text.split('|').map(|one| {
                    let (value, ways) = one.split_once(':').unwrap_or((one, one));
                    (value.trim().to_owned(), ways.split(',').map(plain).collect())
                }).collect();
                it.lists.insert(name.trim().to_owned(), list);
            } else if let Some(name) = line.strip_prefix("== ") { intent = name.trim().to_owned(); }
            else { it.commands.push(Command { intent: intent.clone(), sentence: Reader { text: line.chars().collect(), at: 0, groups: &groups, language }.any()? }); }
        }
        for line in synonyms.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with('#')) {
            let mut words = line.split(',').map(|w| stem(w.trim(), language));
            if let Some(first) = words.next() { for other in words { it.same.insert(other, first.clone()); } }
        }
        let mut asked: Vec<(usize, Vec<u64>)> = vec![];
        for line in questions.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with('#')) {
            let (ways, answers) = line.split_once(" > ").ok_or_else(|| format!("a question without an answer: {line}"))?;
            let ways: Vec<&str> = ways.split('|').map(str::trim).filter(|w| !w.is_empty()).collect();
            let at = it.questions.len();
            for way in &ways { asked.push((at, it.traits(&plain(way)))); }
            it.words.push(ways.iter().flat_map(|way| it.roots(&plain(way))).collect());
            it.questions.push(Question { id: ways[0].to_owned(), answers: answers.split("||").map(|a| a.trim().to_owned()).collect() });
        }
        // A command with no detail of its own is also known by likeness: nobody says it exactly as it is written.
        for command in &it.commands {
            let mut ways = spoken(&command.sentence);
            ways.retain(|way| !way.is_empty());
            if ways.is_empty() { continue; }
            let at = it.questions.iter().position(|q| q.answers.is_empty() && q.id == command.intent).unwrap_or_else(|| {
                it.questions.push(Question { id: command.intent.clone(), answers: vec![] }); it.words.push(Default::default()); it.questions.len() - 1
            });
            for way in ways { let roots = it.roots(&way); it.words[at].extend(roots); asked.push((at, it.traits(&way))); }
        }
        let mut spelled = HashMap::new();
        for command in &it.commands { spell(&command.sentence, language, &mut spelled); }
        it.spelled = spelled;
        it.list_sounds = it.lists.iter().map(|(name, list)| (name.clone(), list.iter().map(|(value, ways)| (value.clone(), ways.iter().map(|way| sounds(way, language)).collect())).collect())).collect();
        let mut seen: HashMap<u64, usize> = HashMap::new();
        for (_, traits) in &asked { let mut once = traits.clone(); once.sort_unstable(); once.dedup(); for t in once { *seen.entry(t).or_default() += 1; } }
        let total = asked.len() as f32;
        it.weights = seen.into_iter().map(|(t, n)| (t, (1.0 + total / n as f32).ln())).collect();
        it.ways = asked.into_iter().map(|(at, traits)| (at, it.weighed(&traits).0)).collect();
        Ok(it)
    }

    /// The names this PC knows for a free word: «game», «friend». `open`: others are possible too.
    pub fn names(&self, slot: &str) -> &[Name] { self.names.get(slot).map_or(&[], Vec::as_slice) }

    pub fn know<'a>(&mut self, slot: &str, open: bool, names: impl Iterator<Item = &'a str>) { 
        if open { self.open.insert(slot.to_owned()); }
        let language = self.language;
        self.names.insert(slot.to_owned(), names.map(|n| Name::new(n, language, |text| plain(text, language))).collect());
    }


    /// «Non so a cosa giocare, scegli tu»: when the whole says nothing, each piece between two pauses is tried, the last first.
    pub fn meaning(&self, heard: &str) -> Meaning {
        let whole = self.piece(heard);
        if whole != Meaning::Unknown { return whole; }
        let pieces: Vec<&str> = heard.split([',', ';', '.', ':', '?', '!']).filter(|p| !p.trim().is_empty()).collect();
        if pieces.len() < 2 { return Meaning::Unknown; }
        pieces.iter().rev().map(|p| self.piece(p)).find(|m| *m != Meaning::Unknown).unwrap_or(Meaning::Unknown)
    }

    fn piece(&self, heard: &str) -> Meaning {
        let that = tongue::of(self.language).map_or_else(|| if self.language == Language::Italian { " che " } else { " that " }.to_owned(), |own| own.sign(4));
        let words = stripped(plain(&heard.replacen(": ", &that, 1), self.language), self.language);
        if words.is_empty() { return Meaning::Unknown; }
        self.there.borrow_mut().clear();
        let mut best: Option<(&str, Fit)> = None;
        // First to the letter. Then without the words that only fill, where the letter left something to guess.
        for skips in [0, 2] {
            if best.as_ref().is_some_and(|(_, fit)| fit.loose == 0) { break; }
            for command in &self.commands {
                let mut found = None;
                self.fit(&mut vec![&command.sentence], &words, 0, Fit { skipped: skips, ..Fit::default() }, &mut found);
                if let Some(fit) = found.filter(|fit| best.as_ref().is_none_or(|(_, b)| better(fit, b))) { best = Some((&command.intent, fit)); }
            }
        }
        let question = self.asked(&words);
        let letter = best.map(|(intent, fit)| (intent, fit.loose, self.named(fit.details)));
        // To the letter and with names this PC has: nothing left to guess.
        let settled = letter.as_ref().is_some_and(|(_, loose, (_, near, _))| *loose == 0 || near.is_some_and(|n| n >= 0.8) || near.is_none());
        // «Fai partire Hades»: said of music too, but this PC has a game with that name.
        let listens = |w: &String| match self.language {
            Language::Italian => ["ascolt", "sentir"].iter().any(|l| w.starts_with(l)),
            // Whole words: «hear» is also how «Hearts of Iron» begins.
            Language::English => ["listen", "listening", "hear", "hearing"].contains(&w.as_str()),
            _ => tongue::of(self.language).is_some_and(|own| own.listen.iter().any(|l| w.starts_with(l))),
        };
        let sung = letter.as_ref().filter(|(intent, loose, _)| *intent == "music.play" && *loose > 0).and_then(|(_, _, (details, ..))| match details.as_slice() { [(slot, value)] if slot == "music" => Some(value.clone()), _ => None });
        if let Some(value) = sung.filter(|_| !words.iter().any(listens)) {
            let (game, near, or) = self.named(vec![("game".to_owned(), value)]);
            if near.is_some_and(|n| n >= 0.8) { return Meaning::Command { intent: "game.play".to_owned(), details: game, ask: or.is_some() || near.is_some_and(|n| n < 0.9), or }; }
        }
        let sure = question.map_or(0.0, |(_, sure)| sure);
        if let Some(found) = (!settled && sure <= 0.86).then(|| self.by_sound(&words)).flatten().filter(|found| sure < SURE || found.alike > 0.9) {
            let (details, _, or) = self.named(found.details);
            let careful = CAREFUL.contains(&found.intent.as_str()) && found.alike < 0.95;
            return Meaning::Command { intent: found.intent, details, ask: careful || found.tie || found.alike < 0.87 || found.name < 0.8 || or.is_some(), or };
        }
        let best = letter;
        match (best, question) {
            // A sentence that leaves most of its words to a detail gives way to a question asked almost to the letter.
            (Some((_, loose, _)), Some((at, sure))) if loose > 0 && sure > 0.86 => self.answer(at),
            (Some((intent, _, (details, near, or))), _) => Meaning::Command { intent: intent.to_owned(), details, ask: near.is_some_and(|n| n < 0.8) || or.is_some(), or },
            (None, Some((at, sure))) if sure >= SURE => self.answer(at),
            _ => Meaning::Unknown,
        }
    }

    fn answer(&self, at: usize) -> Meaning {
        if self.questions[at].answers.is_empty() { return Meaning::Command { intent: self.questions[at].id.clone(), details: vec![], ask: false, or: None }; }
        Meaning::Question { id: self.questions[at].id.clone(), answers: self.questions[at].answers.clone() }
    }

    /// Whether these words can stand for a slot: any words for most of them, a name this PC has for the ones in `ONLY`.
    fn belongs(&self, slot: &str, words: &[String], at: usize, end: usize) -> bool {
        let Some((slot, enough)) = ONLY.iter().find(|(only, _)| *only == slot) else { return true };
        if end - at > 9 { return false; }
        if let Some(known) = self.there.borrow().get(&(*slot, at, end)) { return *known; }
        let found = self.names.get(*slot).is_some_and(|names| nearest(&words[at..end], names, self.language).is_some_and(|(_, alike, _)| alike >= *enough));
        self.there.borrow_mut().insert((*slot, at, end), found);
        found
    }

    /// Free words that should be a name of this PC take that name; how near it was, and the other one it could be.
    fn named(&self, mut details: Vec<(String, String)>) -> (Vec<(String, String)>, Option<f32>, Option<String>) {
        let (mut near, mut or) = (None, None);
        for (slot, value) in &mut details {
            let Some(names) = self.names.get(slot).filter(|n| !n.is_empty()) else { continue };
            let found = nearest(&plain(value, self.language), names, self.language);
            if self.open.contains(slot) {
                if let Some((name, ..)) = found.filter(|(_, alike, _)| *alike >= 0.8 && value.len() >= 6) { *value = name.to_owned(); }
                continue;
            }
            near = Some(found.map_or(0.0, |(_, alike, _)| alike));
            if let Some((name, _, second)) = found.filter(|(_, alike, _)| *alike >= 0.68) { *value = name.to_owned(); or = second.map(str::to_owned); }
        }
        (details, near, or)
    }

    /// When the letters say nothing: the whole sentence as a row of sounds, against every command. «A via el den ring» is «avvia Elden Ring».
    fn by_sound(&self, words: &[String]) -> Option<Near> {
        let mut ear = Ear { it: self, heard: vec![], starts: vec![], words, budget: 0.0, near: HashMap::new(), best: None, steps: 0 };
        for word in words {
            ear.starts.push(ear.heard.len());
            for s in sounds(std::slice::from_ref(word), self.language) { if ear.heard.last() != Some(&s) { ear.heard.push(s); } }
        }
        ear.starts.push(ear.heard.len());
        if ear.heard.len() < 5 || ear.heard.len() > 70 { return None; }
        ear.budget = 0.26 * ear.heard.len() as f32;
        let mut found: Vec<(f32, f32, &str, Vec<(String, String)>, f32)> = vec![];
        for command in &self.commands {
            ear.best = None; ear.steps = 0;
            ear.go(&mut vec![&command.sentence], 0, Heard::default());
            if let Some((score, alike, details, name)) = ear.best.take() { found.push((score, alike, &command.intent, details, name)); }
        }
        found.sort_by(|a, b| b.0.total_cmp(&a.0));
        let first = found.first()?;
        if first.1 < if ear.heard.len() < 9 { 0.84 } else { 0.78 } { return None; }
        let tie = found.iter().skip(1).any(|f| (f.2 != first.2 || f.3 != first.3) && first.0 - f.0 < 0.5);
        Some(Near { intent: first.2.to_owned(), details: first.3.clone(), alike: first.1, name: first.4, tie })
    }

    /// Tries every way through the sentence; keeps the best that uses all the words heard.
    fn fit<'a>(&'a self, left: &mut Vec<&'a Node>, words: &[String], at: usize, so_far: Fit, best: &mut Option<Fit>) {
        let Some(node) = left.pop() else {
            let mut at = at;
            let mut so_far = so_far;
            while so_far.skipped > 0 && words.get(at).is_some_and(|w| filler(w, self.language)) { at += 1; so_far.skipped -= 1; }
            if at == words.len() && best.as_ref().is_none_or(|b| better(&so_far, b)) { *best = Some(so_far); }
            return;
        };
        // `skipped` counts down the fillers that may still be passed over.
        if so_far.skipped > 0 && (matches!(node, Node::Word(_)) || matches!(node, Node::Slot(name) if self.lists.contains_key(name))) && words.get(at).is_some_and(|w| filler(w, self.language)) {
            let mut path = left.clone(); path.push(node);
            self.fit(&mut path, words, at + 1, Fit { skipped: so_far.skipped - 1, ..so_far.clone() }, best);
        }
        match node {
            Node::Word(word) => if words.get(at).is_some_and(|heard| same_word(heard, word)) {
                self.fit(left, words, at + 1, Fit { named: so_far.named + 1, ..so_far }, best);
            },
            Node::Seq(row) => { let had = left.len(); left.extend(row.iter().rev()); self.fit(left, words, at, so_far, best); left.truncate(had); }
            Node::Alt(choices) => for one in choices { let mut path = left.clone(); path.push(one); self.fit(&mut path, words, at, so_far.clone(), best); },
            Node::Maybe(inner) => {
                let mut path = left.clone(); path.push(inner);
                self.fit(&mut path, words, at, so_far.clone(), best);
                self.fit(&mut left.clone(), words, at, so_far, best);
            }
            Node::Slot(name) => match self.lists.get(name) {
                Some(list) => for (value, ways) in list { for way in ways {
                    let heard = &words[at..];
                    // «setenta» is seventy, never a badly heard «sesenta»: what is said to the letter leaves out what resembles it.
                    if heard.len() >= way.len() && heard.iter().zip(way).all(|(a, b)| same_word(a, b))
                        && (heard.starts_with(way) || !list.iter().any(|(_, others)| others.iter().any(|other| other.len() == way.len() && heard.starts_with(other)))) {
                        let mut next = so_far.clone(); next.named += way.len(); let detail = (name.clone(), value.clone()); if !next.details.contains(&detail) { next.details.push(detail); }
                        self.fit(&mut left.clone(), words, at + way.len(), next, best);
                    }
                } },
                None => for end in at + 1..=words.len() {
                    if !self.belongs(name, words, at, end) { continue; }
                    let mut next = so_far.clone(); next.loose += end - at; next.details.push((name.clone(), words[at..end].join(" ")));
                    self.fit(&mut left.clone(), words, end, next, best);
                },
            },
        }
        left.push(node);
    }

    fn asked(&self, words: &[String]) -> Option<(usize, f32)> {
        let (mine, unknown) = self.weighed(&self.traits(words));
        let (mut first, mut second) = ((usize::MAX, 0.0f32), 0.0f32);
        for (at, way) in &self.ways {
            let (small, big) = if mine.len() < way.len() { (&mine, way) } else { (way, &mine) };
            let alike: f32 = small.iter().filter_map(|(t, w)| big.get(t).map(|v| v * w)).sum();
            if alike > first.1 { if first.0 != *at { second = first.1; } first = (*at, alike); }
            else if *at != first.0 && alike > second { second = alike; }
        }
        // Words no question has ever used, and two questions equally near, both make it less certain.
        if first.0 == usize::MAX { return None; }
        // «Il fiume più lungo d'Europa» is not «d'Italia»: a word that counts and that this question never uses makes it another one.
        let other = self.roots(words).iter().zip(words).filter(|(root, word)| word.len() > 3 && !soft(word, self.language)
            && !self.words[first.0].iter().any(|own| own == *root || same_word(own, root))).count();
        Some((first.0, first.1 * (1.0 - 0.2 * unknown) - 0.15 * other as f32 - if first.1 - second < 0.04 { 0.08 } else { 0.0 }))
    }

    fn roots(&self, words: &[String]) -> Vec<String> { words.iter().map(|w| { let s = stem(w, self.language); self.same.get(&s).cloned().unwrap_or(s) }).collect() }

    /// The roots of the words, the pairs of neighbours, and the three-letter pieces that survive a word heard badly.
    fn traits(&self, words: &[String]) -> Vec<u64> {
        let roots = self.roots(words);
        let mut all: Vec<u64> = roots.iter().map(|r| mark(1, r)).collect();
        all.extend(roots.windows(2).map(|p| mark(2, &p.join(" "))));
        for root in roots.iter().filter(|r| r.len() > 3) {
            let letters: Vec<char> = format!("^{root}").chars().collect();
            all.extend(letters.windows(3).map(|w| mark(3, &w.iter().collect::<String>())));
        }
        all
    }

    /// Weights with length one, and how much of the sentence is made of words never seen.
    fn weighed(&self, traits: &[u64]) -> (HashMap<u64, f32>, f32) {
        let (mut out, mut unknown, mut roots) = (HashMap::new(), 0.0f32, 0.0f32);
        for t in traits {
            let kind = t >> 60; let part = match kind { 1 => 1.0, 2 => 0.6, _ => 0.22 };
            if kind == 1 { roots += 1.0; if !self.weights.contains_key(t) { unknown += 1.5; } }
            *out.entry(*t).or_insert(0.0) += part * self.weights.get(t).copied().unwrap_or(4.0);
        }
        let long = out.values().map(|v| v * v).sum::<f32>().sqrt().max(1e-6);
        out.values_mut().for_each(|v| *v /= long);
        (out, if roots > 0.0 { unknown / roots } else { 1.0 })
    }
}

/// Words that only fill a command: passed over when the sentence says nothing without doing so.
const FILL: [&str; 22] = ["pure", "un", "po", "mio", "mia", "miei", "mie", "mi", "ma", "allora", "adesso", "ora", "subito", "anche", "tutti", "tutto", "sempre", "proprio", "magari", "pero", "intanto", "fuori"];
const ENGLISH_FILL: [&str; 20] = ["a", "an", "the", "my", "some", "just", "now", "well", "so", "then", "also", "bit", "little", "up", "maybe", "again", "right", "quickly", "all", "um"];
fn filler(word: &str, language: Language) -> bool { match language { Language::Italian => FILL.contains(&word), Language::English => ENGLISH_FILL.contains(&word), _ => tongue::of(language).is_some_and(|own| own.fill.contains(&word)) } }

/// Words people add without changing the question.
const SOFT: [&str; 61] = ["dovrei", "dovresti", "potrei", "posso", "conosci", "qualche", "alcuni", "miei", "tuoi", "vostro", "nostro", "sempre", "praticamente", "allora", "invece", "forse", "magari", "proprio", "davvero", "oggi", "adesso", "secondo", "sacco", "parola", "significa", "dimmi", "dirmi", "puoi", "potresti", "vorrei", "voglio", "questo", "questa", "quello", "quella", "come", "cosa", "quale", "qual", "quanto", "quando", "della", "dello", "delle", "degli", "dalla", "nella", "sulla", "tutto", "sono", "fare", "faccio", "poco", "molto", "anche", "ancora", "stato", "stata", "deve", "mille", "aster"];
const ENGLISH_SOFT: [&str; 47] = ["should", "could", "would", "know", "some", "your", "always", "then", "maybe", "really", "today", "tonight", "right", "word", "mean", "tell", "want", "like", "this", "that", "these", "those", "what", "whats", "which", "when", "where", "with", "about", "from", "into", "have", "does", "much", "many", "very", "also", "still", "been", "must", "there", "here", "just", "ever", "please", "actually", "aster"];
fn soft(word: &str, language: Language) -> bool { match language { Language::Italian => SOFT.contains(&word), Language::English => ENGLISH_SOFT.contains(&word), _ => tongue::of(language).is_some_and(|own| own.soft.contains(&word)) } }

/// From here up a question counts as understood.
const SURE: f32 = 0.55;

fn better(a: &Fit, b: &Fit) -> bool { (a.named, std::cmp::Reverse(a.loose), std::cmp::Reverse(a.details.len())) > (b.named, std::cmp::Reverse(b.loose), std::cmp::Reverse(b.details.len())) }

fn mark(kind: u64, text: &str) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325u64;
    for b in text.bytes() { h = (h ^ b as u64).wrapping_mul(0x0100_0000_01b3); }
    (h >> 4) | kind << 60
}

/// The endings away: «giochi», «gioco» and «giocare» meet, «games» and «game» too.
fn stem(word: &str, language: Language) -> String {
    if language == Language::English { return english_stem(word); }
    if let Some(own) = tongue::of(language) {
        return own.ends.iter().find_map(|end| word.strip_suffix(end).filter(|root| root.chars().count() >= 3)).unwrap_or(word).to_owned();
    }
    const ENDS: [&str; 36] = ["iscimi", "atore", "atori", "armi", "ermi", "irmi", "ami", "imi", "amento", "azione", "azioni", "issimo", "issima", "ando", "endo", "are", "ere", "ire", "ato", "ata", "ati", "ate", "uto", "uta", "ito", "ita", "iamo", "erei", "arei", "ano", "ono", "hi", "he", "ia", "io", "ie"];
    if word.len() <= 3 { return word.to_owned(); }
    for end in ENDS { if let Some(root) = word.strip_suffix(end).filter(|root| root.len() >= 3) { return root.to_owned(); } }
    match word.strip_suffix(['a', 'e', 'i', 'o']) { Some(root) if root.len() >= 3 => root.to_owned(), _ => word.to_owned() }
}
fn english_stem(word: &str) -> String {
    if word.len() <= 3 { return word.to_owned(); }
    for end in ["ings", "ing", "ies", "ed", "es", "ly", "er", "s", "e", "y"] {
        if let Some(root) = word.strip_suffix(end).filter(|root| root.len() >= 3) {
            // «running», «stopped»: the letter doubled before the ending goes too.
            let mut letters: Vec<char> = root.chars().collect();
            if ["ing", "ed", "er"].contains(&end) && letters.len() > 3 && letters[letters.len() - 1] == letters[letters.len() - 2] && !"ls".contains(letters[letters.len() - 1]) { letters.pop(); }
            return letters.into_iter().collect();
        }
    }
    word.to_owned()
}
