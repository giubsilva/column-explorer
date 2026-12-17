//! Page previews for files the app can't draw itself (Word, Excel, PowerPoint,
//! design files, ...). Windows already makes these for Explorer's thumbnails, using
//! whatever preview providers are installed; we ask for a large one and send it as PNG.

use base64::Engine;

/// Encode top-down BGRA pixels as a PNG data URL.
fn bgra_to_png_data_url(width: u32, height: u32, mut px: Vec<u8>) -> Result<String, String> {
    // Many thumbnails leave alpha at 0 even though they are opaque.
    let all_clear = px.as_chunks::<4>().0.iter().all(|p| p[3] == 0);
    for p in px.as_chunks_mut::<4>().0 {
        p.swap(0, 2);
        if all_clear {
            p[3] = 255;
        }
    }
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, width, height);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut w = enc.write_header().map_err(|e| e.to_string())?;
        w.write_image_data(&px).map_err(|e| e.to_string())?;
    }
    Ok(format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(out)
    ))
}

#[cfg(windows)]
fn thumbnail(path: &str, size: i32, cache_only: bool) -> Result<String, String> {
    shell_image(path, size, cache_only, false)
}

/// A shell item's picture: its thumbnail, or (with `icon`) its icon. `path` can be any
/// shell parsing name, such as `shell:AppsFolder\<app id>` for an installed app.
#[cfg(windows)]
pub fn shell_image(path: &str, size: i32, cache_only: bool, icon: bool) -> Result<String, String> {
    use windows::core::HSTRING;
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, BITMAP, BITMAPINFO, BITMAPINFOHEADER,
        BI_RGB, DIB_RGB_COLORS, HGDIOBJ,
    };
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{
        IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY, SIIGBF_INCACHEONLY,
        SIIGBF_THUMBNAILONLY,
    };

    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let result = (|| -> Result<String, String> {
            let factory: IShellItemImageFactory =
                SHCreateItemFromParsingName(&HSTRING::from(path), None).map_err(|e| e.message())?;
            let mut flags = if icon {
                SIIGBF_ICONONLY
            } else {
                SIIGBF_THUMBNAILONLY | SIIGBF_BIGGERSIZEOK
            };
            if cache_only {
                // Don't make the sync app download an online-only file just for a preview.
                flags |= SIIGBF_INCACHEONLY;
            }
            // Cloud thumbnail providers (OneDrive, iCloud) can be busy ("pending") or only
            // have smaller sizes ready, so try again briefly and then at a smaller size.
            let mut tries: Vec<i32> = vec![size, size];
            if !icon && size > 256 {
                tries.push(256);
            }
            let mut got = None;
            for (i, s) in tries.into_iter().enumerate() {
                if i > 0 {
                    std::thread::sleep(std::time::Duration::from_millis(250));
                }
                match factory.GetImage(SIZE { cx: s, cy: s }, flags) {
                    Ok(b) => {
                        got = Some(b);
                        break;
                    }
                    Err(_) if icon => break,
                    Err(_) => continue,
                }
            }
            let bmp = got.ok_or_else(|| "No preview is available for this file.".to_string())?;
            let mut info = BITMAP::default();
            GetObjectW(
                HGDIOBJ(bmp.0),
                std::mem::size_of::<BITMAP>() as i32,
                Some(&mut info as *mut _ as *mut _),
            );
            let (w, h) = (info.bmWidth, info.bmHeight.abs());
            if w <= 0 || h <= 0 {
                let _ = DeleteObject(HGDIOBJ(bmp.0));
                return Err("No preview is available for this file.".into());
            }
            let mut bi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w,
                    biHeight: -h, // top-down rows
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut px = vec![0u8; (w * h * 4) as usize];
            let dc = CreateCompatibleDC(None);
            let lines = GetDIBits(
                dc,
                bmp,
                0,
                h as u32,
                Some(px.as_mut_ptr() as *mut _),
                &mut bi,
                DIB_RGB_COLORS,
            );
            let _ = DeleteDC(dc);
            let _ = DeleteObject(HGDIOBJ(bmp.0));
            if lines == 0 {
                return Err("No preview is available for this file.".into());
            }
            bgra_to_png_data_url(w as u32, h as u32, px)
        })();
        CoUninitialize();
        result
    }
}

#[cfg(not(windows))]
fn thumbnail(_path: &str, _size: i32, _cache_only: bool) -> Result<String, String> {
    Err("Previews come from Windows.".into())
}

#[cfg(not(windows))]
pub fn shell_image(_path: &str, _size: i32, _cache_only: bool, _icon: bool) -> Result<String, String> {
    Err("Icons come from Windows.".into())
}

/// The icon Windows shows for `path` in Explorer, as a PNG data URL. Never opens the
/// file's contents, so online-only cloud files aren't downloaded.
#[tauri::command]
pub async fn shell_icon(path: String, size: i32) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        std::thread::spawn(move || shell_image(&path, size.clamp(16, 256), false, true))
            .join()
            .map_err(|_| "No icon.".to_string())?
    })
    .await
    .map_err(|e| e.to_string())?
}

/// A large Windows thumbnail of `path` as a PNG data URL.
#[tauri::command]
pub async fn shell_thumbnail(path: String, size: i32, cache_only: bool) -> Result<String, String> {
    // Shell thumbnail providers want their own single-threaded COM apartment.
    tauri::async_runtime::spawn_blocking(move || {
        std::thread::spawn(move || thumbnail(&path, size.clamp(64, 1600), cache_only))
            .join()
            .map_err(|_| "The preview failed.".to_string())?
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    #[test]
    fn png_encoding() {
        // 2x1: blue then red, BGRA, alpha all zero -> made opaque
        let url = super::bgra_to_png_data_url(2, 1, vec![255, 0, 0, 0, 0, 0, 255, 0]).unwrap();
        assert!(url.starts_with("data:image/png;base64,"));
    }
}
