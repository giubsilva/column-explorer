//! Bytes to text and back for the editor: encodings and line endings.
//! A save must write back the same encoding and line ending that the file had.

use super::{EditorError, Encoding, LineEnding};

pub(crate) struct Decoded {
    pub text: String,
    pub encoding: Encoding,
    /// Some bytes were not valid and became U+FFFD.
    pub lossy: bool,
}

pub(crate) fn decode(bytes: &[u8]) -> Result<Decoded, EditorError> {
    if let Some(rest) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        return utf8(rest, Encoding::Utf8Bom);
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        return utf16(rest, Encoding::Utf16Le);
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        return utf16(rest, Encoding::Utf16Be);
    }
    if bytes.contains(&0) {
        return Err(EditorError::Binary);
    }
    match std::str::from_utf8(bytes) {
        Ok(t) => Ok(Decoded {
            text: t.to_owned(),
            encoding: Encoding::Utf8,
            lossy: false,
        }),
        Err(_) => Ok(Decoded {
            text: ansi_text(bytes),
            encoding: Encoding::Ansi,
            lossy: false,
        }),
    }
}

fn utf8(rest: &[u8], encoding: Encoding) -> Result<Decoded, EditorError> {
    if rest.contains(&0) {
        return Err(EditorError::Binary);
    }
    Ok(match std::str::from_utf8(rest) {
        Ok(t) => Decoded {
            text: t.to_owned(),
            encoding,
            lossy: false,
        },
        Err(_) => Decoded {
            text: String::from_utf8_lossy(rest).into_owned(),
            encoding,
            lossy: true,
        },
    })
}

fn utf16(rest: &[u8], encoding: Encoding) -> Result<Decoded, EditorError> {
    let (pairs, odd) = rest.as_chunks::<2>();
    if !odd.is_empty() {
        return Err(EditorError::Binary);
    }
    let units: Vec<u16> = pairs
        .iter()
        .map(|&pair| match encoding {
            Encoding::Utf16Be => u16::from_be_bytes(pair),
            _ => u16::from_le_bytes(pair),
        })
        .collect();
    if units.contains(&0) {
        return Err(EditorError::Binary);
    }
    Ok(match String::from_utf16(&units) {
        Ok(text) => Decoded {
            text,
            encoding,
            lossy: false,
        },
        Err(_) => Decoded {
            text: String::from_utf16_lossy(&units),
            encoding,
            lossy: true,
        },
    })
}

/// Text in the PC's old Windows code page (for example Windows-1252).
#[cfg(windows)]
fn ansi_text(bytes: &[u8]) -> String {
    use windows_sys::Win32::Globalization::{MultiByteToWideChar, CP_ACP};
    let Ok(len) = i32::try_from(bytes.len()) else {
        return String::from_utf8_lossy(bytes).into_owned();
    };
    // SAFETY: `bytes` is valid for `len` bytes. A null output buffer with size 0 asks only for the length.
    let n = unsafe { MultiByteToWideChar(CP_ACP, 0, bytes.as_ptr(), len, std::ptr::null_mut(), 0) };
    if n <= 0 {
        return String::from_utf8_lossy(bytes).into_owned();
    }
    let mut wide = vec![0u16; n as usize];
    // SAFETY: `wide` has room for `n` UTF-16 units, the size that the first call returned.
    let m = unsafe { MultiByteToWideChar(CP_ACP, 0, bytes.as_ptr(), len, wide.as_mut_ptr(), n) };
    wide.truncate(m.max(0) as usize);
    String::from_utf16_lossy(&wide)
}

#[cfg(not(windows))]
fn ansi_text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

/// Text with `\n` line ends, the line ending most lines use (CRLF if none), and if both were used.
pub(crate) fn split_lines(text: &str) -> (String, LineEnding, bool) {
    let crlf = text.matches("\r\n").count();
    let lf = text.matches('\n').count() - crlf;
    let ending = if lf > crlf { LineEnding::Lf } else { LineEnding::Crlf };
    (text.replace("\r\n", "\n"), ending, crlf > 0 && lf > 0)
}

pub(crate) fn encode(text: &str, encoding: Encoding, ending: LineEnding) -> Result<Vec<u8>, EditorError> {
    let text = text.replace("\r\n", "\n");
    let text = match ending {
        LineEnding::Crlf => text.replace('\n', "\r\n"),
        LineEnding::Lf => text,
    };
    Ok(match encoding {
        Encoding::Utf8 => text.into_bytes(),
        Encoding::Utf8Bom => [&[0xEF, 0xBB, 0xBF][..], text.as_bytes()].concat(),
        Encoding::Utf16Le => [0xFF, 0xFE]
            .into_iter()
            .chain(text.encode_utf16().flat_map(u16::to_le_bytes))
            .collect(),
        Encoding::Utf16Be => [0xFE, 0xFF]
            .into_iter()
            .chain(text.encode_utf16().flat_map(u16::to_be_bytes))
            .collect(),
        Encoding::Ansi => return Err(EditorError::ReadOnly),
    })
}
