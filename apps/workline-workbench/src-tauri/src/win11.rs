//! Windows 11 native DWM window chrome helpers for KeelDesk Workline.

#[cfg(target_os = "windows")]
pub fn apply_win11_window_chrome(
    window: &tauri::WebviewWindow,
) -> Result<(), Box<dyn std::error::Error>> {
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR, DWMWA_USE_IMMERSIVE_DARK_MODE,
    };

    let hwnd = window.hwnd()?;
    let dark_mode: i32 = 1;
    // DWM expects COLORREF: 0x00BBGGRR.
    // Caption matches `.dark` `--background` (#111116) pixel-for-pixel while preserving the OS default border.
    let caption_color = 0x00161111_u32;
    // Soft crisp foreground (#F2F2F5) for native Windows 11 titlebar text and caption glyphs.
    let text_color = 0x00F5F2F2_u32;

    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_USE_IMMERSIVE_DARK_MODE,
            &dark_mode as *const _ as _,
            std::mem::size_of_val(&dark_mode) as u32,
        );

        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_CAPTION_COLOR,
            &caption_color as *const _ as _,
            std::mem::size_of_val(&caption_color) as u32,
        );

        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_TEXT_COLOR,
            &text_color as *const _ as _,
            std::mem::size_of_val(&text_color) as u32,
        );
    }

    Ok(())
}
