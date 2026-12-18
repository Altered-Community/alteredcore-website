export type QrVersion = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
export declare function qrVersion(text: string): QrVersion;
export interface QrModules {
    size: number;
    path: string;
}
/** Generate cached SVG path runs for a QR code payload (error correction M, no quiet zone). */
export declare function qrModules(payload: string): QrModules;
export declare function makeQrNonce(len?: number): string;
export declare function buildQrPayload(reference: string, rarityRef: string, withNonce?: boolean): string;
