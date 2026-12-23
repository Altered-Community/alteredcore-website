use qrcode::{Color, EcLevel, QrCode, Version};

/// Byte capacities of QR versions 1..=6 at error correction level M (matching `qr-code.php`).
const QR_M_BYTES: [(i16, usize); 6] = [(1, 14), (2, 26), (3, 42), (4, 62), (5, 84), (6, 106)];

/// Square boolean QR matrix (without quiet zone): `matrix[row][col] == true` means a dark module.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QrMatrix {
    size: usize,
    modules: Vec<bool>,
}

impl QrMatrix {
    /// Width/height of the QR code in modules (without quiet zone).
    pub fn size(&self) -> usize {
        self.size
    }

    /// Returns `true` if the module at `(row, col)` is dark.
    pub fn is_dark(&self, row: usize, col: usize) -> bool {
        self.modules
            .get(row.saturating_mul(self.size).saturating_add(col))
            .copied()
            .unwrap_or(false)
    }

    /// Converts into row-major `Vec<Vec<bool>>` matching PHP `qrMatrix()`.
    pub fn to_rows(&self) -> Vec<Vec<bool>> {
        (0..self.size)
            .map(|r| {
                let start = r * self.size;
                self.modules[start..start + self.size].to_vec()
            })
            .collect()
    }
}

/// Generate a QR matrix for `text` using error correction level M via the `qrcode` crate.
///
/// Selects versions 1..=6 matching `qr-code.php` (`text.len() + 3 <= capacity`), returning `None`
/// for empty or overly long (> 103 bytes) inputs so deck banner & unique card QR codes stay
/// crisp and scannable at small sizes.
pub fn generate_qr_matrix(text: &str) -> Option<QrMatrix> {
    if text.is_empty() {
        return None;
    }
    let version = QR_M_BYTES
        .iter()
        .find(|&&(_, max_bytes)| text.len() + 3 <= max_bytes)
        .map(|&(v, _)| v)?;

    let code = QrCode::with_version(text.as_bytes(), Version::Normal(version), EcLevel::M)
        .or_else(|_| QrCode::with_error_correction_level(text.as_bytes(), EcLevel::M))
        .ok()?;

    let size = code.width();
    let modules: Vec<bool> = code
        .to_colors()
        .into_iter()
        .map(|c| matches!(c, Color::Dark))
        .collect();

    if modules.len() != size * size {
        return None;
    }
    Some(QrMatrix { size, modules })
}
