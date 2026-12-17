//! The text inside documents, for searching inside files where Windows Search doesn't index
//! (USB drives, excluded folders, or with Windows Search turned off): Word, Excel and
//! PowerPoint files (a zip of XML parts) and PDF files. Old binary Office files (.doc, .xls,
//! .ppt) and scanned PDFs (pictures of text) aren't read.
//!
//! A match needs every search word somewhere in the document, like text files. For a PDF the
//! result says the page; for Office files, the paragraph or cell text.

use super::matcher::{find_in_text, Query};
use std::io::Read;
use std::path::Path;

/// Documents read here (lower-case extensions).
pub const DOC_EXTENSIONS: &[&str] = &[
    "pdf", "docx", "docm", "dotx", "xlsx", "xlsm", "xltx", "pptx", "pptm", "ppsx",
];

/// Biggest document read (bigger ones would take long and are rarely what's searched for).
pub const DOC_LIMIT: u64 = 50 * 1024 * 1024;

/// Biggest single XML part read from an Office file, unpacked.
const PART_LIMIT: u64 = 64 * 1024 * 1024;

/// Look for the query in a document. Returns (page for a PDF, else 0; the matching text).
pub fn find_in_document(path: &Path, ext: &str, q: &Query) -> Option<(usize, String)> {
    if ext == "pdf" {
        let pages = pdf_pages(path)?;
        return find_in_pages(&pages, q);
    }
    let text = office_text(path, ext)?;
    find_in_text(text.as_bytes(), q).map(|(_, line)| (0, line))
}

/// A PDF's text, one string per page. A damaged or unusual PDF can make the reader give up
/// (or even panic): that file is just skipped. Some fonts come out with zero characters in
/// the text, which would look like binary data: they become spaces.
fn pdf_pages(path: &Path) -> Option<Vec<String>> {
    let bytes = std::fs::read(path).ok()?;
    let pages = std::panic::catch_unwind(|| pdf_extract::extract_text_from_mem_by_pages(&bytes))
        .ok()?
        .ok()?;
    Some(pages.into_iter().map(clean_page).collect())
}

/// Zero characters (from some fonts) as spaces, so the page doesn't look like binary data.
fn clean_page(page: String) -> String {
    if page.contains('\0') {
        page.replace('\0', " ")
    } else {
        page
    }
}

/// Every word in the document as a whole; the page shown is where the whole query (or its
/// first word) first appears.
fn find_in_pages(pages: &[String], q: &Query) -> Option<(usize, String)> {
    let whole = pages.join("\n");
    let (_, line) = find_in_text(whole.as_bytes(), q)?;
    let page = pages
        .iter()
        .position(|p| find_in_text(p.as_bytes(), q).is_some() || p.contains(line.as_str()))
        .unwrap_or(0);
    let line = find_in_text(pages[page].as_bytes(), q).map(|(_, l)| l).unwrap_or(line);
    Some((page + 1, line))
}

/// The text of a Word, Excel or PowerPoint file: the parts that hold its words, in order.
fn office_text(path: &Path, ext: &str) -> Option<String> {
    let file = std::fs::File::open(path).ok()?;
    let mut zip = zip::ZipArchive::new(std::io::BufReader::new(file)).ok()?;
    let mut parts: Vec<String> = zip
        .file_names()
        .filter_map(|n| n.ok())
        .map(|n| n.into_owned())
        .filter(|n| is_text_part(ext, n))
        .collect();
    parts.sort_by_key(|n| part_order(n));
    let mut out = String::new();
    for name in parts {
        let Ok(part) = zip.by_name(&name) else { continue };
        if part.size() > PART_LIMIT {
            continue;
        }
        let mut xml = String::new();
        if part.take(PART_LIMIT).read_to_string(&mut xml).is_ok() {
            xml_text(&xml, &mut out);
            out.push('\n');
        }
    }
    Some(out)
}

/// The parts of an Office file that hold its text.
fn is_text_part(ext: &str, name: &str) -> bool {
    let xml = name.ends_with(".xml");
    match &ext[..1] {
        // Word: the body, headers, footers, footnotes and endnotes.
        "d" => {
            xml && (name == "word/document.xml"
                || name.starts_with("word/header")
                || name.starts_with("word/footer")
                || name == "word/footnotes.xml"
                || name == "word/endnotes.xml")
        }
        // Excel: the shared strings (most of the text) and each sheet's own text.
        "x" => xml && (name == "xl/sharedStrings.xml" || name.starts_with("xl/worksheets/sheet")),
        // PowerPoint: the slides.
        "p" => xml && name.starts_with("ppt/slides/slide"),
        _ => false,
    }
}

/// slide2 before slide10, and a document's body before its headers.
fn part_order(name: &str) -> (u8, String, u64) {
    let body = !(name.contains("header") || name.contains("footer") || name.contains("notes"));
    let digits: String = name.chars().filter(|c| c.is_ascii_digit()).collect();
    let stem: String = name.chars().filter(|c| !c.is_ascii_digit()).collect();
    (if body { 0 } else { 1 }, stem, digits.parse().unwrap_or(0))
}

/// The words in Office XML: only what's inside text elements (`<w:t>`, `<a:t>`, `<t>`), so
/// numbers, styles and Excel's internal references aren't searched. Paragraphs, line breaks,
/// shared strings and cells end with a line break; tabs become tabs.
fn xml_text(xml: &str, out: &mut String) {
    let mut rest = xml;
    let mut in_text = false;
    while let Some(lt) = rest.find('<') {
        if in_text {
            unescape(&rest[..lt], out);
        }
        let Some(gt) = rest[lt..].find('>') else { break };
        let tag = &rest[lt + 1..lt + gt];
        rest = &rest[lt + gt + 1..];
        let closing = tag.starts_with('/');
        let empty = tag.ends_with('/');
        let name = tag
            .trim_start_matches('/')
            .split(|c: char| c.is_whitespace() || c == '/')
            .next()
            .unwrap_or("");
        let local = name.rsplit(':').next().unwrap_or(name);
        match local {
            "t" if !empty => in_text = !closing,
            "p" | "si" | "br" | "cr" | "c" if closing || empty => out.push('\n'),
            "tab" if empty => out.push('\t'),
            _ => {}
        }
    }
}

/// XML text with its escapes turned back into characters.
fn unescape(s: &str, out: &mut String) {
    let mut rest = s;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        let after = &rest[amp + 1..];
        let Some(semi) = after.find(';').filter(|&i| i <= 10) else {
            out.push('&');
            rest = after;
            continue;
        };
        let code = &after[..semi];
        let ch = match code {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            _ if code.starts_with("#x") || code.starts_with("#X") => {
                u32::from_str_radix(&code[2..], 16).ok().and_then(char::from_u32)
            }
            _ if code.starts_with('#') => code[1..].parse().ok().and_then(char::from_u32),
            _ => None,
        };
        match ch {
            Some(c) => {
                out.push(c);
                rest = &after[semi + 1..];
            }
            None => {
                out.push('&');
                rest = after;
            }
        }
    }
    out.push_str(rest);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn office_xml_text() {
        let mut out = String::new();
        xml_text(
            r#"<w:body><w:p><w:r><w:t xml:space="preserve">Pour the </w:t></w:r><w:r><w:t>concrete &amp; cure</w:t></w:r></w:p><w:p><w:r><w:instrText>PAGE</w:instrText><w:tab/><w:t>Day 2</w:t></w:r></w:p></w:body>"#,
            &mut out,
        );
        assert_eq!(out, "Pour the concrete & cure\n\tDay 2\n");
        let mut out = String::new();
        xml_text(
            r#"<sst><si><t>Item</t></si><si><r><t>Pav</t></r><r><t>ers &#233;t&#xE9;</t></r></si></sst>"#,
            &mut out,
        );
        assert_eq!(out, "Item\nPavers été\n");
    }

    fn make_zip(path: &Path, parts: &[(&str, &str)]) {
        let mut z = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
        for (name, body) in parts {
            z.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(body.as_bytes()).unwrap();
        }
        z.finish().unwrap();
    }

    #[test]
    fn word_excel_powerpoint() {
        let dir = std::env::temp_dir().join(format!("ce-docs-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let docx = dir.join("quote.docx");
        make_zip(
            &docx,
            &[
                (
                    "word/document.xml",
                    "<w:document><w:p><w:r><w:t>Patio paving quote</w:t></w:r></w:p></w:document>",
                ),
                ("word/styles.xml", "<w:t>styles are not text</w:t>"),
            ],
        );
        let xlsx = dir.join("budget.xlsx");
        make_zip(
            &xlsx,
            &[
                (
                    "xl/sharedStrings.xml",
                    "<sst><si><t>Concrete</t></si><si><t>Gravel base</t></si></sst>",
                ),
                (
                    "xl/worksheets/sheet1.xml",
                    "<worksheet><c r=\"A1\" t=\"s\"><v>0</v></c><c r=\"B1\"><v>12000</v></c></worksheet>",
                ),
            ],
        );
        let pptx = dir.join("deck.pptx");
        make_zip(
            &pptx,
            &[
                (
                    "ppt/slides/slide10.xml",
                    "<p:sld><a:p><a:r><a:t>Slide ten</a:t></a:r></a:p></p:sld>",
                ),
                (
                    "ppt/slides/slide2.xml",
                    "<p:sld><a:p><a:r><a:t>Slide two: site plan</a:t></a:r></a:p></p:sld>",
                ),
            ],
        );
        let q = |s: &str| Query::new(s);
        assert_eq!(
            find_in_document(&docx, "docx", &q("paving quote")),
            Some((0, "Patio paving quote".into()))
        );
        assert_eq!(
            find_in_document(&docx, "docx", &q("styles")),
            None,
            "only the document's own text"
        );
        assert_eq!(
            find_in_document(&xlsx, "xlsx", &q("gravel")),
            Some((0, "Gravel base".into()))
        );
        assert_eq!(
            find_in_document(&xlsx, "xlsx", &q("12000")),
            None,
            "cell numbers aren't text"
        );
        assert_eq!(
            office_text(&pptx, "pptx").unwrap(),
            "Slide two: site plan\n\nSlide ten\n\n"
        );
        assert_eq!(find_in_document(&dir.join("missing.docx"), "docx", &q("x")), None);
        std::fs::write(dir.join("broken.xlsx"), b"not a zip").unwrap();
        assert_eq!(find_in_document(&dir.join("broken.xlsx"), "xlsx", &q("x")), None);
        std::fs::write(dir.join("broken.pdf"), b"%PDF-1.4 not really").unwrap();
        assert_eq!(find_in_document(&dir.join("broken.pdf"), "pdf", &q("x")), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn pdf_text_with_zero_characters() {
        // As some fonts come out: a zero character must not make the page look binary.
        let raw = "Cost\0estimate for the\0patio".to_string();
        assert!(
            find_in_pages(std::slice::from_ref(&raw), &Query::new("estimate")).is_none(),
            "uncleaned: looks binary"
        );
        assert_eq!(
            find_in_pages(&[clean_page(raw)], &Query::new("estimate")),
            Some((1, "Cost estimate for the patio".into()))
        );
    }

    #[test]
    fn pdf_pages_found() {
        let pages = vec![
            "Cover page".to_string(),
            "Scope: excavation\nand the concrete pour".to_string(),
            "Invoice".to_string(),
        ];
        assert_eq!(
            find_in_pages(&pages, &Query::new("concrete pour")),
            Some((2, "and the concrete pour".into()))
        );
        // Words on different pages: still a match, shown on the first word's page.
        assert_eq!(
            find_in_pages(&pages, &Query::new("invoice cover")).map(|r| r.0),
            Some(3)
        );
        assert_eq!(find_in_pages(&pages, &Query::new("asphalt")), None);
    }
}
