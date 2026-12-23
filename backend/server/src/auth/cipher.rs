use aes::Aes256;
use aes_gcm::aead::{AeadInPlace, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce, Tag};
use anyhow::{Result, bail};
use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use cbc::cipher::block_padding::Pkcs7;
use cbc::cipher::{BlockDecryptMut, KeyIvInit};
use hmac::{Hmac, Mac};
use rand::RngCore;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

type Aes256CbcDec = cbc::Decryptor<Aes256>;
type HmacSha256 = Hmac<Sha256>;

/// Exact port of `includes/auth-token-cipher.php::AuthTokenCipher`.
///
/// - Encryption always emits `v2:` + base64(`iv[12] || tag[16] || ciphertext`)
///   using AES-256-GCM with `key = SHA-256(key_material)` and empty AAD.
/// - Decryption verifies the 16-byte GCM authentication tag for `v2:` payloads and,
///   when `allow_legacy_cbc` is true, transparently falls back to PHP's legacy
///   `base64(iv[16] || openssl_encrypt($pt, 'aes-256-cbc', $keyMaterial, 0, $iv))` format.
#[derive(Debug, Clone)]
pub struct AuthTokenCipher {
    key_material: String,
}

impl AuthTokenCipher {
    pub const GCM_PREFIX: &'static str = "v2:";

    pub fn new(key_material: impl Into<String>) -> Self {
        Self {
            key_material: key_material.into(),
        }
    }

    pub fn is_configured(&self) -> bool {
        !self.key_material.is_empty()
    }

    /// Encrypt plaintext with AES-256-GCM using a fresh CSPRNG 12-byte nonce (`v2:` format).
    pub fn encrypt(&self, plaintext: &str) -> Result<String> {
        if self.key_material.is_empty() {
            bail!("ENCRYPTION_KEY must not be empty");
        }
        let raw_key = Sha256::digest(self.key_material.as_bytes());
        let cipher = Aes256Gcm::new_from_slice(&raw_key)
            .map_err(|_| anyhow::anyhow!("AES-256-GCM key init failed"))?;

        let mut iv = [0u8; 12];
        rand::rngs::OsRng.fill_bytes(&mut iv);
        let nonce = Nonce::from_slice(&iv);

        let mut buffer = plaintext.as_bytes().to_vec();
        let tag = cipher
            .encrypt_in_place_detached(nonce, b"", &mut buffer)
            .map_err(|_| anyhow::anyhow!("AES-256-GCM encryption failed"))?;

        let mut packed = Vec::with_capacity(12 + 16 + buffer.len());
        packed.extend_from_slice(&iv);
        packed.extend_from_slice(tag.as_slice());
        packed.extend_from_slice(&buffer);

        Ok(format!("{}{}", Self::GCM_PREFIX, B64.encode(packed)))
    }

    /// Decrypt `v2:` AES-256-GCM payloads or (when `allow_legacy_cbc` is true) legacy
    /// PHP `openssl_encrypt(..., 'aes-256-cbc', $key, 0, $iv)` ciphertexts.
    pub fn decrypt(&self, ciphertext: &str, allow_legacy_cbc: bool) -> Option<String> {
        if self.key_material.is_empty() || ciphertext.is_empty() {
            return None;
        }
        if let Some(rest) = ciphertext.strip_prefix(Self::GCM_PREFIX) {
            let raw = B64.decode(rest.as_bytes()).ok()?;
            if raw.len() < 28 {
                return None;
            }
            let (iv, tail) = raw.split_at(12);
            let (tag_bytes, ct) = tail.split_at(16);

            let raw_key = Sha256::digest(self.key_material.as_bytes());
            let cipher = Aes256Gcm::new_from_slice(&raw_key).ok()?;
            let mut buffer = ct.to_vec();
            cipher
                .decrypt_in_place_detached(
                    Nonce::from_slice(iv),
                    b"",
                    &mut buffer,
                    Tag::from_slice(tag_bytes),
                )
                .ok()?;
            return String::from_utf8(buffer).ok();
        }

        if !allow_legacy_cbc {
            return None;
        }

        // Legacy PHP AES-256-CBC format:
        //   $raw = base64_decode($ciphertext, true);
        //   $iv = substr($raw, 0, 16);
        //   $b64Cipher = substr($raw, 16);
        //   openssl_decrypt($b64Cipher, 'aes-256-cbc', $this->keyMaterial, 0, $iv);
        // Note: PHP's `$options = 0` expects base64-encoded inner ciphertext and derives
        // the 32-byte AES-256 key by truncating or zero-padding `$this->keyMaterial` directly.
        let raw = B64.decode(ciphertext.as_bytes()).ok()?;
        if raw.len() <= 16 {
            return None;
        }
        let (iv, inner_b64) = raw.split_at(16);
        let inner_ct = B64.decode(inner_b64).ok()?;
        if inner_ct.is_empty() || inner_ct.len() % 16 != 0 {
            return None;
        }

        let mut cbc_key = [0u8; 32];
        let key_bytes = self.key_material.as_bytes();
        let copy_len = key_bytes.len().min(32);
        cbc_key[..copy_len].copy_from_slice(&key_bytes[..copy_len]);

        let decryptor = Aes256CbcDec::new(&cbc_key.into(), iv.into());
        let mut buf = inner_ct;
        let plaintext = decryptor.decrypt_padded_mut::<Pkcs7>(&mut buf).ok()?;
        String::from_utf8(plaintext.to_vec()).ok()
    }

    /// Decrypt only authenticated `v2:` AES-256-GCM payloads (rejects legacy CBC).
    pub fn decrypt_authenticated(&self, ciphertext: &str) -> Option<String> {
        self.decrypt(ciphertext, false)
    }

    /// Keyed HMAC-SHA256 fingerprint of a persisted encrypted `kc_refresh_token` value.
    /// Exact port of `AuthSessionManager::rememberTokenFingerprint()`.
    pub fn remember_token_fingerprint(&self, stored_refresh_token: &str) -> String {
        if stored_refresh_token.is_empty() || self.key_material.is_empty() {
            return String::new();
        }
        let mut key_hasher = Sha256::new();
        key_hasher.update(b"kc-remember-fp:");
        key_hasher.update(self.key_material.as_bytes());
        let mac_key = key_hasher.finalize();

        let mut mac = <HmacSha256 as Mac>::new_from_slice(&mac_key)
            .expect("HMAC accepts any key length");
        mac.update(stored_refresh_token.as_bytes());
        hex::encode(mac.finalize().into_bytes())
    }
}

/// Constant-time string comparison (equivalent to PHP `hash_equals()`).
pub fn constant_time_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    bool::from(ab.ct_eq(bb))
}

/// Generate `n` cryptographically random bytes encoded as lowercase hex (`bin2hex(random_bytes(n))`).
pub fn random_hex(num_bytes: usize) -> String {
    let mut bytes = vec![0u8; num_bytes];
    rand::rngs::OsRng.fill_bytes(&mut bytes);
    hex::encode(bytes)
}

/// Lowercase hex SHA-256 digest (`hash('sha256', $s)`).
pub fn sha256_hex(input: &str) -> String {
    hex::encode(Sha256::digest(input.as_bytes()))
}

#[cfg(test)]
mod tests {
    use super::*;

    // Real vectors generated directly by PHP `includes/auth-token-cipher.php` (OpenSSL AES-256-GCM & CBC).
    const PHP_KEY_64: &str = "4f3c2a1b0d9e8f70615243342536271809a1b2c3d4e5f60718293a4b5c6d7e8f";
    const PHP_KEY_16: &str = "short-secret-key";
    const PHP_GCM_VECTOR: &str =
        "v2:ep/pyDL5QF6MMqmBNQsEQ0E+ARbb4tnDOOC8lDl4yigMm3oOyKr5fZSof8jKOdvUSA4ZmOS9/pxTX4K2pFjYJfM6CaM+iA==";
    const PHP_CBC_64_VECTOR: &str =
        "ABEiM0RVZneImaq7zN3u/zN1bGJocXZlV29rSExtYkZ5YWZraUIvbnE4NTZUTTY2ZkZXQ3kwQ1VqWkk9";
    const PHP_CBC_16_VECTOR: &str =
        "ABEiM0RVZneImaq7zN3u/1BtZ3dYWHJ5Nm9PNkhxV0xiT0lNUG1YbG1yYjBLUFVZQkgrLzc2aWN6TEU9";
    const PHP_RTF_FP: &str =
        "61bb4d55dc11ec746bd03718b065503934fe4538bc28ced415d121a752254b09";

    #[test]
    fn decrypts_real_php_v2_gcm_and_legacy_cbc_vectors() {
        let c64 = AuthTokenCipher::new(PHP_KEY_64);
        assert_eq!(
            c64.decrypt(PHP_GCM_VECTOR, true).as_deref(),
            Some("eyJhbGciOiJIUzI1NiJ9.refresh-token-payload")
        );
        assert_eq!(
            c64.decrypt_authenticated(PHP_GCM_VECTOR).as_deref(),
            Some("eyJhbGciOiJIUzI1NiJ9.refresh-token-payload")
        );
        assert_eq!(
            c64.decrypt(PHP_CBC_64_VECTOR, true).as_deref(),
            Some("legacy-refresh-64")
        );
        assert_eq!(c64.decrypt_authenticated(PHP_CBC_64_VECTOR), None);

        let c16 = AuthTokenCipher::new(PHP_KEY_16);
        assert_eq!(
            c16.decrypt(PHP_CBC_16_VECTOR, true).as_deref(),
            Some("legacy-refresh-16")
        );
        assert_eq!(c16.decrypt_authenticated(PHP_CBC_16_VECTOR), None);
    }

    #[test]
    fn remember_token_fingerprint_matches_php_hmac_vector() {
        let c64 = AuthTokenCipher::new(PHP_KEY_64);
        assert_eq!(c64.remember_token_fingerprint(PHP_GCM_VECTOR), PHP_RTF_FP);
        assert_eq!(c64.remember_token_fingerprint(""), "");
        assert_eq!(AuthTokenCipher::new("").remember_token_fingerprint("x"), "");
    }

    #[test]
    fn encrypt_round_trip_and_tamper_rejection() {
        let empty = AuthTokenCipher::new("");
        assert!(empty.encrypt("secret").is_err());
        assert_eq!(empty.decrypt("anything", true), None);

        let cipher = AuthTokenCipher::new(PHP_KEY_64);
        let enc = cipher.encrypt("refresh-token-value").unwrap();
        assert!(enc.starts_with("v2:"));
        assert_eq!(
            cipher.decrypt(&enc, true).as_deref(),
            Some("refresh-token-value")
        );

        // Fresh nonce on each encryption -> distinct ciphertexts & fingerprints.
        let enc2 = cipher.encrypt("refresh-token-value").unwrap();
        assert_ne!(enc, enc2);
        assert_ne!(
            cipher.remember_token_fingerprint(&enc),
            cipher.remember_token_fingerprint(&enc2)
        );

        // Flip a byte -> GCM tag verification rejects.
        let mut raw = B64
            .decode(enc.strip_prefix("v2:").unwrap().as_bytes())
            .unwrap();
        let last = raw.len() - 1;
        raw[last] ^= 0xff;
        let tampered = format!("v2:{}", B64.encode(raw));
        assert_eq!(cipher.decrypt(&tampered, true), None);

        // Wrong key rejects.
        let wrong = AuthTokenCipher::new("different-key");
        assert_eq!(wrong.decrypt(&enc, true), None);
    }

    #[test]
    fn constant_time_eq_works() {
        assert!(constant_time_eq("abc123", "abc123"));
        assert!(!constant_time_eq("abc123", "abc124"));
        assert!(!constant_time_eq("abc", "abcd"));
    }
}
