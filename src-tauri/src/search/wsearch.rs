//! Searching inside files through Windows Search: the index Windows keeps of the folders it
//! indexes (by default the user's folders: Documents, Desktop, Pictures, ...), the same one
//! File Explorer's search box uses. It already holds the text of PDF, Word, Excel and
//! PowerPoint files and many more, so a search inside files there takes a moment instead of
//! reading every file. Where Windows doesn't index, the app reads text files itself (walk.rs).
//!
//! The query is plain words, every one of them in the file (its text or its properties, the
//! name included), in any order: Windows' own search syntax turns them into SQL, which runs
//! through the index's OLE DB provider. The service can be switched off or broken, so callers
//! wait for it only so long (see mod.rs).

use super::index::Hit;
use super::matcher::Query;
use super::walk::{is_cloud_only, search_text};
use std::path::{Path, PathBuf};
use windows::core::{Interface, GUID, HSTRING, PWSTR};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_INPROC_SERVER, CLSCTX_LOCAL_SERVER, COINIT_MULTITHREADED,
};
use windows::Win32::System::Search::{
    CSearchManager, IAccessor, ICommandText, IDBCreateCommand, IDBCreateSession, IDBInitialize, IRowset,
    ISearchManager, DBACCESSOR_ROWDATA, DBBINDING, DBMEMOWNER_CLIENTOWNED, DBPARAMIO_NOTPARAM, DBPART_LENGTH,
    DBPART_STATUS, DBPART_VALUE, DBSTATUS_S_OK, DBTYPE_UI4, DBTYPE_WSTR, HACCESSOR,
};

/// Windows Search's OLE DB provider, and the default SQL dialect.
const CLSID_COLLATOR_DSO: GUID = GUID::from_u128(0x9e175b8b_f52a_11d8_b9a5_505054503030);
const DBGUID_DEFAULT: GUID = GUID::from_u128(0xc8b521fb_5cf3_11ce_ade5_00aa0044773d);

fn com() {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
}

fn manager() -> windows::core::Result<ISearchManager> {
    unsafe { CoCreateInstance(&CSearchManager, None, CLSCTX_LOCAL_SERVER) }
}

/// Is `folder` (and so everything below it) indexed by Windows Search?
/// False when the service is off or doesn't answer.
pub fn is_indexed(folder: &str) -> bool {
    com();
    let ask = || -> windows::core::Result<bool> {
        let mut s = folder.to_string();
        if !s.ends_with('\\') {
            s.push('\\');
        }
        unsafe {
            let scope = manager()?
                .GetCatalog(&HSTRING::from("SystemIndex"))?
                .GetCrawlScopeManager()?;
            Ok(scope
                .IncludedInCrawlScope(&HSTRING::from(format!("file:///{s}")))?
                .as_bool())
        }
    };
    ask().unwrap_or(false)
}

/// Does the Windows Search service answer at all?
pub fn available() -> bool {
    com();
    unsafe {
        manager()
            .and_then(|m| m.GetCatalog(&HSTRING::from("SystemIndex")))
            .is_ok()
    }
}

/// Windows' own search syntax treats some words as commands ("kind:", "OR", "-word"):
/// quote each word so it is always looked for as it is.
fn user_query(q: &Query) -> String {
    q.words
        .iter()
        .map(|w| format!("\"{}\"", w.replace('"', "")))
        .collect::<Vec<_>>()
        .join(" ")
}

/// The SQL for `q` in `scope` (a folder or a drive root) and below.
fn sql_for(scope: &str, q: &Query, max: usize) -> windows::core::Result<String> {
    unsafe {
        let helper = manager()?.GetCatalog(&HSTRING::from("SystemIndex"))?.GetQueryHelper()?;
        helper.SetQuerySelectColumns(&HSTRING::from("System.ItemUrl,System.FileAttributes"))?;
        let scope = scope.trim_end_matches('\\').replace('\'', "''");
        let mut restrict = format!("AND SCOPE='file:{scope}\\'");
        // Chosen file types, asked of the index itself so it returns only those.
        if !q.exts.is_empty() {
            let types: Vec<String> = q
                .exts
                .iter()
                .map(|e| format!("System.FileExtension = '.{}'", e.replace('\'', "")))
                .collect();
            restrict.push_str(&format!(" AND ({})", types.join(" OR ")));
        }
        helper.SetQueryWhereRestrictions(&HSTRING::from(restrict))?;
        helper.SetQueryMaxResults(max.min(i32::MAX as usize) as i32)?;
        let sql: PWSTR = helper.GenerateSQLFromUserQuery(&HSTRING::from(user_query(q)))?;
        let out = sql.to_string().unwrap_or_default();
        CoTaskMemFree(Some(sql.0 as *const _));
        Ok(out)
    }
}

/// The real path from the index's `System.ItemUrl` (`file:C:/Users/me/a.txt`,
/// `file://server/share/a.txt`). The display path would show translated folder names on
/// Windows in other languages, which don't open.
pub fn path_of_item_url(url: &str) -> Option<PathBuf> {
    let rest = url.strip_prefix("file:")?;
    let path = if let Some(local) = rest.strip_prefix("///") {
        local.replace('/', "\\")
    } else if let Some(unc) = rest.strip_prefix("//") {
        format!(r"\\{}", unc.replace('/', "\\"))
    } else {
        rest.replace('/', "\\")
    };
    (!path.is_empty()).then(|| PathBuf::from(path))
}

// One row in memory: the path (value, length, status), then the attributes (value, status).
const URL_CHARS: usize = 1024;
const OFF_URL: usize = 0;
const OFF_URL_LEN: usize = URL_CHARS * 2;
const OFF_URL_ST: usize = OFF_URL_LEN + 8;
const OFF_ATTR: usize = OFF_URL_ST + 8;
const OFF_ATTR_ST: usize = OFF_ATTR + 4;
const ROW: usize = OFF_ATTR_ST + 4;

fn binding(ordinal: usize, ty: u16, value: usize, len: Option<usize>, status: usize, max: usize) -> DBBINDING {
    DBBINDING {
        iOrdinal: ordinal,
        obValue: value,
        obLength: len.unwrap_or(0),
        obStatus: status,
        dwPart: (DBPART_VALUE.0 | DBPART_STATUS.0 | if len.is_some() { DBPART_LENGTH.0 } else { 0 }) as u32,
        dwMemOwner: DBMEMOWNER_CLIENTOWNED.0 as u32,
        eParamIO: DBPARAMIO_NOTPARAM.0 as u32,
        cbMaxLen: max,
        wType: ty,
        ..Default::default()
    }
}

fn read<T: Copy>(row: &[u8], off: usize) -> T {
    unsafe { std::ptr::read_unaligned(row.as_ptr().add(off) as *const T) }
}

/// The path and attributes in one fetched row.
fn parse_row(row: &[u8]) -> Option<(PathBuf, u32)> {
    if read::<u32>(row, OFF_URL_ST) != DBSTATUS_S_OK.0 as u32 {
        return None;
    }
    let bytes = read::<usize>(row, OFF_URL_LEN).min(URL_CHARS * 2 - 2);
    let units: Vec<u16> = (0..bytes / 2).map(|i| read::<u16>(row, OFF_URL + i * 2)).collect();
    let path = path_of_item_url(&String::from_utf16_lossy(&units))?;
    let attrs = if read::<u32>(row, OFF_ATTR_ST) == DBSTATUS_S_OK.0 as u32 {
        read::<u32>(row, OFF_ATTR)
    } else {
        0
    };
    Some((path, attrs))
}

/// Run `q` over `scope` and below through the index, calling `on_hits` with batches.
/// `keep` says which paths to send (to leave out what name search already sent).
/// Returns how many were sent.
#[allow(clippy::too_many_arguments)]
pub fn search(
    scope: &str,
    q: &Query,
    show_hidden: bool,
    max: usize,
    stopped: &dyn Fn() -> bool,
    keep: &dyn Fn(&Path) -> bool,
    on_hits: &mut dyn FnMut(Vec<Hit>),
) -> windows::core::Result<usize> {
    com();
    let sql = sql_for(scope, q, max)?;
    let mut sent = 0;
    unsafe {
        let init: IDBInitialize = CoCreateInstance(&CLSID_COLLATOR_DSO, None, CLSCTX_INPROC_SERVER)?;
        init.Initialize()?;
        let session = init
            .cast::<IDBCreateSession>()?
            .CreateSession(None, &IDBCreateCommand::IID)?;
        let command: ICommandText = session
            .cast::<IDBCreateCommand>()?
            .CreateCommand(None, &ICommandText::IID)?
            .cast()?;
        command.SetCommandText(&DBGUID_DEFAULT, &HSTRING::from(sql))?;
        let mut rows_out = None;
        command.Execute(None, &IRowset::IID, None, None, Some(&mut rows_out))?;
        let Some(rows_out) = rows_out else { return Ok(0) };
        let rowset: IRowset = rows_out.cast()?;
        let accessor: IAccessor = rowset.cast()?;
        let bindings = [
            binding(
                1,
                DBTYPE_WSTR.0 as u16,
                OFF_URL,
                Some(OFF_URL_LEN),
                OFF_URL_ST,
                URL_CHARS * 2,
            ),
            binding(2, DBTYPE_UI4.0 as u16, OFF_ATTR, None, OFF_ATTR_ST, 4),
        ];
        let mut handle = HACCESSOR::default();
        accessor.CreateAccessor(
            DBACCESSOR_ROWDATA.0 as u32,
            bindings.len(),
            bindings.as_ptr(),
            ROW,
            &mut handle,
            None,
        )?;
        let mut row = vec![0u8; ROW];
        let mut handles = [0usize; 64];
        while !stopped() && sent < max {
            let mut got = 0usize;
            let mut list = handles.as_mut_ptr();
            // Called through the table directly: the wrapper passes this out-array the wrong way.
            let hr = (Interface::vtable(&rowset).GetNextRows)(
                Interface::as_raw(&rowset),
                0,
                0,
                handles.len() as isize,
                &mut got,
                &mut list,
            );
            if hr.is_err() || got == 0 {
                break;
            }
            let mut batch = Vec::new();
            for &h in &handles[..got] {
                if rowset.GetData(h, handle, row.as_mut_ptr() as *mut _).is_err() {
                    continue;
                }
                let Some((path, attrs)) = parse_row(&row) else { continue };
                let is_dir = attrs & 0x10 != 0;
                let hidden = attrs & 0x6 != 0;
                let name = path
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default();
                if (hidden && !show_hidden) || !q.wants_item(is_dir, &name) || !keep(&path) {
                    continue;
                }
                let cloud = is_cloud_only(attrs);
                // For a text file, show the line that matched (the index doesn't say where it is).
                // Documents aren't opened for this: it would slow the answer down.
                let line = if is_dir || cloud {
                    None
                } else {
                    std::fs::metadata(&path)
                        .ok()
                        .and_then(|m| search_text(&path, Some(&m), q))
                };
                batch.push(Hit {
                    rank: q.rank(&name) + if q.matches_name(&name) { 0 } else { -300 },
                    path: path.to_string_lossy().into_owned(),
                    name,
                    is_dir,
                    hidden,
                    cloud,
                    line,
                });
            }
            let _ = rowset.ReleaseRows(
                got,
                handles.as_ptr(),
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            );
            sent += batch.len();
            if !batch.is_empty() {
                on_hits(batch);
            }
        }
        let _ = accessor.ReleaseAccessor(handle, None);
    }
    Ok(sent)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn item_urls_to_paths() {
        assert_eq!(
            path_of_item_url("file:C:/Users/Me/Docs/a b.pdf"),
            Some(PathBuf::from(r"C:\Users\Me\Docs\a b.pdf"))
        );
        assert_eq!(path_of_item_url("file:///C:/x.txt"), Some(PathBuf::from(r"C:\x.txt")));
        assert_eq!(
            path_of_item_url("file://server/share/x.txt"),
            Some(PathBuf::from(r"\\server\share\x.txt"))
        );
        assert_eq!(path_of_item_url("mapi://x"), None);
    }

    #[test]
    fn words_are_quoted() {
        assert_eq!(
            user_query(&Query::new("kind:pdf OR \"x\"")),
            "\"kind:pdf\" \"or\" \"x\""
        );
    }
}
