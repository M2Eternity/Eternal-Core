// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
//! What can be said in each language, written in plain text files beside this one.
use super::sound::Language;

pub struct Texts { pub commands: &'static str, pub questions: &'static str, pub synonyms: &'static str }

pub fn texts(language: Language) -> Texts {
    match language {
        Language::Italian => Texts { commands: include_str!("it/commands.txt"), questions: include_str!("it/questions.txt"), synonyms: include_str!("it/synonyms.txt") },
        Language::English => Texts { commands: include_str!("en/commands.txt"), questions: include_str!("en/questions.txt"), synonyms: include_str!("en/synonyms.txt") },
        Language::French => Texts { commands: include_str!("fr/commands.txt"), questions: include_str!("fr/questions.txt"), synonyms: include_str!("fr/synonyms.txt") },
        Language::German => Texts { commands: include_str!("de/commands.txt"), questions: include_str!("de/questions.txt"), synonyms: include_str!("de/synonyms.txt") },
        Language::Spanish => Texts { commands: include_str!("es/commands.txt"), questions: include_str!("es/questions.txt"), synonyms: include_str!("es/synonyms.txt") },
        Language::Portuguese => Texts { commands: include_str!("pt/commands.txt"), questions: include_str!("pt/questions.txt"), synonyms: include_str!("pt/synonyms.txt") },
    }
}