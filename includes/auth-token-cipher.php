<?php
/**
 * Authenticated symmetric token/cookie cipher (`v2:` AES-256-GCM)
 * with transparent legacy AES-256-CBC decryption fallback.
 */

final class AuthTokenCipher
{
    public const GCM_PREFIX = 'v2:';

    private string $keyMaterial;

    public function __construct(string $keyMaterial)
    {
        $this->keyMaterial = $keyMaterial;
    }

    public function encrypt(string $plaintext): string
    {
        if ($this->keyMaterial === '') {
            throw new RuntimeException('ENCRYPTION_KEY must not be empty');
        }
        $rawKey = hash('sha256', $this->keyMaterial, true);
        $iv     = random_bytes(12);
        $tag    = '';
        $cipher = openssl_encrypt($plaintext, 'aes-256-gcm', $rawKey, OPENSSL_RAW_DATA, $iv, $tag, '', 16);
        if ($cipher === false || strlen($tag) !== 16) {
            throw new RuntimeException('AES-256-GCM encryption failed');
        }
        return self::GCM_PREFIX . base64_encode($iv . $tag . $cipher);
    }

    /**
     * Decrypt `v2:` AES-256-GCM payloads (verifying authenticity tag) or, when
     * `$allowLegacyCbc` is true, fall back to legacy AES-256-CBC ciphertexts.
     *
     * @return string|false
     */
    public function decrypt(string $ciphertext, bool $allowLegacyCbc = true)
    {
        if ($this->keyMaterial === '' || $ciphertext === '') {
            return false;
        }
        if (str_starts_with($ciphertext, self::GCM_PREFIX)) {
            $raw = base64_decode(substr($ciphertext, strlen(self::GCM_PREFIX)), true);
            if ($raw === false || strlen($raw) < 28) {
                return false;
            }
            $iv     = substr($raw, 0, 12);
            $tag    = substr($raw, 12, 16);
            $cipher = substr($raw, 28);
            $rawKey = hash('sha256', $this->keyMaterial, true);
            return openssl_decrypt($cipher, 'aes-256-gcm', $rawKey, OPENSSL_RAW_DATA, $iv, $tag);
        }

        if (!$allowLegacyCbc) {
            return false;
        }

        // Legacy AES-256-CBC fallback for pre-upgrade DB tokens.
        $raw   = base64_decode($ciphertext, true);
        $ivLen = openssl_cipher_iv_length('aes-256-cbc');
        if ($raw === false || $ivLen === false || strlen($raw) <= $ivLen) {
            return false;
        }
        $iv     = substr($raw, 0, $ivLen);
        $cipher = substr($raw, $ivLen);
        return openssl_decrypt($cipher, 'aes-256-cbc', $this->keyMaterial, 0, $iv);
    }

    /**
     * Decrypt only authenticated `v2:` AES-256-GCM payloads (rejects legacy CBC).
     *
     * @return string|false
     */
    public function decryptAuthenticated(string $ciphertext)
    {
        return $this->decrypt($ciphertext, false);
    }
}
