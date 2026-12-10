#![forbid(unsafe_code)]

use boo_core::{EngineError, MAX_SEARCH_DOCS};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SearchMatch {
    pub index: u32,
    pub score: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PostTokenKind {
    Text,
    Url,
    Mention,
    Hashtag,
    Cashtag,
    CustomEmoji,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PostToken {
    pub kind: PostTokenKind,
    pub raw: String,
    pub value: String,
    #[serde(default)]
    pub trailing: String,
}

/// Normalizes a search query: trims, lowercases, and collapses runs of whitespace to single spaces.
pub fn normalize_query(q: &str) -> String {
    let mut out = String::with_capacity(q.len());
    let mut in_space = true;
    for ch in q.chars() {
        if ch.is_whitespace() {
            if !in_space {
                out.push(' ');
                in_space = true;
            }
        } else {
            for lc in ch.to_lowercase() {
                out.push(lc);
            }
            in_space = false;
        }
    }
    if out.ends_with(' ') {
        out.pop();
    }
    out
}

/// Searches documents against a multi-term query, ranking exact/prefix/word-start/substring matches.
pub fn search_documents(
    query: &str,
    documents: &[String],
    limit: usize,
) -> Result<Vec<SearchMatch>, EngineError> {
    if documents.len() > MAX_SEARCH_DOCS {
        return Err(EngineError::limit_exceeded("Document batch exceeds MAX_SEARCH_DOCS."));
    }
    let norm = normalize_query(query);
    if norm.is_empty() {
        let cap = if limit == 0 { documents.len() } else { limit.min(documents.len()) };
        return Ok((0..cap)
            .map(|i| SearchMatch {
                index: i as u32,
                score: 1,
            })
            .collect());
    }

    let terms: Vec<&str> = norm.split(' ').filter(|t| !t.is_empty()).collect();
    if terms.is_empty() {
        return Ok(Vec::new());
    }

    let mut matches: Vec<SearchMatch> = Vec::new();
    let mut doc_buf = String::new();

    for (idx, doc) in documents.iter().enumerate() {
        doc_buf.clear();
        for ch in doc.chars() {
            for lc in ch.to_lowercase() {
                doc_buf.push(lc);
            }
        }

        let mut all_match = true;
        let mut score: u32 = 0;

        if doc_buf == norm {
            score += 200;
        } else if doc_buf.starts_with(&norm) {
            score += 120;
        } else if doc_buf.contains(&norm) {
            score += 60;
        }

        for &term in &terms {
            if let Some(pos) = doc_buf.find(term) {
                if pos == 0 {
                    score += 40;
                } else {
                    let prev_byte = doc_buf.as_bytes()[pos - 1];
                    let is_boundary = matches!(prev_byte, b' ' | b'_' | b'-' | b'.' | b'/' | b'@' | b'#' | b':');
                    score += if is_boundary { 25 } else { 10 };
                }
            } else {
                all_match = false;
                break;
            }
        }

        if all_match {
            matches.push(SearchMatch {
                index: idx as u32,
                score,
            });
        }
    }

    matches.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.index.cmp(&b.index)));
    if limit > 0 && matches.len() > limit {
        matches.truncate(limit);
    }
    Ok(matches)
}

#[inline]
fn is_handle_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

#[inline]
fn is_url_disallowed(ch: char) -> bool {
    ch.is_whitespace() || matches!(ch, '<' | '>' | '"' | '{' | '}' | '|' | '\\' | '^' | '`' | '[' | ']')
}

#[inline]
fn is_url_trailing_punct(b: u8) -> bool {
    matches!(b, b')' | b',' | b'.' | b'!' | b'?' | b';' | b':' | b'\'' | b'"')
}

fn push_text_token(tokens: &mut Vec<PostToken>, slice: &str) {
    if slice.is_empty() {
        return;
    }
    if let Some(last) = tokens.last_mut() {
        if last.kind == PostTokenKind::Text {
            last.raw.push_str(slice);
            last.value.push_str(slice);
            return;
        }
    }
    tokens.push(PostToken {
        kind: PostTokenKind::Text,
        raw: slice.to_string(),
        value: slice.to_string(),
        trailing: String::new(),
    });
}

/// Tokenizes Boo post text into URLs, @mentions, #hashtags, $CASHTAGS, :custom_emoji:, and plain text
/// matching `client/src/components/RichPostText.tsx`.
pub fn tokenize_post_text(text: &str) -> Vec<PostToken> {
    if text.is_empty() {
        return Vec::new();
    }
    let bytes = text.as_bytes();
    let len = bytes.len();
    let mut tokens: Vec<PostToken> = Vec::new();
    let mut cursor = 0usize;
    let mut text_start = 0usize;

    while cursor < len {
        let b = bytes[cursor];

        // 1. http:// or https://
        if (b == b'h' || b == b'H')
            && ((cursor + 7 <= len && text[cursor..cursor + 7].eq_ignore_ascii_case("http://"))
                || (cursor + 8 <= len && text[cursor..cursor + 8].eq_ignore_ascii_case("https://")))
        {
            let scheme_len = if text[cursor..].as_bytes().get(4).map(|c| c.to_ascii_lowercase()) == Some(b's') {
                8
            } else {
                7
            };
            let mut end = cursor + scheme_len;
            for (rel_idx, ch) in text[end..].char_indices() {
                if is_url_disallowed(ch) {
                    end += rel_idx;
                    break;
                }
                end = cursor + scheme_len + rel_idx + ch.len_utf8();
            }
            if end > cursor + scheme_len {
                push_text_token(&mut tokens, &text[text_start..cursor]);
                let raw = &text[cursor..end];
                let raw_b = raw.as_bytes();
                let mut clean_end = raw_b.len();
                while clean_end > scheme_len && is_url_trailing_punct(raw_b[clean_end - 1]) {
                    clean_end -= 1;
                }
                tokens.push(PostToken {
                    kind: PostTokenKind::Url,
                    raw: raw.to_string(),
                    value: raw[..clean_end].to_string(),
                    trailing: raw[clean_end..].to_string(),
                });
                cursor = end;
                text_start = end;
                continue;
            }
        }

        // 2. @mention ([a-zA-Z0-9_]{3,24})
        if b == b'@' {
            let mut end = cursor + 1;
            while end < len && end - (cursor + 1) < 24 && is_handle_char(bytes[end]) {
                end += 1;
            }
            let handle_len = end - (cursor + 1);
            if handle_len >= 3 {
                push_text_token(&mut tokens, &text[text_start..cursor]);
                let raw = &text[cursor..end];
                tokens.push(PostToken {
                    kind: PostTokenKind::Mention,
                    raw: raw.to_string(),
                    value: text[cursor + 1..end].to_ascii_lowercase(),
                    trailing: String::new(),
                });
                cursor = end;
                text_start = end;
                continue;
            }
        }

        // 3. #hashtag ([a-zA-Z0-9_]{2,32})
        if b == b'#' {
            let mut end = cursor + 1;
            while end < len && end - (cursor + 1) < 32 && is_handle_char(bytes[end]) {
                end += 1;
            }
            let tag_len = end - (cursor + 1);
            if tag_len >= 2 {
                push_text_token(&mut tokens, &text[text_start..cursor]);
                let raw = &text[cursor..end];
                tokens.push(PostToken {
                    kind: PostTokenKind::Hashtag,
                    raw: raw.to_string(),
                    value: text[cursor + 1..end].to_ascii_lowercase(),
                    trailing: String::new(),
                });
                cursor = end;
                text_start = end;
                continue;
            }
        }

        // 4. $cashtag (\$[a-zA-Z]{1,10}\b)
        if b == b'$' {
            let mut end = cursor + 1;
            while end < len && end - (cursor + 1) < 10 && bytes[end].is_ascii_alphabetic() {
                end += 1;
            }
            let sym_len = end - (cursor + 1);
            let word_bound_ok = end >= len || !is_handle_char(bytes[end]);
            if sym_len >= 1 && word_bound_ok {
                push_text_token(&mut tokens, &text[text_start..cursor]);
                let raw = &text[cursor..end];
                tokens.push(PostToken {
                    kind: PostTokenKind::Cashtag,
                    raw: raw.to_string(),
                    value: text[cursor + 1..end].to_ascii_uppercase(),
                    trailing: String::new(),
                });
                cursor = end;
                text_start = end;
                continue;
            }
        }

        // 5. :custom_emoji: (:[a-zA-Z0-9_]{2,24}:)
        if b == b':' {
            let mut end = cursor + 1;
            while end < len && end - (cursor + 1) < 24 && is_handle_char(bytes[end]) {
                end += 1;
            }
            let code_len = end - (cursor + 1);
            if code_len >= 2 && end < len && bytes[end] == b':' {
                let close_end = end + 1;
                push_text_token(&mut tokens, &text[text_start..cursor]);
                let raw = &text[cursor..close_end];
                tokens.push(PostToken {
                    kind: PostTokenKind::CustomEmoji,
                    raw: raw.to_string(),
                    value: text[cursor + 1..end].to_ascii_lowercase(),
                    trailing: String::new(),
                });
                cursor = close_end;
                text_start = close_end;
                continue;
            }
        }

        let ch_len = text[cursor..].chars().next().map(|c| c.len_utf8()).unwrap_or(1);
        cursor += ch_len;
    }

    push_text_token(&mut tokens, &text[text_start..len]);
    tokens
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_and_search_documents() {
        assert_eq!(normalize_query("  Grinning   Face  "), "grinning face");
        let docs = vec![
            "grinning face grinning_face".to_string(),
            "smiling cat".to_string(),
            "face palm".to_string(),
        ];
        let hits = search_documents("grinning face", &docs, 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].index, 0);
        assert!(hits[0].score >= 180);

        let exact = search_documents("smiling cat", &docs, 10).unwrap();
        assert!(exact[0].score >= 200);
    }

    #[test]
    fn test_tokenize_post_text_unicode_safe() {
        let s = "Hello @Alice check $btc and #Boo_App :fire_emoji: at https://boo.ng/p/123!";
        let toks = tokenize_post_text(s);
        assert!(toks.iter().any(|t| t.kind == PostTokenKind::Mention && t.value == "alice"));
        assert!(toks.iter().any(|t| t.kind == PostTokenKind::Cashtag && t.value == "BTC"));
        assert!(toks.iter().any(|t| t.kind == PostTokenKind::Hashtag && t.value == "boo_app"));
        assert!(toks.iter().any(|t| t.kind == PostTokenKind::CustomEmoji && t.value == "fire_emoji"));
        assert!(toks.iter().any(|t| t.kind == PostTokenKind::Url && t.value == "https://boo.ng/p/123" && t.trailing == "!"));
    }
}
