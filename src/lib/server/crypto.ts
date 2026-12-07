import {
	createCipheriv,
	createDecipheriv,
	createHash,
	randomBytes,
	timingSafeEqual
} from 'node:crypto';
import { encryptionKey } from './env';

export interface EncryptedSecret {
	ciphertext: string;
	iv: string;
	authTag: string;
}

export function encryptSecret(plaintext: string): EncryptedSecret {
	const iv = randomBytes(12);
	const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
	const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
	return {
		ciphertext: enc.toString('base64'),
		iv: iv.toString('base64'),
		authTag: cipher.getAuthTag().toString('base64')
	};
}

export function decryptSecret(secret: EncryptedSecret): string {
	const decipher = createDecipheriv(
		'aes-256-gcm',
		encryptionKey(),
		Buffer.from(secret.iv, 'base64')
	);
	decipher.setAuthTag(Buffer.from(secret.authTag, 'base64'));
	const dec = Buffer.concat([
		decipher.update(Buffer.from(secret.ciphertext, 'base64')),
		decipher.final()
	]);
	return dec.toString('utf8');
}

export function last4(secret: string): string {
	return secret.slice(-4).padStart(4, '•');
}

export function safeEqual(a: string, b: string): boolean {
	const ha = createHash('sha256').update(a).digest();
	const hb = createHash('sha256').update(b).digest();
	return timingSafeEqual(ha, hb);
}
